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
                        volume: 1.25,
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
    assert_eq!(reopened.ranking_config.video_height_percent, 85);
    assert_eq!(reopened.config.background_color, "#111317");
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

#[test]
#[ignore = "Pending Milestone 2, Stage 5: Direct HTTPS MediaDownloadManager & SSRF pipeline"]
fn authorized_direct_https_url_import_validates_ssrf_mime_and_signature() {
    // Stage 4 integration harness (using a local mock HTTP server,
    // never live external internet URLs in standard CI/test runs):
    // - Verify DirectMediaUrlAdapter capability checks & streaming download
    // - Verify private/loopback IP blocking, redirect checks, size cap, MIME + magic-byte checks
    // - Verify sanitized storage under <ProjectDir>/assets/imported/ and import_jobs persistence
}
