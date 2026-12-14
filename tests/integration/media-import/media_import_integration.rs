use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use senz_studio_lib::db::connection::open_configured_connection;
use senz_studio_lib::db::migrations::{PROJECT_MIGRATIONS, apply_migrations};
use senz_studio_lib::db::{DatabaseManager, GlobalDb, project_repo};
use senz_studio_lib::domain::project::{ProjectConfig, ProjectRegistryEntry, RankingConfig};
use senz_studio_lib::domain::ranking::{ClipPositionOffsets, RankingClipProperties};
use senz_studio_lib::domain::time::RationalFps;
use senz_studio_lib::error::AppError;
use senz_studio_lib::media::binary_resolver::BinaryResolver;
use senz_studio_lib::media::ffprobe::{MediaMetadataService, probe_with_binary};
use senz_studio_lib::media::format::{MediaFormat, MediaKind};
use senz_studio_lib::media::local_import::{
    LocalImportPolicy, probe_local_media_file, validate_local_media_file,
    validate_local_media_files,
};
use senz_studio_lib::media::persistence::{
    import_local_media_paths_to_project, relink_external_media_asset,
};
use senz_studio_lib::services::project_service::{
    CreateProjectFromDraftInput, CreateProjectInput, DraftMediaSourceInput, DraftRankingClipInput,
    ProjectService, SaveProjectDraftInput,
};
use senz_studio_lib::services::ranking_service::RankingService;
use tokio::process::Command;

static MEDIA_TEST_COUNTER: AtomicU64 = AtomicU64::new(1);

struct IsolatedMediaDir {
    root: PathBuf,
}

impl IsolatedMediaDir {
    fn new(prefix: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = MEDIA_TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "senz_studio_media_{prefix}_{}_{nanos}_{seq}",
            std::process::id()
        ));
        fs::create_dir_all(&root).expect("create isolated media test directory");
        Self { root }
    }

    fn path(&self) -> &Path {
        &self.root
    }
}

impl Drop for IsolatedMediaDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("tests")
        .join("fixtures")
}

#[test]
fn synthetic_image_fixture_has_valid_png_signature_and_passes_local_validator() {
    let png_path = fixtures_dir().join("images").join("sample-1x1.png");
    let validated = validate_local_media_file(&png_path, &LocalImportPolicy::default())
        .expect("validate real PNG fixture");

    assert_eq!(validated.kind, MediaKind::Image);
    assert_eq!(validated.format, MediaFormat::Png);
    assert_eq!(validated.extension, "png");
    assert!(validated.file_size_bytes > 0);
    assert!(validated.signature_verified);
}

#[test]
fn synthetic_audio_fixture_has_valid_wav_signature_and_passes_local_validator() {
    let wav_path = fixtures_dir().join("audio").join("sample-silence.wav");
    let validated = validate_local_media_file(&wav_path, &LocalImportPolicy::default())
        .expect("validate real WAV fixture");

    assert_eq!(validated.kind, MediaKind::Audio);
    assert_eq!(validated.format, MediaFormat::Wav);
    assert_eq!(validated.extension, "wav");
    assert!(validated.file_size_bytes >= 44);
    assert!(validated.signature_verified);
}

#[test]
fn local_validator_rejects_missing_empty_directory_oversized_and_disguised_files() {
    let ws = IsolatedMediaDir::new("validation_errors");
    let policy = LocalImportPolicy::default();

    // 1. Missing file
    let missing = ws.path().join("missing.mp4");
    assert!(matches!(
        validate_local_media_file(&missing, &policy),
        Err(AppError::FileNotFound(_))
    ));

    // 2. Directory passed instead of file
    assert!(matches!(
        validate_local_media_file(ws.path(), &policy),
        Err(AppError::InvalidPath(_))
    ));

    // 3. Empty 0-byte file
    let empty_mp4 = ws.path().join("empty.mp4");
    fs::write(&empty_mp4, b"").expect("write empty file");
    assert!(matches!(
        validate_local_media_file(&empty_mp4, &policy),
        Err(AppError::InvalidMediaFile(_))
    ));

    // 4. Oversized file rejected cleanly using small test policy
    let mp4_file = ws.path().join("clip.mp4");
    fs::write(
        &mp4_file,
        b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2EXTRA_PAYLOAD",
    )
    .expect("write synthetic mp4");
    let tiny_policy = LocalImportPolicy {
        max_file_size_bytes: 16,
    };
    assert!(matches!(
        validate_local_media_file(&mp4_file, &tiny_policy),
        Err(AppError::FileTooLarge(_))
    ));

    // 5. HTML page disguised with .mp4 extension rejected
    let spoofed_mp4 = ws.path().join("disguised.mp4");
    fs::write(
        &spoofed_mp4,
        b"<!DOCTYPE html><html><body>Fake</body></html>",
    )
    .expect("write spoofed file");
    assert!(matches!(
        validate_local_media_file(&spoofed_mp4, &policy),
        Err(AppError::InvalidMediaFile(_))
    ));

    // 6. Real PNG bytes renamed to .mp4 rejected (cross-kind mismatch)
    let png_bytes =
        fs::read(fixtures_dir().join("images").join("sample-1x1.png")).expect("read png");
    let png_as_mp4 = ws.path().join("actually-png.mp4");
    fs::write(&png_as_mp4, png_bytes).expect("write png as mp4");
    assert!(matches!(
        validate_local_media_file(&png_as_mp4, &policy),
        Err(AppError::InvalidMediaFile(_))
    ));
}

#[tokio::test]
async fn async_batch_validation_separates_valid_files_from_rejected_and_enforces_allowed_kinds() {
    let ws = IsolatedMediaDir::new("batch_async");
    let valid_mov = ws.path().join("sample.mov");
    fs::write(&valid_mov, b"\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00qt  ")
        .expect("write synthetic mov");

    let valid_wav = fixtures_dir().join("audio").join("sample-silence.wav");
    let bad_txt = ws.path().join("notes.txt");
    fs::write(&bad_txt, b"plain text file").expect("write unsupported txt");

    // Allow all kinds: mov + wav accepted, txt rejected
    let all_batch = validate_local_media_files(
        vec![valid_mov.clone(), valid_wav.clone(), bad_txt.clone()],
        None,
        LocalImportPolicy::default(),
    )
    .await
    .expect("run async batch validation");

    assert_eq!(all_batch.accepted.len(), 2);
    assert_eq!(all_batch.rejected.len(), 1);
    assert_eq!(all_batch.rejected[0].code, "UNSUPPORTED_MEDIA_FORMAT");

    // Allow video only: mov accepted, wav + txt rejected
    let video_only = validate_local_media_files(
        vec![valid_mov, valid_wav, bad_txt],
        Some(vec![MediaKind::Video]),
        LocalImportPolicy::default(),
    )
    .await
    .expect("run video-only batch validation");

    assert_eq!(video_only.accepted.len(), 1);
    assert_eq!(video_only.accepted[0].format, MediaFormat::Mov);
    assert_eq!(video_only.rejected.len(), 2);
}

#[tokio::test]
async fn binary_resolver_locates_local_ffprobe_and_probes_image_and_audio_fixtures() {
    let resolver = BinaryResolver::default();
    let ffprobe = resolver
        .resolve_ffprobe()
        .await
        .expect("local ffprobe must be installed and verified");
    assert!(ffprobe.path.is_file());
    assert!(
        ffprobe
            .version_line
            .to_ascii_lowercase()
            .starts_with("ffprobe version")
    );

    let metadata_service = MediaMetadataService::default();

    // 1. Real PNG fixture: image metadata with width/height, no duration/fps
    let png_path = fixtures_dir().join("images").join("sample-1x1.png");
    let probed_png =
        probe_local_media_file(png_path, LocalImportPolicy::default(), &metadata_service)
            .await
            .expect("probe PNG fixture");
    let png_meta = probed_png.metadata.expect("PNG metadata populated");
    assert_eq!(png_meta.kind, MediaKind::Image);
    assert_eq!(png_meta.width, Some(1));
    assert_eq!(png_meta.height, Some(1));
    assert_eq!(png_meta.duration_us, None);
    assert_eq!(png_meta.fps, None);
    assert_eq!(png_meta.video_codec.as_deref(), Some("png"));
    assert!(!png_meta.has_audio);

    // 2. Real WAV fixture: audio metadata with integer microsecond duration, sample rate & channels
    let wav_path = fixtures_dir().join("audio").join("sample-silence.wav");
    let probed_wav =
        probe_local_media_file(wav_path, LocalImportPolicy::default(), &metadata_service)
            .await
            .expect("probe WAV fixture");
    let wav_meta = probed_wav.metadata.expect("WAV metadata populated");
    assert_eq!(wav_meta.kind, MediaKind::Audio);
    assert!(wav_meta.duration_us.is_some_and(|d| d > 0));
    assert!(wav_meta.audio_codec.is_some());
    assert!(wav_meta.audio_sample_rate.is_some_and(|r| r > 0));
    assert!(wav_meta.audio_channels.is_some_and(|c| c > 0));
    assert_eq!(wav_meta.width, None);
    assert_eq!(wav_meta.height, None);
    assert!(wav_meta.has_audio);
}

#[tokio::test]
async fn ffprobe_extracts_video_metadata_from_ephemeral_mp4_and_mov_and_rejects_corrupt_files() {
    let ws = IsolatedMediaDir::new("ffprobe_video");
    let resolver = BinaryResolver::default();
    let ffmpeg = resolver
        .resolve_ffmpeg()
        .await
        .expect("local ffmpeg must be installed to generate ephemeral test clips");
    let metadata_service = MediaMetadataService::default();

    // Generate tiny deterministic 1-second 320x240 30fps MP4 + 48kHz stereo AAC audio
    let mp4_path = ws.path().join("synthetic-clip.mp4");
    let mp4_status = Command::new(&ffmpeg.path)
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=320x240:r=30:d=1",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000:duration=1",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-ac",
            "2",
            "-shortest",
            mp4_path.to_str().expect("utf8 mp4 path"),
        ])
        .stdin(Stdio::null())
        .status()
        .await
        .expect("run local ffmpeg for synthetic mp4");
    assert!(mp4_status.success(), "ffmpeg failed to synthesize test mp4");

    let probed_mp4 = probe_local_media_file(
        mp4_path.clone(),
        LocalImportPolicy::default(),
        &metadata_service,
    )
    .await
    .expect("probe synthetic mp4");
    assert_eq!(probed_mp4.format, MediaFormat::Mp4);
    let mp4_meta = probed_mp4.metadata.expect("mp4 metadata present");
    assert_eq!(mp4_meta.kind, MediaKind::Video);
    assert_eq!(mp4_meta.width, Some(320));
    assert_eq!(mp4_meta.height, Some(240));
    assert_eq!(mp4_meta.fps, Some(RationalFps { num: 30, den: 1 }));
    assert!(
        mp4_meta
            .duration_us
            .is_some_and(|d| (900_000..=1_150_000).contains(&d)),
        "Expected ~1s microsecond duration, got {:?}",
        mp4_meta.duration_us
    );
    assert_eq!(mp4_meta.video_codec.as_deref(), Some("h264"));
    assert!(mp4_meta.has_audio);
    assert_eq!(mp4_meta.audio_codec.as_deref(), Some("aac"));
    assert_eq!(mp4_meta.audio_sample_rate, Some(48_000));
    assert_eq!(mp4_meta.audio_channels, Some(2));

    // Also synthesize a QuickTime .mov clip and verify probing
    let mov_path = ws.path().join("synthetic-clip.mov");
    let mov_status = Command::new(&ffmpeg.path)
        .args([
            "-y",
            "-v",
            "error",
            "-i",
            mp4_path.to_str().expect("utf8 mp4 path"),
            "-c",
            "copy",
            mov_path.to_str().expect("utf8 mov path"),
        ])
        .stdin(Stdio::null())
        .status()
        .await
        .expect("remux synthetic mov");
    assert!(mov_status.success(), "ffmpeg failed to remux test mov");

    let probed_mov =
        probe_local_media_file(mov_path, LocalImportPolicy::default(), &metadata_service)
            .await
            .expect("probe synthetic mov");
    let mov_meta = probed_mov.metadata.expect("mov metadata present");
    assert_eq!(mov_meta.width, Some(320));
    assert_eq!(mov_meta.height, Some(240));
    assert_eq!(mov_meta.fps, Some(RationalFps { num: 30, den: 1 }));

    // Corrupt file that passes Stage 1 magic-byte ftyp header must fail Stage 2 ffprobe
    let corrupt_mp4 = ws.path().join("corrupt-body.mp4");
    fs::write(
        &corrupt_mp4,
        b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2CORRUPT_UNDECODABLE_PAYLOAD",
    )
    .expect("write corrupt mp4");
    let err =
        probe_local_media_file(corrupt_mp4, LocalImportPolicy::default(), &metadata_service).await;
    assert!(matches!(err, Err(AppError::MediaProbeFailed(_))));

    // Subprocess timeout guard must return MediaProbeTimeout cleanly
    let ffprobe = resolver.resolve_ffprobe().await.expect("resolve ffprobe");
    let timeout_err = probe_with_binary(
        &ffprobe,
        &mp4_path,
        MediaKind::Video,
        1024,
        Duration::from_nanos(1),
    )
    .await;
    assert!(matches!(timeout_err, Err(AppError::MediaProbeTimeout(_))));
}

async fn make_isolated_project_service(ws: &IsolatedMediaDir) -> ProjectService {
    let global = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open isolated global db");
    let manager = DatabaseManager::new(global);
    ProjectService::new(manager, ws.path().join("projects"))
}

#[tokio::test]
async fn local_media_import_persists_deduplicates_survives_reopen_and_records_failed_jobs() {
    let ws = IsolatedMediaDir::new("media_persistence");
    let external_dir = ws.path().join("user_media");
    fs::create_dir_all(&external_dir).expect("create external media dir");

    let png_src = external_dir.join("banner.png");
    let wav_src = external_dir.join("sfx.wav");
    let png_duplicate_copy = external_dir.join("banner-copy.png");
    let corrupt_mp4 = external_dir.join("bad.mp4");

    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &png_src).expect("copy png");
    fs::copy(fixtures_dir().join("audio/sample-silence.wav"), &wav_src).expect("copy wav");
    fs::copy(&png_src, &png_duplicate_copy).expect("copy duplicate png");
    fs::write(&corrupt_mp4, b"<!DOCTYPE html><html>not video</html>").expect("write bad mp4");

    let service = make_isolated_project_service(&ws).await;
    let project = service
        .create_project(CreateProjectInput {
            name: "Media Persistence Test".to_string(),
            folder_slug: None,
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project");
    let project_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active project db");
    let metadata_service = MediaMetadataService::default();

    // 1. Import valid PNG + WAV + invalid disguised MP4 in one batch
    let first_outcome = import_local_media_paths_to_project(
        &project_db,
        vec![png_src.clone(), wav_src.clone(), corrupt_mp4],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import batch");

    assert!(!first_outcome.cancelled);
    assert_eq!(first_outcome.imported.len(), 2);
    assert!(!first_outcome.imported[0].deduplicated);
    assert!(!first_outcome.imported[1].deduplicated);
    assert_eq!(first_outcome.imported[0].asset.storage_mode, "external");
    assert_eq!(first_outcome.imported[0].asset.content_hash.len(), 64);
    assert_eq!(first_outcome.rejected.len(), 1);
    assert_eq!(first_outcome.rejected[0].code, "INVALID_MEDIA_FILE");

    // 2. Importing a byte-identical copy under a new filename deduplicates by full SHA-256
    let dup_outcome = import_local_media_paths_to_project(
        &project_db,
        vec![png_duplicate_copy.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import duplicate");

    assert_eq!(dup_outcome.imported.len(), 1);
    assert!(dup_outcome.imported[0].deduplicated);
    assert_eq!(
        dup_outcome.imported[0].asset.id,
        first_outcome.imported[0].asset.id
    );

    // Database must contain exactly 2 unique media_assets and 4 audit import_jobs (3 completed + 1 failed)
    let all_assets = project_db.list_media_assets().await.expect("list assets");
    assert_eq!(all_assets.len(), 2);
    let jobs = project_db.list_import_jobs(None).await.expect("list jobs");
    assert_eq!(jobs.len(), 4);
    assert_eq!(jobs.iter().filter(|j| j.status == "completed").count(), 3);
    assert_eq!(jobs.iter().filter(|j| j.status == "failed").count(), 1);
    assert!(
        jobs.iter()
            .any(|j| j.status == "failed" && j.media_asset_id.is_none())
    );

    // Original external files must remain untouched on disk
    assert!(png_src.is_file());
    assert!(wav_src.is_file());
    assert!(png_duplicate_copy.is_file());

    // 3. Close project, reopen project, and verify persisted media survives cleanly
    service.close_project().await.expect("close project");
    let reopened = service
        .open_project(&project.config.id)
        .await
        .expect("reopen project");
    assert_eq!(reopened.media_assets.len(), 2);
    assert!(reopened.media_assets.iter().all(|a| !a.is_missing));

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn missing_external_media_detection_and_sha256_verified_relinking() {
    let ws = IsolatedMediaDir::new("media_relink");
    let external_dir = ws.path().join("user_media");
    let moved_dir = ws.path().join("moved_media");
    fs::create_dir_all(&external_dir).expect("create external dir");
    fs::create_dir_all(&moved_dir).expect("create moved dir");

    let original_png = external_dir.join("rank-card.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &original_png).expect("copy png");

    // Generate a genuinely different valid PNG via local ffmpeg so its SHA-256 differs
    let resolver = BinaryResolver::default();
    let ffmpeg = resolver.resolve_ffmpeg().await.expect("resolve ffmpeg");
    let different_png = moved_dir.join("different-image.png");
    let gen_status = Command::new(&ffmpeg.path)
        .args([
            "-y",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=16x16:d=0.1",
            "-frames:v",
            "1",
            different_png.to_str().expect("utf8 png path"),
        ])
        .stdin(Stdio::null())
        .status()
        .await
        .expect("generate different png");
    assert!(gen_status.success(), "ffmpeg failed generating second png");

    let service = make_isolated_project_service(&ws).await;
    let project = service
        .create_project(CreateProjectInput {
            name: "Relink Test Project".to_string(),
            folder_slug: None,
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project");
    let project_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active db");
    let metadata_service = MediaMetadataService::default();

    let imported = import_local_media_paths_to_project(
        &project_db,
        vec![original_png.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import original png");
    let asset_id = imported.imported[0].asset.id.clone();

    // Move external source file to another folder and reopen project -> must detect is_missing = true
    let moved_png = moved_dir.join("rank-card-relocated.png");
    fs::rename(&original_png, &moved_png).expect("move external source file");

    service.close_project().await.expect("close");
    let reopened = service
        .open_project(&project.config.id)
        .await
        .expect("reopen");
    assert_eq!(reopened.media_assets.len(), 1);
    assert!(reopened.media_assets[0].is_missing);

    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("reopened db");

    // 1. Attempting to relink with a DIFFERENT PNG fails SHA-256 verification
    let mismatch_err = relink_external_media_asset(
        &active_db,
        &asset_id,
        different_png,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await;
    assert!(matches!(
        mismatch_err,
        Err(AppError::ContentHashMismatch(_))
    ));

    // Asset remains marked missing after rejected relink
    let still_missing = active_db
        .get_media_asset(asset_id.clone())
        .await
        .expect("get asset")
        .expect("exists");
    assert!(still_missing.is_missing);

    // 2. Relinking with the moved original file passes full SHA-256 verification
    let relinked = relink_external_media_asset(
        &active_db,
        &asset_id,
        moved_png.clone(),
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("relink matching sha256 file");
    assert!(!relinked.is_missing);
    assert_eq!(relinked.display_name, "rank-card-relocated.png");

    // 3. Reopening again confirms relinked path persisted cleanly
    service.close_project().await.expect("close again");
    let reopened_after = service
        .open_project(&project.config.id)
        .await
        .expect("reopen after relink");
    assert_eq!(reopened_after.media_assets.len(), 1);
    assert!(!reopened_after.media_assets[0].is_missing);
    assert_eq!(
        reopened_after.media_assets[0].display_name,
        "rank-card-relocated.png"
    );

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn existing_v1_project_upgrades_to_v2_and_persists_imported_media_across_reopen() {
    let ws = IsolatedMediaDir::new("v1_to_v2_upgrade");
    let project_dir = ws.path().join("projects").join("test-01");
    fs::create_dir_all(project_dir.join("assets/imported")).expect("create assets dir");
    fs::create_dir_all(project_dir.join("backups")).expect("create backups dir");

    // 1. Seed a genuine legacy v1 project.db (only 0001_project_init applied)
    let now = "2026-12-10T10:00:00Z".to_string();
    let project_id = "legacy-v1-test-01".to_string();
    {
        let mut conn =
            open_configured_connection(&project_dir.join("project.db")).expect("open v1 db");
        assert_eq!(
            apply_migrations(
                &mut conn,
                &PROJECT_MIGRATIONS[..1],
                Some(&project_dir.join("backups"))
            )
            .expect("apply v1 only"),
            1
        );
        project_repo::upsert_project_config(
            &conn,
            &ProjectConfig {
                id: project_id.clone(),
                name: "Test 01".to_string(),
                width: 1080,
                height: 1920,
                fps: RationalFps { num: 30, den: 1 },
                background_color: "#2B2A2A".to_string(),
                settings_json: r#"{"schemaVersion":1}"#.to_string(),
                created_at: now.clone(),
                updated_at: now.clone(),
            },
        )
        .expect("seed v1 config");
        project_repo::upsert_ranking_config(
            &conn,
            &RankingConfig {
                id: "rc-legacy-1".to_string(),
                project_id: project_id.clone(),
                title_text: String::new(),
                title_style_json: r#"{"schemaVersion":1}"#.to_string(),
                video_height_percent: 80,
                background_color: "#2B2A2A".to_string(),
                enable_caption: false,
                custom_playback_order: false,
                playback_mode: "manual".to_string(),
                updated_at: now.clone(),
            },
        )
        .expect("seed v1 ranking config");
    }

    let service = make_isolated_project_service(&ws).await;
    service
        .db_manager()
        .global()
        .upsert_project(ProjectRegistryEntry {
            id: project_id.clone(),
            name: "Test 01".to_string(),
            project_dir: project_dir.to_string_lossy().into_owned(),
            width: 1080,
            height: 1920,
            fps: RationalFps { num: 30, den: 1 },
            duration_us: 0,
            preview_thumb_path: None,
            last_opened_at: now.clone(),
            created_at: now.clone(),
            updated_at: now,
        })
        .await
        .expect("register v1 project in app.db");

    // 2. Opening legacy v1 project creates automatic pre-migration backup & upgrades cleanly to v3
    let opened = service
        .open_project(&project_id)
        .await
        .expect("open and upgrade v1 project");
    assert_eq!(opened.schema_version, 3);
    assert!(opened.media_assets.is_empty());
    assert_eq!(
        opened.ranking_clips.len(),
        2,
        "legacy upgraded project receives 2 default ranking slots"
    );
    let backups: Vec<_> = fs::read_dir(project_dir.join("backups"))
        .expect("read backups dir")
        .filter_map(Result::ok)
        .collect();
    assert_eq!(backups.len(), 1, "expected pre-migration v1 backup");

    // 3. Import local media into upgraded project, close, and reopen -> media persists
    let external_png = ws.path().join("clip-frame.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &external_png).expect("copy png");
    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active db");
    let outcome = import_local_media_paths_to_project(
        &active_db,
        vec![external_png],
        None,
        LocalImportPolicy::default(),
        &MediaMetadataService::default(),
        None,
    )
    .await
    .expect("import into upgraded project");
    assert_eq!(outcome.imported.len(), 1);
    assert!(!outcome.imported[0].deduplicated);

    service.close_project().await.expect("close");
    let reopened = service
        .open_project(&project_id)
        .await
        .expect("reopen upgraded project");
    assert_eq!(reopened.media_assets.len(), 1);
    assert_eq!(reopened.media_assets[0].display_name, "clip-frame.png");
    assert!(!reopened.media_assets[0].is_missing);
    assert_eq!(
        reopened.ranking_clips.len(),
        2,
        "reopening upgraded project must not duplicate default ranking slots"
    );

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn ranking_slot_direct_import_and_missing_media_relink_preserve_slot_assignments() {
    let ws = IsolatedMediaDir::new("ranking_slot_import_and_relink");
    let service = make_isolated_project_service(&ws).await;
    let metadata_service = MediaMetadataService::default();

    let created = service
        .create_project(CreateProjectInput {
            name: "Slot Direct Import".to_string(),
            folder_slug: Some("slot-direct-import".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project");
    let slot_1_id = created.ranking_clips[0].id.clone();
    let slot_2_id = created.ranking_clips[1].id.clone();

    let source_dir = ws.path().join("external");
    let moved_dir = ws.path().join("moved");
    fs::create_dir_all(&source_dir).expect("create external dir");
    fs::create_dir_all(&moved_dir).expect("create moved dir");

    let external_png = source_dir.join("storm-banner.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &external_png).expect("copy png");

    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active db");

    // 1. Direct import into Rank 1 persists asset + assigns to slot
    let first = RankingService::import_and_assign_local_media_to_slot(
        &active_db,
        &slot_1_id,
        external_png.clone(),
        Some(vec![MediaKind::Video, MediaKind::Image]),
        LocalImportPolicy::default(),
        &metadata_service,
    )
    .await
    .expect("import and assign to rank 1");
    assert!(!first.cancelled);
    assert_eq!(first.imported.len(), 1);
    assert!(!first.imported[0].deduplicated);
    let asset_id = first.imported[0].asset.id.clone();
    let clip_1 = first.updated_clip.expect("slot 1 assigned");
    assert_eq!(clip_1.media_asset_id.as_deref(), Some(asset_id.as_str()));
    assert_eq!(clip_1.end_us, 3_000_000);

    // 2. Direct import of the SAME file into Rank 2 deduplicates media_assets AND assigns to Rank 2
    let second = RankingService::import_and_assign_local_media_to_slot(
        &active_db,
        &slot_2_id,
        external_png.clone(),
        Some(vec![MediaKind::Video, MediaKind::Image]),
        LocalImportPolicy::default(),
        &metadata_service,
    )
    .await
    .expect("import and assign duplicate to rank 2");
    assert_eq!(second.imported.len(), 1);
    assert!(second.imported[0].deduplicated);
    assert_eq!(second.imported[0].asset.id, asset_id);
    let clip_2 = second.updated_clip.expect("slot 2 assigned");
    assert_eq!(clip_2.media_asset_id.as_deref(), Some(asset_id.as_str()));
    assert_eq!(
        active_db
            .list_media_assets()
            .await
            .expect("list media")
            .len(),
        1
    );

    // 3. Move external source file -> reopen detects is_missing = true while preserving both slot assignments
    let moved_png = moved_dir.join("storm-banner-relocated.png");
    fs::rename(&external_png, &moved_png).expect("move png");
    service.close_project().await.expect("close");

    let reopened_missing = service
        .open_project(&created.config.id)
        .await
        .expect("reopen with missing media");
    assert!(reopened_missing.media_assets[0].is_missing);
    assert_eq!(
        reopened_missing.ranking_clips[0].media_asset_id.as_deref(),
        Some(asset_id.as_str())
    );
    assert_eq!(
        reopened_missing.ranking_clips[1].media_asset_id.as_deref(),
        Some(asset_id.as_str())
    );

    // 4. Relink via SHA-256 -> heals asset and keeps both slot assignments intact across reopen
    let reopened_db = service
        .db_manager()
        .active_project()
        .await
        .expect("reopened db");
    let relinked = relink_external_media_asset(
        &reopened_db,
        &asset_id,
        moved_png,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("relink asset");
    assert!(!relinked.is_missing);

    service.close_project().await.expect("close after relink");
    let reopened_healed = service
        .open_project(&created.config.id)
        .await
        .expect("reopen after relink");
    assert!(!reopened_healed.media_assets[0].is_missing);
    assert_eq!(
        reopened_healed.ranking_clips[0].media_asset_id.as_deref(),
        Some(asset_id.as_str())
    );
    assert_eq!(
        reopened_healed.ranking_clips[1].media_asset_id.as_deref(),
        Some(asset_id.as_str())
    );

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn create_project_from_ranking_draft_persists_settings_deduplicated_media_slots_and_restores_on_reopen()
 {
    let ws = IsolatedMediaDir::new("draft_to_project_full");
    let service = make_isolated_project_service(&ws).await;
    let metadata_service = MediaMetadataService::default();

    let source_dir = ws.path().join("external");
    fs::create_dir_all(&source_dir).expect("create external source dir");
    let img_path = source_dir.join("banner.png");
    let wav_path = source_dir.join("sfx-clip.wav");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &img_path).expect("copy png");
    fs::copy(fixtures_dir().join("audio/sample-silence.wav"), &wav_path).expect("copy wav");

    let slot_1_props = RankingClipProperties {
        position: ClipPositionOffsets {
            top: 18,
            right: -6,
            left: 4,
            bottom: 0,
        },
        ..Default::default()
    };
    let slot_3_props = RankingClipProperties {
        position: ClipPositionOffsets {
            top: -12,
            right: 0,
            left: 0,
            bottom: 8,
        },
        ..Default::default()
    };

    // 1. Save complete temporary draft as Project 1 (sharing img_path across Rank 1 & Rank 3)
    let created = service
        .create_project_from_ranking_draft(
            CreateProjectFromDraftInput {
                project: CreateProjectInput {
                    name: "Draft Promoted Project".to_string(),
                    folder_slug: Some("draft-promoted".to_string()),
                    width: Some(1080),
                    height: Some(1920),
                    fps_num: Some(30),
                    fps_den: Some(1),
                    background_color: Some("#111317".to_string()),
                },
                ranking: SaveProjectDraftInput {
                    name: None,
                    ranking_title: Some("Top 3 Promoted Clips".to_string()),
                    title_style: Some(senz_studio_lib::domain::ranking::RankingHeaderStyle {
                        width_percent: 78,
                        blur_px: 12,
                        alignment: "left".to_string(),
                        ..Default::default()
                    }),
                    project_settings: Some(senz_studio_lib::domain::ranking::ProjectSettings {
                        canvas_background:
                            senz_studio_lib::domain::ranking::CanvasBackgroundSettings {
                                mode: "blurred".to_string(),
                                blur_intensity: 65,
                                fill_mode: "cover".to_string(),
                            },
                        ..Default::default()
                    }),
                    video_height_percent: Some(85),
                    background_color: Some("#111317".to_string()),
                    enable_caption: Some(true),
                    custom_playback_order: Some(true),
                    playback_mode: Some("shuffle".to_string()),
                },
                media_sources: vec![
                    DraftMediaSourceInput {
                        temp_id: "temp-img".to_string(),
                        file_path: img_path.to_string_lossy().into_owned(),
                    },
                    DraftMediaSourceInput {
                        temp_id: "temp-wav".to_string(),
                        file_path: wav_path.to_string_lossy().into_owned(),
                    },
                ],
                ranking_clips: vec![
                    DraftRankingClipInput {
                        rank_number: 1,
                        playback_order: 2,
                        temp_media_id: Some("temp-img".to_string()),
                        start_us: 0,
                        end_us: 3_000_000,
                        volume: 0.7,
                        title_text: "First Place".to_string(),
                        properties: slot_1_props.clone(),
                    },
                    DraftRankingClipInput {
                        rank_number: 2,
                        playback_order: 0,
                        temp_media_id: Some("temp-wav".to_string()),
                        start_us: 0,
                        end_us: 50_000,
                        volume: 0.95,
                        title_text: "Second Place".to_string(),
                        properties: RankingClipProperties::default(),
                    },
                    DraftRankingClipInput {
                        rank_number: 3,
                        playback_order: 1,
                        temp_media_id: Some("temp-img".to_string()),
                        start_us: 500_000,
                        end_us: 2_500_000,
                        volume: 1.0,
                        title_text: "Third Place".to_string(),
                        properties: slot_3_props.clone(),
                    },
                ],
            },
            &metadata_service,
        )
        .await
        .expect("promote temporary draft to new project");

    // Verify structured directory layout including assets/, assets/imported/, backups/, project.db, project.json
    let proj_dir = ws.path().join("projects/draft-promoted");
    assert!(proj_dir.join("project.db").is_file());
    assert!(proj_dir.join("project.json").is_file());
    assert!(proj_dir.join("assets").is_dir());
    assert!(proj_dir.join("assets/imported").is_dir());
    assert!(proj_dir.join("backups").is_dir());
    assert_eq!(created.schema_version, 3);
    assert_eq!(
        created.media_assets.len(),
        2,
        "shared asset must not create duplicate media_assets records"
    );
    assert_eq!(created.ranking_clips.len(), 3);
    assert_eq!(
        created.ranking_clips[0].media_asset_id,
        created.ranking_clips[2].media_asset_id
    );

    // 2. Close and reopen Project 1 -> every setting, slot, media assignment, and playback order restores identically
    service.close_project().await.expect("close project 1");
    let reopened = service
        .open_project(&created.config.id)
        .await
        .expect("reopen project 1");
    assert_eq!(reopened.ranking_config.title_text, "Top 3 Promoted Clips");
    let promoted_header =
        senz_studio_lib::domain::ranking::RankingHeaderStyle::from_json_validated(
            &reopened.ranking_config.title_style_json,
        )
        .expect("parse promoted header style");
    assert_eq!(promoted_header.width_percent, 78);
    assert_eq!(promoted_header.blur_px, 12);
    assert_eq!(promoted_header.alignment, "left");
    assert_eq!(reopened.ranking_config.video_height_percent, 85);
    assert_eq!(reopened.config.background_color, "#111317");
    let promoted_settings = senz_studio_lib::domain::ranking::ProjectSettings::from_json_validated(
        &reopened.config.settings_json,
    )
    .expect("parse promoted project settings");
    assert_eq!(promoted_settings.canvas_background.mode, "blurred");
    assert_eq!(promoted_settings.canvas_background.blur_intensity, 65);
    assert!(reopened.ranking_config.enable_caption);
    assert!(reopened.ranking_config.custom_playback_order);
    assert_eq!(reopened.ranking_config.playback_mode, "shuffle");
    assert_eq!(reopened.media_assets.len(), 2);
    assert_eq!(reopened.ranking_clips.len(), 3);
    assert_eq!(reopened.ranking_clips[0].playback_order, 2);
    assert_eq!(reopened.ranking_clips[0].title_text, "First Place");
    assert!((reopened.ranking_clips[0].volume - 0.7).abs() < f64::EPSILON);
    assert_eq!(
        RankingClipProperties::from_json_validated(&reopened.ranking_clips[0].properties_json)
            .expect("slot 1 props"),
        slot_1_props
    );
    assert_eq!(reopened.ranking_clips[1].playback_order, 0);
    assert_eq!(reopened.ranking_clips[1].title_text, "Second Place");
    assert_eq!(reopened.ranking_clips[2].playback_order, 1);
    assert_eq!(reopened.ranking_clips[2].start_us, 500_000);
    assert_eq!(
        RankingClipProperties::from_json_validated(&reopened.ranking_clips[2].properties_json)
            .expect("slot 3 props"),
        slot_3_props
    );

    // 3. Create Project 2 with NO media -> assets/ dir still provisioned, and switching projects never mixes state
    let empty_media_proj = service
        .create_project_from_ranking_draft(
            CreateProjectFromDraftInput {
                project: CreateProjectInput {
                    name: "Empty Media Draft".to_string(),
                    folder_slug: Some("empty-media-draft".to_string()),
                    width: None,
                    height: None,
                    fps_num: None,
                    fps_den: None,
                    background_color: None,
                },
                ranking: SaveProjectDraftInput {
                    ranking_title: Some("No Media Yet".to_string()),
                    ..Default::default()
                },
                media_sources: vec![],
                ranking_clips: vec![],
            },
            &metadata_service,
        )
        .await
        .expect("create empty-media project");
    assert!(ws.path().join("projects/empty-media-draft/assets").is_dir());
    assert!(empty_media_proj.media_assets.is_empty());
    assert_eq!(empty_media_proj.ranking_clips.len(), 2);

    // Switch back to Project 1 and verify Project 1's 2 media assets & 3 clips are completely isolated & intact
    let switched_back = service
        .open_project(&created.config.id)
        .await
        .expect("switch back to project 1");
    assert_eq!(switched_back.media_assets.len(), 2);
    assert_eq!(switched_back.ranking_clips.len(), 3);

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn create_project_from_ranking_draft_rolls_back_completely_on_failure_leaving_no_orphan_folder()
 {
    let ws = IsolatedMediaDir::new("draft_to_project_rollback");
    let service = make_isolated_project_service(&ws).await;
    let metadata_service = MediaMetadataService::default();

    // 1. Attempt to promote a draft referencing a missing local media file -> MUST fail AND roll back completely
    let failed = service
        .create_project_from_ranking_draft(
            CreateProjectFromDraftInput {
                project: CreateProjectInput {
                    name: "Rollback Check".to_string(),
                    folder_slug: Some("rollback-check".to_string()),
                    width: None,
                    height: None,
                    fps_num: None,
                    fps_den: None,
                    background_color: None,
                },
                ranking: SaveProjectDraftInput::default(),
                media_sources: vec![DraftMediaSourceInput {
                    temp_id: "temp-missing".to_string(),
                    file_path: ws
                        .path()
                        .join("does-not-exist.mp4")
                        .to_string_lossy()
                        .into_owned(),
                }],
                ranking_clips: vec![DraftRankingClipInput {
                    rank_number: 1,
                    playback_order: 0,
                    temp_media_id: Some("temp-missing".to_string()),
                    start_us: 0,
                    end_us: 1_000_000,
                    volume: 1.0,
                    title_text: String::new(),
                    properties: RankingClipProperties::default(),
                }],
            },
            &metadata_service,
        )
        .await;
    assert!(matches!(failed, Err(AppError::InvalidMediaFile(_))));

    // Verify ZERO orphan directory and ZERO dangling registry row remain
    assert!(
        !ws.path().join("projects/rollback-check").exists(),
        "failed draft promotion must remove partial project directory"
    );
    assert!(
        service
            .list_projects(None)
            .await
            .expect("list projects")
            .is_empty()
    );

    // 2. Retrying immediately with the exact same name & folder slug after removing the missing source succeeds!
    let retried = service
        .create_project_from_ranking_draft(
            CreateProjectFromDraftInput {
                project: CreateProjectInput {
                    name: "Rollback Check".to_string(),
                    folder_slug: Some("rollback-check".to_string()),
                    width: None,
                    height: None,
                    fps_num: None,
                    fps_den: None,
                    background_color: None,
                },
                ranking: SaveProjectDraftInput {
                    ranking_title: Some("Clean Retry".to_string()),
                    ..Default::default()
                },
                media_sources: vec![],
                ranking_clips: vec![],
            },
            &metadata_service,
        )
        .await
        .expect("retry with same slug succeeds cleanly after rollback");
    assert_eq!(retried.config.name, "Rollback Check");
    assert_eq!(retried.ranking_config.title_text, "Clean Retry");

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn playback_protocol_streams_full_partial_head_and_rejects_bad_methods_uris_and_ranges() {
    use senz_studio_lib::media::playback::{MediaPlaybackRegistry, PlaybackSourceStatus};
    use tauri::http::{Method, Request, StatusCode, header};

    let ws = IsolatedMediaDir::new("playback-protocol-ranges");
    let png_path = ws.path().join("frame.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &png_path).expect("copy png");
    let expected_png_bytes = fs::read(&png_path).expect("read png");

    // Synthetic valid MP4 larger than our custom media full-response cap (80 bytes)
    let mp4_path = ws.path().join("bounded.mp4");
    let mut mp4_bytes = Vec::with_capacity(128);
    mp4_bytes.extend_from_slice(b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41");
    for i in 0u8..104u8 {
        mp4_bytes.push(i);
    }
    fs::write(&mp4_path, &mp4_bytes).expect("write mp4");

    // Larger valid PNG (> 80-byte media cap, <= 256-byte image cap) AND oversized PNG (> 256-byte image cap)
    let large_png_path = ws.path().join("large-frame.png");
    let mut large_png_bytes = expected_png_bytes.clone();
    large_png_bytes.resize(160, 0u8);
    fs::write(&large_png_path, &large_png_bytes).expect("write large png");

    let huge_png_path = ws.path().join("huge-frame.png");
    let mut huge_png_bytes = expected_png_bytes.clone();
    huge_png_bytes.resize(300, 0u8);
    fs::write(&huge_png_path, &huge_png_bytes).expect("write huge png");

    let registry = MediaPlaybackRegistry::with_test_config("http://localhost:1420", 16, 256, 80);

    // Issue temporary draft grants
    let png_grant = registry
        .issue_temporary_draft_grant(png_path.clone(), LocalImportPolicy::default())
        .await
        .expect("issue png grant");
    let large_png_grant = registry
        .issue_temporary_draft_grant(large_png_path.clone(), LocalImportPolicy::default())
        .await
        .expect("issue large png grant");
    let huge_png_grant = registry
        .issue_temporary_draft_grant(huge_png_path.clone(), LocalImportPolicy::default())
        .await
        .expect("issue huge png grant");
    let mp4_grant = registry
        .issue_temporary_draft_grant(mp4_path.clone(), LocalImportPolicy::default())
        .await
        .expect("issue mp4 grant");

    // Verify opaque URL contains zero filesystem path segments
    assert!(png_grant.url().starts_with("senzmedia://localhost/"));
    assert!(!png_grant.url().contains("frame.png"));
    assert!(!png_grant.url().contains('/'.to_string().repeat(3).as_str()));
    assert_eq!(png_grant.grant_id.len(), 64);

    // 1. Full GET on small PNG (<= max_full_response_bytes) -> 200 OK + strict MIME + security headers
    let full_req = Request::builder()
        .method(Method::GET)
        .uri(png_grant.url())
        .body(Vec::new())
        .expect("build full req");
    let full_res = registry.handle_protocol_request(full_req).await;
    assert_eq!(full_res.status(), StatusCode::OK);
    assert_eq!(
        full_res
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("image/png")
    );
    assert_eq!(
        full_res
            .headers()
            .get(header::ACCEPT_RANGES)
            .and_then(|v| v.to_str().ok()),
        Some("bytes")
    );
    assert_eq!(
        full_res
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
    assert_eq!(full_res.body(), &expected_png_bytes);

    // 2. HEAD requests (small PNG AND large MP4 > media cap) MUST ALWAYS return 200 OK with full Content-Length and empty body
    let head_req = Request::builder()
        .method(Method::HEAD)
        .uri(png_grant.url())
        .body(Vec::new())
        .expect("build head req");
    let head_res = registry.handle_protocol_request(head_req).await;
    assert_eq!(head_res.status(), StatusCode::OK);
    assert_eq!(
        head_res
            .headers()
            .get(header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok()),
        Some(expected_png_bytes.len().to_string().as_str())
    );
    assert!(head_res.body().is_empty());

    let large_head_req = Request::builder()
        .method(Method::HEAD)
        .uri(mp4_grant.url())
        .body(Vec::new())
        .expect("build large head req");
    let large_head_res = registry.handle_protocol_request(large_head_req).await;
    assert_eq!(large_head_res.status(), StatusCode::OK);
    assert_eq!(
        large_head_res
            .headers()
            .get(header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok()),
        Some(mp4_bytes.len().to_string().as_str())
    );
    assert_eq!(
        large_head_res
            .headers()
            .get(header::ACCEPT_RANGES)
            .and_then(|v| v.to_str().ok()),
        Some("bytes")
    );
    assert!(large_head_res.body().is_empty());

    // 3. Partial Range requests (case-insensitive BYTES=0-1 probe and bounded bytes=8-99 -> clamped to 16 bytes)
    let probe_req = Request::builder()
        .method(Method::GET)
        .uri(mp4_grant.url())
        .header(header::RANGE, "BYTES=0-1")
        .body(Vec::new())
        .expect("build range probe");
    let probe_res = registry.handle_protocol_request(probe_req).await;
    assert_eq!(probe_res.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        probe_res
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("video/mp4")
    );
    assert_eq!(
        probe_res
            .headers()
            .get(header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok()),
        Some(format!("bytes 0-1/{}", mp4_bytes.len()).as_str())
    );
    assert_eq!(probe_res.body(), &mp4_bytes[0..=1]);

    let bounded_req = Request::builder()
        .method(Method::GET)
        .uri(mp4_grant.url())
        .header(header::RANGE, "bytes=8-99")
        .body(Vec::new())
        .expect("build bounded range");
    let bounded_res = registry.handle_protocol_request(bounded_req).await;
    assert_eq!(bounded_res.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(bounded_res.body().len(), 16);
    assert_eq!(bounded_res.body(), &mp4_bytes[8..24]);

    // 4a. Non-Range GET on video > media full cap NEVER returns unsolicited 206 and never buffers full file: returns 413 Payload Too Large with Accept-Ranges: bytes
    let large_non_range_req = Request::builder()
        .method(Method::GET)
        .uri(mp4_grant.url())
        .body(Vec::new())
        .expect("build large non-range req");
    let large_non_range_res = registry.handle_protocol_request(large_non_range_req).await;
    assert_eq!(large_non_range_res.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        large_non_range_res
            .headers()
            .get(header::ACCEPT_RANGES)
            .and_then(|v| v.to_str().ok()),
        Some("bytes")
    );
    assert_eq!(
        large_non_range_res
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("RANGE_REQUIRED")
    );

    // 4b. Non-Range GET on large image (> media cap, <= image cap) returns 200 OK full bytes; above image cap returns 413 IMAGE_TOO_LARGE
    let large_img_req = Request::builder()
        .method(Method::GET)
        .uri(large_png_grant.url())
        .body(Vec::new())
        .expect("large img req");
    let large_img_res = registry.handle_protocol_request(large_img_req).await;
    assert_eq!(large_img_res.status(), StatusCode::OK);
    assert_eq!(large_img_res.body(), &large_png_bytes);

    let huge_img_req = Request::builder()
        .method(Method::GET)
        .uri(huge_png_grant.url())
        .body(Vec::new())
        .expect("huge img req");
    let huge_img_res = registry.handle_protocol_request(huge_img_req).await;
    assert_eq!(huge_img_res.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        huge_img_res
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("IMAGE_TOO_LARGE")
    );

    // 5. Malformed Range -> 400; Unsatisfiable Range -> 416 with Content-Range: bytes */<size>
    let bad_range_req = Request::builder()
        .method(Method::GET)
        .uri(mp4_grant.url())
        .header(header::RANGE, "bytes=0-1, 2-3")
        .body(Vec::new())
        .expect("bad range");
    assert_eq!(
        registry
            .handle_protocol_request(bad_range_req)
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );

    let oob_range_req = Request::builder()
        .method(Method::GET)
        .uri(mp4_grant.url())
        .header(header::RANGE, "bytes=9999-")
        .body(Vec::new())
        .expect("oob range");
    let oob_res = registry.handle_protocol_request(oob_range_req).await;
    assert_eq!(oob_res.status(), StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(
        oob_res
            .headers()
            .get(header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok()),
        Some(format!("bytes */{}", mp4_bytes.len()).as_str())
    );

    // 6. Unsupported HTTP methods -> 405 Method Not Allowed with Allow: GET, HEAD
    for method in [Method::POST, Method::PUT, Method::DELETE, Method::OPTIONS] {
        let req = Request::builder()
            .method(method)
            .uri(mp4_grant.url())
            .body(Vec::new())
            .expect("bad method");
        let res = registry.handle_protocol_request(req).await;
        assert_eq!(res.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(
            res.headers()
                .get(header::ALLOW)
                .and_then(|v| v.to_str().ok()),
            Some("GET, HEAD")
        );
    }

    // 7. Path traversal, wrong host, query strings, invalid token syntax -> 400 Bad Request
    let bad_uris = [
        "senzmedia://localhost/../etc/passwd",
        "senzmedia://localhost/%2e%2e/secret",
        "senzmedia://localhost/not-a-64-char-hex-token",
        "/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "senzmedia:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "senzmedia://localhost:1420/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "http://localhost/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "senzmedia://evilhost/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        "senzmedia://localhost/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef/extra",
        "senzmedia://localhost/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef?x=1",
    ];
    for uri in bad_uris {
        let req = Request::builder()
            .method(Method::GET)
            .uri(uri)
            .body(Vec::new())
            .expect("bad uri");
        assert_eq!(
            registry.handle_protocol_request(req).await.status(),
            StatusCode::BAD_REQUEST,
            "URI '{uri}' must be rejected with 400"
        );
    }

    // 8. Unknown 64-hex token -> 403 Forbidden
    let unknown_req = Request::builder()
        .method(Method::GET)
        .uri("senzmedia://localhost/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        .body(Vec::new())
        .expect("unknown grant");
    assert_eq!(
        registry.handle_protocol_request(unknown_req).await.status(),
        StatusCode::FORBIDDEN
    );

    // 9. Resolving an authorized temporary draft succeeds, while an unvalidated arbitrary path is denied
    let resolved_draft = registry
        .resolve_temporary_draft_playback(png_grant.canonical_path.to_str().expect("utf8"))
        .await
        .expect("resolve authorized temporary draft");
    assert_eq!(resolved_draft.status, PlaybackSourceStatus::Ready);
    assert_eq!(
        resolved_draft.url.as_deref(),
        Some(png_grant.url().as_str())
    );

    let unauthorized_path = ws.path().join("never-validated.png");
    fs::copy(
        fixtures_dir().join("images/sample-1x1.png"),
        &unauthorized_path,
    )
    .expect("copy");
    let denied = registry
        .resolve_temporary_draft_playback(unauthorized_path.to_str().expect("utf8"))
        .await;
    assert!(matches!(denied, Err(AppError::PermissionDenied(_))));
}

#[tokio::test]
async fn playback_registry_enforces_project_isolation_relink_close_and_temporary_draft_reset() {
    use senz_studio_lib::media::playback::{MediaPlaybackRegistry, PlaybackSourceStatus};
    use tauri::http::{Method, Request, StatusCode};

    let ws = IsolatedMediaDir::new("playback-project-isolation");
    let global_db = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open global db");
    let service = ProjectService::new(DatabaseManager::new(global_db), ws.path().join("projects"));
    let metadata_service = MediaMetadataService::default();
    let registry = MediaPlaybackRegistry::new();

    let source_dir = ws.path().join("external");
    let moved_dir = ws.path().join("moved");
    fs::create_dir_all(&source_dir).expect("source dir");
    fs::create_dir_all(&moved_dir).expect("moved dir");

    let img_a = source_dir.join("project-a.png");
    let wav_b = source_dir.join("project-b.wav");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &img_a).expect("copy a");
    fs::copy(fixtures_dir().join("audio/sample-silence.wav"), &wav_b).expect("copy b");

    // 1. Temporary draft grant works while no project is active, then is revoked on reset
    let temp_grant = registry
        .issue_temporary_draft_grant(img_a.clone(), LocalImportPolicy::default())
        .await
        .expect("temp draft grant");
    let temp_req = Request::builder()
        .method(Method::GET)
        .uri(temp_grant.url())
        .body(Vec::new())
        .expect("temp req");
    assert_eq!(
        registry.handle_protocol_request(temp_req).await.status(),
        StatusCode::OK
    );

    let revoked_drafts = registry
        .revoke_temporary_drafts()
        .expect("revoke temporary drafts");
    assert_eq!(revoked_drafts, 1);
    let temp_req_after = Request::builder()
        .method(Method::GET)
        .uri(temp_grant.url())
        .body(Vec::new())
        .expect("temp req after reset");
    assert_eq!(
        registry
            .handle_protocol_request(temp_req_after)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // 2. Project A creation & import -> grant authorized
    let project_a = service
        .create_project(CreateProjectInput {
            name: "Project Alpha".to_string(),
            folder_slug: Some("project-alpha".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project a");
    registry
        .activate_project(&project_a.config.id, true)
        .expect("activate a");

    let db_a = service
        .db_manager()
        .active_project()
        .await
        .expect("active db a");
    let imported_a = import_local_media_paths_to_project(
        &db_a,
        vec![img_a.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import a");
    let asset_a = imported_a.imported[0].asset.clone();

    let resolved_a = registry
        .resolve_project_asset_playback(
            &project_a.config.id,
            &asset_a,
            LocalImportPolicy::default(),
        )
        .await
        .expect("resolve asset a");
    assert_eq!(resolved_a.status, PlaybackSourceStatus::Ready);
    let url_a = resolved_a.url.clone().expect("url a");
    assert!(!url_a.contains("project-a.png"));

    let req_a_ok = Request::builder()
        .method(Method::GET)
        .uri(&url_a)
        .body(Vec::new())
        .expect("req a ok");
    assert_eq!(
        registry.handle_protocol_request(req_a_ok).await.status(),
        StatusCode::OK
    );

    // 3. Switch to Project B -> Project A grant is revoked and cross-project resolution fails
    let project_b = service
        .create_project(CreateProjectInput {
            name: "Project Beta".to_string(),
            folder_slug: Some("project-beta".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project b");
    registry
        .sync_project_assets(&project_b.config.id, &[], LocalImportPolicy::default())
        .await
        .expect("sync b");

    let req_a_cross = Request::builder()
        .method(Method::GET)
        .uri(&url_a)
        .body(Vec::new())
        .expect("req a cross project");
    assert_eq!(
        registry.handle_protocol_request(req_a_cross).await.status(),
        StatusCode::FORBIDDEN
    );
    let resolve_a_cross = registry
        .resolve_project_asset_playback(
            &project_a.config.id,
            &asset_a,
            LocalImportPolicy::default(),
        )
        .await;
    assert!(matches!(
        resolve_a_cross,
        Err(AppError::PermissionDenied(_))
    ));

    // Import into Project B, verify playback, then close Project B -> revoked immediately
    let db_b = service
        .db_manager()
        .active_project()
        .await
        .expect("active db b");
    let imported_b = import_local_media_paths_to_project(
        &db_b,
        vec![wav_b.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import b");
    let asset_b = imported_b.imported[0].asset.clone();
    let resolved_b = registry
        .resolve_project_asset_playback(
            &project_b.config.id,
            &asset_b,
            LocalImportPolicy::default(),
        )
        .await
        .expect("resolve b");
    let url_b = resolved_b.url.expect("url b");

    service.close_project().await.expect("close b");
    registry.revoke_active_project().expect("revoke b");
    let req_b_closed = Request::builder()
        .method(Method::GET)
        .uri(&url_b)
        .body(Vec::new())
        .expect("req b after close");
    assert_eq!(
        registry
            .handle_protocol_request(req_b_closed)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // 4. Reopen Project A, move & relink file -> old grant revoked, fresh grant works
    let reopened_a = service
        .open_project(&project_a.config.id)
        .await
        .expect("reopen a");
    registry
        .sync_project_assets(
            &reopened_a.config.id,
            &reopened_a.media_assets,
            LocalImportPolicy::default(),
        )
        .await
        .expect("sync a");
    let before_relink = registry
        .resolve_project_asset_playback(
            &reopened_a.config.id,
            &reopened_a.media_assets[0],
            LocalImportPolicy::default(),
        )
        .await
        .expect("before relink");
    let old_url = before_relink.url.expect("old url");

    let moved_a = moved_dir.join("project-a-moved.png");
    fs::rename(&img_a, &moved_a).expect("move a");
    let active_db_a = service
        .db_manager()
        .active_project()
        .await
        .expect("active db a");
    let relinked = relink_external_media_asset(
        &active_db_a,
        &asset_a.id,
        moved_a,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("relink a");
    registry
        .revoke_project_asset(&reopened_a.config.id, &relinked.id)
        .expect("revoke old asset grant");
    let new_grant = registry
        .issue_project_asset_grant(
            &reopened_a.config.id,
            &relinked,
            LocalImportPolicy::default(),
        )
        .await
        .expect("reissue grant after relink");
    assert_ne!(new_grant.url(), old_url);

    let old_req = Request::builder()
        .method(Method::GET)
        .uri(&old_url)
        .body(Vec::new())
        .expect("old url req");
    assert_eq!(
        registry.handle_protocol_request(old_req).await.status(),
        StatusCode::FORBIDDEN
    );
    let new_req = Request::builder()
        .method(Method::GET)
        .uri(new_grant.url())
        .body(Vec::new())
        .expect("new url req");
    assert_eq!(
        registry.handle_protocol_request(new_req).await.status(),
        StatusCode::OK
    );

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn playback_protocol_detects_missing_replaced_and_mkv_unsupported_preview_safely() {
    use senz_studio_lib::media::format::NativePreviewSupport;
    use senz_studio_lib::media::playback::{MediaPlaybackRegistry, PlaybackSourceStatus};
    use tauri::http::{Method, Request, StatusCode};

    let ws = IsolatedMediaDir::new("playback-missing-replaced-mkv");
    let registry = MediaPlaybackRegistry::new();

    // 1. Missing file after grant issuance -> 404 FILE_MISSING and resolve returns Missing
    let missing_png = ws.path().join("will-vanish.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &missing_png).expect("copy png");
    let missing_grant = registry
        .issue_temporary_draft_grant(missing_png.clone(), LocalImportPolicy::default())
        .await
        .expect("grant vanishing png");
    fs::remove_file(&missing_png).expect("delete png");

    let missing_req = Request::builder()
        .method(Method::GET)
        .uri(missing_grant.url())
        .body(Vec::new())
        .expect("missing req");
    let missing_res = registry.handle_protocol_request(missing_req).await;
    assert_eq!(missing_res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        missing_res
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("FILE_MISSING")
    );

    // 2. Replaced file after grant issuance -> 404 FILE_REPLACED and resolve returns Replaced
    let replaced_png = ws.path().join("will-be-replaced.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &replaced_png).expect("copy png");
    let replaced_grant = registry
        .issue_temporary_draft_grant(replaced_png.clone(), LocalImportPolicy::default())
        .await
        .expect("grant replaceable png");
    let replaced_canonical = replaced_grant.canonical_path.to_string_lossy().into_owned();

    // Replace file in-place with different length/content
    let mut tampered = fs::read(&replaced_png).expect("read original");
    tampered.extend_from_slice(b"EXTRA_TAMPERED_BYTES");
    fs::write(&replaced_png, &tampered).expect("overwrite file");

    let resolved_replaced = registry
        .resolve_temporary_draft_playback(&replaced_canonical)
        .await
        .expect("resolve replaced");
    assert_eq!(resolved_replaced.status, PlaybackSourceStatus::Replaced);
    assert!(resolved_replaced.url.is_none());

    // Re-issue a fresh grant on a second file and verify protocol handler directly returns 404 FILE_REPLACED
    let replaced_2 = ws.path().join("replaced-protocol.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &replaced_2).expect("copy png 2");
    let grant_2 = registry
        .issue_temporary_draft_grant(replaced_2.clone(), LocalImportPolicy::default())
        .await
        .expect("grant 2");
    fs::write(&replaced_2, b"not even a png anymore and different size!").expect("replace 2");
    let req_2 = Request::builder()
        .method(Method::GET)
        .uri(grant_2.url())
        .body(Vec::new())
        .expect("req 2");
    let res_2 = registry.handle_protocol_request(req_2).await;
    assert_eq!(res_2.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        res_2
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("FILE_REPLACED")
    );

    // 3. Valid MKV signature resolves honestly as UnsupportedPreview (Option A decision)
    let mkv_path = ws.path().join("clip.mkv");
    let mut mkv_bytes = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x82, 0x88];
    mkv_bytes.extend_from_slice(b"matroska");
    mkv_bytes.resize(64, 0u8);
    fs::write(&mkv_path, &mkv_bytes).expect("write mkv");

    let mkv_grant = registry
        .issue_temporary_draft_grant(mkv_path.clone(), LocalImportPolicy::default())
        .await
        .expect("issue mkv grant");
    let mkv_resolved = registry
        .resolve_temporary_draft_playback(mkv_grant.canonical_path.to_str().expect("utf8"))
        .await
        .expect("resolve mkv");
    assert_eq!(
        mkv_resolved.status,
        PlaybackSourceStatus::UnsupportedPreview
    );
    assert!(mkv_resolved.url.is_none());
    assert!(mkv_resolved.grant_id.is_none());
    assert_eq!(mkv_resolved.mime_type, "video/x-matroska");
    assert_eq!(
        mkv_resolved.native_preview_support,
        NativePreviewSupport::Unsupported
    );
    assert!(mkv_resolved.unsupported_reason.is_some());
}

#[tokio::test]
async fn playback_protocol_concurrent_requests_respect_grant_revocation_without_bypass() {
    use senz_studio_lib::media::playback::MediaPlaybackRegistry;
    use tauri::http::{Method, Request, StatusCode, header};

    let ws = IsolatedMediaDir::new("playback-concurrent-revocation");
    let mp4_path = ws.path().join("concurrent.mp4");
    let mut mp4_bytes = Vec::with_capacity(8192);
    mp4_bytes.extend_from_slice(b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41");
    for i in 0..8168usize {
        mp4_bytes.push((i % 251) as u8);
    }
    fs::write(&mp4_path, &mp4_bytes).expect("write concurrent mp4");

    let registry = MediaPlaybackRegistry::with_test_config("tauri://localhost", 1024, 4096, 2048);
    let grant = registry
        .issue_temporary_draft_grant(mp4_path, LocalImportPolicy::default())
        .await
        .expect("issue grant");
    let grant_url = grant.url();

    // Launch 24 concurrent streaming readers while revoking mid-flight
    let mut handles = Vec::with_capacity(25);
    for worker in 0..24usize {
        let reg = registry.clone();
        let url = grant_url.clone();
        let expected_slice = mp4_bytes[worker * 16..worker * 16 + 16].to_vec();
        handles.push(tokio::spawn(async move {
            let range_val = format!("bytes={}-{}", worker * 16, worker * 16 + 15);
            for _ in 0..10 {
                let req = Request::builder()
                    .method(Method::GET)
                    .uri(&url)
                    .header(header::RANGE, &range_val)
                    .body(Vec::new())
                    .expect("req");
                let res = reg.handle_protocol_request(req).await;
                match res.status() {
                    StatusCode::PARTIAL_CONTENT => {
                        assert_eq!(res.body(), &expected_slice);
                    }
                    StatusCode::FORBIDDEN => {}
                    other => panic!("Unexpected status during concurrent revocation: {other}"),
                }
            }
        }));
    }

    let revoker_reg = registry.clone();
    handles.push(tokio::spawn(async move {
        tokio::task::yield_now().await;
        revoker_reg
            .revoke_temporary_drafts()
            .expect("concurrent revoke");
    }));

    for handle in handles {
        handle.await.expect("task completed without panic");
    }

    // After revocation finishes, 100% of subsequent requests MUST return 403 Forbidden
    for _ in 0..8 {
        let req = Request::builder()
            .method(Method::GET)
            .uri(&grant_url)
            .header(header::RANGE, "bytes=0-15")
            .body(Vec::new())
            .expect("post-revoke req");
        assert_eq!(
            registry.handle_protocol_request(req).await.status(),
            StatusCode::FORBIDDEN
        );
    }
}

#[tokio::test]
async fn playback_protocol_enforces_exact_origin_cors_and_webview_context() {
    use senz_studio_lib::media::playback::MediaPlaybackRegistry;
    use tauri::http::{Method, Request, StatusCode, header};

    let ws = IsolatedMediaDir::new("playback-origin-cors");
    let png_path = ws.path().join("cors.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &png_path).expect("copy png");

    let registry = MediaPlaybackRegistry::with_origin("http://localhost:1420");
    let grant = registry
        .issue_temporary_draft_grant(png_path, LocalImportPolicy::default())
        .await
        .expect("issue grant");

    // 1. Exact trusted origin -> 200 OK with exact ACAO, Vary: Origin, and exposed range headers (never *)
    let ok_req = Request::builder()
        .method(Method::GET)
        .uri(grant.url())
        .header(header::ORIGIN, "http://localhost:1420")
        .body(Vec::new())
        .expect("ok origin req");
    let ok_res = registry.handle_protocol_request(ok_req).await;
    assert_eq!(ok_res.status(), StatusCode::OK);
    assert_eq!(
        ok_res
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("http://localhost:1420")
    );
    assert_eq!(
        ok_res
            .headers()
            .get(header::VARY)
            .and_then(|v| v.to_str().ok()),
        Some("Origin")
    );
    assert_eq!(
        ok_res
            .headers()
            .get(header::ACCESS_CONTROL_EXPOSE_HEADERS)
            .and_then(|v| v.to_str().ok()),
        Some("Content-Range, Content-Length, Accept-Ranges")
    );

    // 2. Trusted-origin error response (e.g. 416) still includes exact-origin CORS headers
    let err_req = Request::builder()
        .method(Method::GET)
        .uri(grant.url())
        .header(header::ORIGIN, "http://localhost:1420")
        .header(header::RANGE, "bytes=999999-")
        .body(Vec::new())
        .expect("err origin req");
    let err_res = registry.handle_protocol_request(err_req).await;
    assert_eq!(err_res.status(), StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(
        err_res
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("http://localhost:1420")
    );

    // 3. Unexpected Origin headers -> 403 ORIGIN_NOT_ALLOWED with NO Access-Control-Allow-Origin
    for bad_origin in [
        "https://evil.example",
        "http://localhost:9999",
        "null",
        "tauri://localhost",
        "*",
    ] {
        let req = Request::builder()
            .method(Method::GET)
            .uri(grant.url())
            .header(header::ORIGIN, bad_origin)
            .body(Vec::new())
            .expect("bad origin req");
        let res = registry.handle_protocol_request(req).await;
        assert_eq!(
            res.status(),
            StatusCode::FORBIDDEN,
            "origin '{bad_origin}' must be denied"
        );
        assert!(
            res.headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none()
        );
    }

    // 4. Absent Origin on main webview is deliberately permitted (native WKWebView <video>/<img>)
    let absent_origin_req = Request::builder()
        .method(Method::GET)
        .uri(grant.url())
        .body(Vec::new())
        .expect("absent origin req");
    assert_eq!(
        registry
            .handle_protocol_request_with_context("main", absent_origin_req)
            .await
            .status(),
        StatusCode::OK
    );

    // 5. Non-main webview label -> 403 WEBVIEW_NOT_ALLOWED with NO CORS header
    let wrong_webview_req = Request::builder()
        .method(Method::GET)
        .uri(grant.url())
        .header(header::ORIGIN, "http://localhost:1420")
        .body(Vec::new())
        .expect("wrong webview req");
    let wrong_wv_res = registry
        .handle_protocol_request_with_context("popup", wrong_webview_req)
        .await;
    assert_eq!(wrong_wv_res.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        wrong_wv_res
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("WEBVIEW_NOT_ALLOWED")
    );
    assert!(
        wrong_wv_res
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none()
    );
}

#[tokio::test]
async fn playback_protocol_blocks_symlinks_fifos_and_same_length_in_place_mutations() {
    use senz_studio_lib::media::playback::MediaPlaybackRegistry;
    use std::io::Write;
    use tauri::http::{Method, Request, StatusCode};

    let ws = IsolatedMediaDir::new("playback-toctou-symlink-fifo");
    let registry = MediaPlaybackRegistry::new();

    // 1. Symlink swap after grant issuance -> 404 FILE_REPLACED
    let orig_png = ws.path().join("orig.png");
    let decoy_png = ws.path().join("decoy.png");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &orig_png).expect("copy orig");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &decoy_png).expect("copy decoy");

    let sym_grant = registry
        .issue_temporary_draft_grant(orig_png.clone(), LocalImportPolicy::default())
        .await
        .expect("issue symlink test grant");
    fs::remove_file(&orig_png).expect("remove orig");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&decoy_png, &orig_png).expect("create symlink swap");

    let sym_req = Request::builder()
        .method(Method::GET)
        .uri(sym_grant.url())
        .body(Vec::new())
        .expect("sym req");
    let sym_res = registry.handle_protocol_request(sym_req).await;
    assert_eq!(sym_res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        sym_res
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("FILE_REPLACED")
    );

    // 2. Unix FIFO swap after grant issuance -> returns 404 FILE_REPLACED immediately without blocking
    #[cfg(target_os = "macos")]
    {
        let fifo_target = ws.path().join("fifo-clip.png");
        fs::copy(fixtures_dir().join("images/sample-1x1.png"), &fifo_target).expect("copy fifo");
        let fifo_grant = registry
            .issue_temporary_draft_grant(fifo_target.clone(), LocalImportPolicy::default())
            .await
            .expect("issue fifo grant");
        fs::remove_file(&fifo_target).expect("remove regular file");

        let mkfifo_status = std::process::Command::new("/usr/bin/mkfifo")
            .arg(&fifo_target)
            .status()
            .expect("spawn mkfifo");
        assert!(mkfifo_status.success(), "mkfifo succeeded");

        let fifo_req = Request::builder()
            .method(Method::GET)
            .uri(fifo_grant.url())
            .body(Vec::new())
            .expect("fifo req");
        let fifo_res = tokio::time::timeout(
            Duration::from_secs(2),
            registry.handle_protocol_request(fifo_req),
        )
        .await
        .expect("FIFO open must not block thanks to O_NONBLOCK");
        assert_eq!(fifo_res.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            fifo_res
                .headers()
                .get("x-senz-media-error")
                .and_then(|v| v.to_str().ok()),
            Some("FILE_REPLACED")
        );
    }

    // 3. Same-length in-place mutation (same inode, same size, updated ctime/mtime) -> 404 FILE_REPLACED
    let inplace_mp4 = ws.path().join("inplace.mp4");
    let mut initial_bytes = Vec::with_capacity(64);
    initial_bytes.extend_from_slice(b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41");
    initial_bytes.resize(64, b'A');
    fs::write(&inplace_mp4, &initial_bytes).expect("write initial mp4");

    let inplace_grant = registry
        .issue_temporary_draft_grant(inplace_mp4.clone(), LocalImportPolicy::default())
        .await
        .expect("issue inplace grant");

    // Sleep briefly to ensure distinct filesystem timestamp, then overwrite same length in place
    tokio::time::sleep(Duration::from_millis(20)).await;
    let mut mutated_bytes = initial_bytes.clone();
    mutated_bytes[63] = b'Z';
    let mut f = fs::OpenOptions::new()
        .write(true)
        .open(&inplace_mp4)
        .expect("open for same-length in-place write");
    f.write_all(&mutated_bytes).expect("write mutated");
    f.sync_all().expect("sync mutated");
    drop(f);

    let inplace_req = Request::builder()
        .method(Method::GET)
        .uri(inplace_grant.url())
        .body(Vec::new())
        .expect("inplace req");
    let inplace_res = registry.handle_protocol_request(inplace_req).await;
    assert_eq!(inplace_res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        inplace_res
            .headers()
            .get("x-senz-media-error")
            .and_then(|v| v.to_str().ok()),
        Some("FILE_REPLACED")
    );
}

#[tokio::test]
async fn playback_registry_enforces_finder_only_draft_promotion_project_transitions_and_relink_errors()
 {
    use senz_studio_lib::media::playback::MediaPlaybackRegistry;
    use tauri::http::{Method, Request, StatusCode};

    let ws = IsolatedMediaDir::new("playback-hardening-lifecycle");
    let global_db = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open global db");
    let service = ProjectService::new(DatabaseManager::new(global_db), ws.path().join("projects"));
    let metadata_service = MediaMetadataService::default();
    let registry = MediaPlaybackRegistry::new();

    let authorized_png = ws.path().join("finder-picked.png");
    let unauthorized_png = ws.path().join("arbitrary-unpicked.png");
    let wrong_hash_png = ws.path().join("different-content.png");
    fs::copy(
        fixtures_dir().join("images/sample-1x1.png"),
        &authorized_png,
    )
    .expect("copy auth");
    fs::copy(
        fixtures_dir().join("images/sample-1x1.png"),
        &unauthorized_png,
    )
    .expect("copy unauth");
    let mut diff_bytes = fs::read(&authorized_png).expect("read png");
    diff_bytes.extend_from_slice(b"DIFF");
    fs::write(&wrong_hash_png, &diff_bytes).expect("write wrong hash png");

    // 1. Finder-authorized file passes verify_temporary_draft_paths; arbitrary unpicked path is rejected
    let draft_grant = registry
        .issue_temporary_draft_grant(authorized_png.clone(), LocalImportPolicy::default())
        .await
        .expect("finder grant");
    let auth_canonical = draft_grant.canonical_path.to_string_lossy().into_owned();
    registry
        .verify_temporary_draft_paths(std::slice::from_ref(&auth_canonical))
        .expect("authorized draft path passes");

    let unauth_canonical = fs::canonicalize(&unauthorized_png)
        .expect("canon unauth")
        .to_string_lossy()
        .into_owned();
    let unauth_check =
        registry.verify_temporary_draft_paths(&[auth_canonical.clone(), unauth_canonical]);
    assert!(matches!(unauth_check, Err(AppError::PermissionDenied(_))));

    // 2. Creating/opening a project revokes stale TemporaryDraft grants and blocks new draft grants while open
    let project = service
        .create_project(CreateProjectInput {
            name: "Transition Guard".to_string(),
            folder_slug: Some("transition-guard".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project");
    registry
        .sync_project_assets(
            &project.config.id,
            &project.media_assets,
            LocalImportPolicy::default(),
        )
        .await
        .expect("sync project assets");

    // Stale temporary grant is revoked immediately while project is open
    let stale_while_open = Request::builder()
        .method(Method::GET)
        .uri(draft_grant.url())
        .body(Vec::new())
        .expect("stale req");
    assert_eq!(
        registry
            .handle_protocol_request(stale_while_open)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // Attempting to mint a TemporaryDraft grant while project is active is rejected under write lock
    let draft_while_active = registry
        .issue_temporary_draft_grant(authorized_png.clone(), LocalImportPolicy::default())
        .await;
    assert!(matches!(
        draft_while_active,
        Err(AppError::PermissionDenied(_))
    ));

    // 3. Closing the project MUST NOT resurrect the stale pre-project TemporaryDraft grant!
    registry.revoke_active_project().expect("revoke active");
    service.close_project().await.expect("close project");

    let stale_after_close = Request::builder()
        .method(Method::GET)
        .uri(draft_grant.url())
        .body(Vec::new())
        .expect("stale after close");
    assert_eq!(
        registry
            .handle_protocol_request(stale_after_close)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // 4. Failed relink (SHA-256 mismatch) preserves integrity and revoking old grant stays enforced
    let reopened = service
        .open_project(&project.config.id)
        .await
        .expect("reopen");
    registry
        .sync_project_assets(
            &reopened.config.id,
            &reopened.media_assets,
            LocalImportPolicy::default(),
        )
        .await
        .expect("sync reopened");
    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active db");
    let imported = import_local_media_paths_to_project(
        &active_db,
        vec![authorized_png.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import auth png");
    let asset = imported.imported[0].asset.clone();
    let old_grant = registry
        .issue_project_asset_grant(&reopened.config.id, &asset, LocalImportPolicy::default())
        .await
        .expect("issue asset grant");

    // Move original so asset is missing, then attempt relink with wrong-hash file -> must fail cleanly
    fs::remove_file(&authorized_png).expect("remove original");
    let bad_relink = relink_external_media_asset(
        &active_db,
        &asset.id,
        wrong_hash_png,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await;
    assert!(matches!(bad_relink, Err(AppError::ContentHashMismatch(_))));

    // Old grant against deleted file returns 404 FILE_MISSING and auto-revokes itself
    let old_missing_req = Request::builder()
        .method(Method::GET)
        .uri(old_grant.url())
        .body(Vec::new())
        .expect("old missing req");
    assert_eq!(
        registry
            .handle_protocol_request(old_missing_req)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(registry.active_grant_count(), 0);

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn project_media_removal_and_delete_all_preserve_external_files_and_revoke_grants_safely() {
    use senz_studio_lib::media::persistence::{
        remove_all_project_media_assets, remove_project_media_asset,
    };
    use senz_studio_lib::media::playback::MediaPlaybackRegistry;
    use tauri::http::{Method, Request, StatusCode};

    let ws = IsolatedMediaDir::new("media-removal");
    let global_db = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open global db");
    let service = ProjectService::new(DatabaseManager::new(global_db), ws.path().join("projects"));
    let metadata_service = MediaMetadataService::default();
    let registry = MediaPlaybackRegistry::with_origin("http://localhost:1420");

    let external_dir = ws.path().join("user-external-media");
    fs::create_dir_all(&external_dir).expect("create external dir");
    let external_png = external_dir.join("poster.png");
    let external_wav = external_dir.join("sound.wav");
    fs::copy(fixtures_dir().join("images/sample-1x1.png"), &external_png).expect("copy png");
    fs::copy(
        fixtures_dir().join("audio/sample-silence.wav"),
        &external_wav,
    )
    .expect("copy wav");

    // 0. Temporary draft single-path grant revocation removes ONLY the targeted path
    let draft_png_grant = registry
        .issue_temporary_draft_grant(external_png.clone(), LocalImportPolicy::default())
        .await
        .expect("draft png grant");
    let draft_wav_grant = registry
        .issue_temporary_draft_grant(external_wav.clone(), LocalImportPolicy::default())
        .await
        .expect("draft wav grant");
    assert!(
        registry
            .revoke_temporary_draft_path(&draft_png_grant.canonical_path.to_string_lossy())
            .expect("revoke single draft path")
    );
    let revoked_draft_req = Request::builder()
        .method(Method::GET)
        .uri(draft_png_grant.url())
        .body(Vec::new())
        .expect("revoked draft req");
    assert_eq!(
        registry
            .handle_protocol_request(revoked_draft_req)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
    let intact_draft_req = Request::builder()
        .method(Method::HEAD)
        .uri(draft_wav_grant.url())
        .body(Vec::new())
        .expect("intact draft req");
    assert_eq!(
        registry
            .handle_protocol_request(intact_draft_req)
            .await
            .status(),
        StatusCode::OK
    );

    // 1. Create active project, import both external files, assign them to Rank 1 & Rank 2
    let created = service
        .create_project(CreateProjectInput {
            name: "Asset Removal QA".to_string(),
            folder_slug: Some("asset-removal-qa".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project");
    registry
        .sync_project_assets(&created.config.id, &[], LocalImportPolicy::default())
        .await
        .expect("activate project in registry");

    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active project db");
    let imported = import_local_media_paths_to_project(
        &active_db,
        vec![external_png.clone(), external_wav.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("import external fixtures");
    assert_eq!(imported.imported.len(), 2);

    let png_asset = imported.imported[0].asset.clone();
    let wav_asset = imported.imported[1].asset.clone();
    let slot1_id = created.ranking_clips[0].id.clone();
    let slot2_id = created.ranking_clips[1].id.clone();

    RankingService::assign_media_to_slot(&active_db, &slot1_id, Some(&png_asset.id))
        .await
        .expect("assign png to rank 1");
    RankingService::assign_media_to_slot(&active_db, &slot2_id, Some(&wav_asset.id))
        .await
        .expect("assign wav to rank 2");

    let png_grant = registry
        .issue_project_asset_grant(&created.config.id, &png_asset, LocalImportPolicy::default())
        .await
        .expect("png grant");
    let wav_grant = registry
        .issue_project_asset_grant(&created.config.id, &wav_asset, LocalImportPolicy::default())
        .await
        .expect("wav grant");

    // 2. Defense-in-depth: removing assigned asset with unassign_ranking_slots = false MUST fail with AssetInUse
    let blocked = remove_project_media_asset(&active_db, &png_asset.id, false).await;
    assert!(matches!(blocked, Err(AppError::AssetInUse(_))));

    // 3. Confirmed individual removal unassigns Rank 1, deletes DB row, revokes grant, and NEVER deletes disk file
    let single_outcome = remove_project_media_asset(&active_db, &png_asset.id, true)
        .await
        .expect("remove single assigned asset");
    assert_eq!(single_outcome.removed_asset_ids, vec![png_asset.id.clone()]);
    assert_eq!(single_outcome.affected_clip_ids, vec![slot1_id.clone()]);
    assert_eq!(single_outcome.media_assets.len(), 1);
    assert_eq!(single_outcome.ranking_clips[0].media_asset_id, None);
    assert_eq!(single_outcome.ranking_clips[0].start_us, 0);
    assert_eq!(single_outcome.ranking_clips[0].end_us, 0);
    assert_eq!(
        single_outcome.ranking_clips[1].media_asset_id.as_deref(),
        Some(wav_asset.id.as_str())
    );
    assert!(
        external_png.is_file(),
        "external PNG on disk MUST remain untouched"
    );

    assert!(
        registry
            .revoke_project_asset(&created.config.id, &png_asset.id)
            .expect("revoke removed asset grant")
    );
    let revoked_png_req = Request::builder()
        .method(Method::GET)
        .uri(png_grant.url())
        .body(Vec::new())
        .expect("revoked png req");
    assert_eq!(
        registry
            .handle_protocol_request(revoked_png_req)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // 4. Delete All removes remaining assets, unassigns Rank 2, revokes grants WITHOUT clearing active_project_id
    let all_outcome = remove_all_project_media_assets(&active_db, true)
        .await
        .expect("remove all project media");
    assert_eq!(all_outcome.removed_asset_ids, vec![wav_asset.id.clone()]);
    assert_eq!(all_outcome.affected_clip_ids, vec![slot2_id.clone()]);
    assert!(all_outcome.media_assets.is_empty());
    assert_eq!(all_outcome.ranking_clips[1].media_asset_id, None);
    assert!(
        external_wav.is_file(),
        "external WAV on disk MUST remain untouched"
    );

    registry
        .revoke_project_grants_only(&created.config.id)
        .expect("revoke grants keeping active project");
    assert_eq!(
        registry.active_project_id().as_deref(),
        Some(created.config.id.as_str()),
        "Delete All MUST keep active_project_id intact for subsequent imports"
    );

    let revoked_wav_req = Request::builder()
        .method(Method::GET)
        .uri(wav_grant.url())
        .body(Vec::new())
        .expect("revoked wav req");
    assert_eq!(
        registry
            .handle_protocol_request(revoked_wav_req)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    // 5. Re-importing into the still-open project immediately works and issues a fresh valid grant
    let reimported = import_local_media_paths_to_project(
        &active_db,
        vec![external_png.clone()],
        None,
        LocalImportPolicy::default(),
        &metadata_service,
        None,
    )
    .await
    .expect("re-import into open project after Delete All");
    let fresh_grant = registry
        .issue_project_asset_grant(
            &created.config.id,
            &reimported.imported[0].asset,
            LocalImportPolicy::default(),
        )
        .await
        .expect("fresh grant succeeds because active_project_id remained active");
    let fresh_req = Request::builder()
        .method(Method::HEAD)
        .uri(fresh_grant.url())
        .body(Vec::new())
        .expect("fresh req");
    assert_eq!(
        registry.handle_protocol_request(fresh_req).await.status(),
        StatusCode::OK
    );

    // 6. Close and reopen project -> clean state with zero orphaned records
    service.close_project().await.expect("close");
    let reopened = service
        .open_project(&created.config.id)
        .await
        .expect("reopen");
    assert_eq!(reopened.media_assets.len(), 1);
    assert_eq!(reopened.ranking_clips.len(), 2);
    assert_eq!(reopened.ranking_clips[0].media_asset_id, None);
    assert_eq!(reopened.ranking_clips[1].media_asset_id, None);

    service.db_manager().shutdown().await.expect("shutdown");
}

#[test]
#[ignore = "Pending Milestone 2, Stage 5: Direct HTTPS MediaDownloadManager & SSRF pipeline"]
fn authorized_direct_https_url_import_validates_ssrf_mime_and_signature() {
    // Stage 4 integration harness (using a local mock HTTP server,
    // never live external internet URLs in standard CI/test runs):
    // - Verify DirectMediaUrlAdapter capability checks & streaming download
    // - Verify private/loopback IP blocking, redirect checks, size cap, MIME + magic-byte checks
    // - Verify sanitized storage under <ProjectDir>/assets/imported/ and import_jobs persistence
}
