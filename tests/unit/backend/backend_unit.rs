use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use senz_studio_lib::db::GlobalDb;
use senz_studio_lib::domain::ranking::{
    ClipAnimationTransition, ClipPositionOffsets, ClipTitleStyle, RankNumberAppearance,
    RankingClipProperties, default_ranking_clip_properties_json, validate_clip_volume,
    validate_gain,
};
use senz_studio_lib::domain::time::{RationalFps, validate_non_negative_us, validate_positive_us};
use senz_studio_lib::error::AppError;
use senz_studio_lib::media::binary_resolver::BinaryResolver;
use senz_studio_lib::media::ffprobe::{
    parse_ffprobe_json, parse_rational_fps, parse_seconds_str_to_us,
};
use senz_studio_lib::media::format::{
    MediaFormat, MediaKind, detect_signature_from_bytes, format_from_extension,
    sanitize_display_name, validate_extension_and_signature,
};
use senz_studio_lib::media::hash::{
    SHA256_CHUNK_SIZE_BYTES, compute_file_sha256, compute_file_sha256_blocking,
};
use senz_studio_lib::services::project_service::{derive_safe_slug, validate_project_name};
use tokio_util::sync::CancellationToken;

/// RAII temporary directory isolated under std::env::temp_dir() that removes
/// itself on drop so backend tests never touch real user directories.
struct TempTestDir {
    path: PathBuf,
}

impl TempTestDir {
    fn new(prefix: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "senz_studio_{prefix}_{}_{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create isolated temp test directory");
        Self { path: dir }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempTestDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[test]
fn temp_test_directory_is_isolated_and_cleaned_up_on_drop() {
    let tracked_path: PathBuf;
    {
        let temp = TempTestDir::new("backend_unit");
        tracked_path = temp.path().to_path_buf();
        let probe_file = tracked_path.join("probe.txt");
        fs::write(&probe_file, b"isolated").expect("write probe file inside temp dir");
        assert!(probe_file.exists());
    }
    assert!(
        !tracked_path.exists(),
        "TempTestDir must clean up temporary test artifacts on drop"
    );
}

#[test]
fn crate_metadata_matches_senz_studio_package() {
    assert_eq!(env!("CARGO_PKG_NAME"), "senz-studio");
    assert!(!env!("CARGO_PKG_VERSION").is_empty());
}

#[test]
fn rational_fps_and_microsecond_validators_enforce_invariants() {
    let fps_30 = RationalFps::new(30, 1).expect("valid 30fps");
    assert_eq!(fps_30.num, 30);
    assert_eq!(fps_30.den, 1);

    let ntsc = RationalFps::new(30_000, 1_001).expect("valid 29.97fps");
    assert_eq!(ntsc.num, 30_000);

    assert!(matches!(
        RationalFps::new(0, 1),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        RationalFps::new(30, -1),
        Err(AppError::Validation(_))
    ));

    assert_eq!(validate_non_negative_us("start_us", 0).unwrap(), 0);
    assert!(matches!(
        validate_non_negative_us("start_us", -1),
        Err(AppError::Validation(_))
    ));
    assert_eq!(
        validate_positive_us("duration_us", 1_000_000).unwrap(),
        1_000_000
    );
    assert!(matches!(
        validate_positive_us("duration_us", 0),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn app_error_serializes_with_structured_ipc_payload() {
    let busy = AppError::DbBusy("database is locked".to_string());
    let busy_json = serde_json::to_value(&busy).expect("serialize AppError");
    assert_eq!(busy_json["code"], "DB_BUSY");
    assert_eq!(busy_json["retryable"], true);

    let in_use = AppError::AssetInUse("clip-1".to_string());
    let in_use_json = serde_json::to_value(&in_use).expect("serialize AssetInUse");
    assert_eq!(in_use_json["code"], "ASSET_IN_USE");
    assert_eq!(in_use_json["retryable"], false);
}

#[test]
fn default_macos_global_db_path_matches_approved_application_support_location() {
    let path = GlobalDb::default_macos_db_path().expect("resolve macOS app.db path");
    assert!(
        path.ends_with(
            Path::new("Library")
                .join("Application Support")
                .join("com.senzstudio.app")
                .join("app.db")
        ),
        "Unexpected default global DB path: {}",
        path.display()
    );
}

#[test]
fn project_name_and_slug_validators_reject_unsafe_or_empty_inputs() {
    assert_eq!(
        validate_project_name("  Top 5 Supercars  ").expect("trimmed valid name"),
        "Top 5 Supercars"
    );
    assert!(matches!(
        validate_project_name("   "),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_project_name(&"a".repeat(101)),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_project_name("Bad\nName"),
        Err(AppError::Validation(_))
    ));

    assert_eq!(
        derive_safe_slug("Top 5 Extreme Weather!", None).expect("derived slug"),
        "top-5-extreme-weather"
    );
    assert_eq!(
        derive_safe_slug("Any Name", Some("Custom_Slug-01")).expect("custom slug"),
        "custom_slug-01"
    );
    assert!(matches!(
        derive_safe_slug("!!!", None),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        derive_safe_slug("Valid", Some("../escape")),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        derive_safe_slug("Valid", Some("nested/path")),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        derive_safe_slug("Valid", Some(".hidden")),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn media_extension_and_signature_validator_accepts_all_supported_video_image_audio_formats() {
    // Video headers
    let mp4_header = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2";
    assert_eq!(
        validate_extension_and_signature("MP4", mp4_header).expect("valid mp4"),
        MediaFormat::Mp4
    );

    let mov_header = b"\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00qt  ";
    assert_eq!(
        validate_extension_and_signature("mov", mov_header).expect("valid mov"),
        MediaFormat::Mov
    );

    let mkv_header = b"\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01\x42\x82\x88matroska";
    assert_eq!(
        validate_extension_and_signature("mkv", mkv_header).expect("valid mkv"),
        MediaFormat::Mkv
    );

    let webm_header = b"\x1A\x45\xDF\xA3\x9F\x42\x86\x81\x01\x42\x82\x84webm";
    assert_eq!(
        validate_extension_and_signature("webm", webm_header).expect("valid webm"),
        MediaFormat::Webm
    );

    // Image headers
    let png_header = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01\x00\x00\x00\x01";
    assert_eq!(
        validate_extension_and_signature("png", png_header).expect("valid png"),
        MediaFormat::Png
    );

    let jpeg_header = b"\xFF\xD8\xFF\xE0\x00\x10JFIF\x00\x01";
    assert_eq!(
        validate_extension_and_signature("jpeg", jpeg_header).expect("valid jpeg"),
        MediaFormat::Jpeg
    );
    assert_eq!(
        validate_extension_and_signature("JPG", jpeg_header).expect("valid jpg alias"),
        MediaFormat::Jpeg
    );

    let webp_header = b"RIFF\x24\x00\x00\x00WEBPVP8 \x18\x00\x00\x00";
    assert_eq!(
        validate_extension_and_signature("webp", webp_header).expect("valid webp"),
        MediaFormat::Webp
    );

    // Audio headers
    let wav_header = b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00";
    assert_eq!(
        validate_extension_and_signature("wav", wav_header).expect("valid wav"),
        MediaFormat::Wav
    );

    let mp3_id3 = b"ID3\x03\x00\x00\x00\x00\x00\x10";
    assert_eq!(
        validate_extension_and_signature("mp3", mp3_id3).expect("valid mp3 id3"),
        MediaFormat::Mp3
    );

    let mp3_raw_frame = b"\xFF\xFB\x90\x64\x00\x00\x00\x00";
    assert_eq!(
        validate_extension_and_signature("mp3", mp3_raw_frame).expect("valid mp3 raw frame"),
        MediaFormat::Mp3
    );

    let aac_adts = b"\xFF\xF1\x50\x80\x02\x1F\xFC";
    assert_eq!(
        validate_extension_and_signature("aac", aac_adts).expect("valid aac adts"),
        MediaFormat::Aac
    );

    let m4a_header = b"\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00M4A isom";
    assert_eq!(
        validate_extension_and_signature("m4a", m4a_header).expect("valid m4a"),
        MediaFormat::M4a
    );

    let mut flac_header = vec![0_u8; 42];
    flac_header[..4].copy_from_slice(b"fLaC");
    flac_header[4] = 0x80; // last metadata block + STREAMINFO (type 0)
    assert_eq!(
        validate_extension_and_signature("flac", &flac_header).expect("valid flac"),
        MediaFormat::Flac
    );

    assert_eq!(MediaFormat::Mp4.kind(), MediaKind::Video);
    assert_eq!(MediaFormat::Png.kind(), MediaKind::Image);
    assert_eq!(MediaFormat::Flac.kind(), MediaKind::Audio);
}

#[test]
fn media_signature_validator_rejects_disguised_non_media_and_mismatched_extensions() {
    // Unsupported extensions
    assert!(matches!(
        format_from_extension("exe"),
        Err(AppError::UnsupportedMediaFormat(_))
    ));
    assert!(matches!(
        format_from_extension("txt"),
        Err(AppError::UnsupportedMediaFormat(_))
    ));

    // HTML page disguised as .mp4
    let html_disguised = b"  <!DOCTYPE html><html><body>Not a video</body></html>";
    assert!(matches!(
        validate_extension_and_signature("mp4", html_disguised),
        Err(AppError::InvalidMediaFile(_))
    ));

    // Mach-O executable disguised as .mov
    let macho_disguised = b"\xCF\xFA\xED\xFE\x0C\x00\x00\x01\x00\x00\x00\x00";
    assert!(matches!(
        validate_extension_and_signature("mov", macho_disguised),
        Err(AppError::InvalidMediaFile(_))
    ));

    // Real PNG bytes disguised with .mp4 extension (cross-kind mismatch)
    let png_header = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR\x00\x00\x00\x01\x00\x00\x00\x01";
    assert!(matches!(
        validate_extension_and_signature("mp4", png_header),
        Err(AppError::InvalidMediaFile(_))
    ));

    // Truncated 2-byte file
    assert!(matches!(
        detect_signature_from_bytes(&[0xFF, 0xD8], None),
        Err(AppError::InvalidMediaFile(_))
    ));

    // Filename display sanitization & new AppError codes
    assert_eq!(
        sanitize_display_name("../bad\nclip/name.mp4"),
        "..badclipname.mp4"
    );
    assert_eq!(sanitize_display_name("   "), "untitled-media");
    assert_eq!(
        AppError::UnsupportedMediaFormat("x".into()).code(),
        "UNSUPPORTED_MEDIA_FORMAT"
    );
    assert_eq!(
        AppError::InvalidMediaFile("x".into()).code(),
        "INVALID_MEDIA_FILE"
    );
    assert_eq!(AppError::FileTooLarge("x".into()).code(), "FILE_TOO_LARGE");
    assert_eq!(AppError::FileNotFound("x".into()).code(), "FILE_NOT_FOUND");
}

#[test]
fn ffprobe_duration_and_rational_fps_parsers_preserve_exact_integer_precision() {
    assert_eq!(parse_seconds_str_to_us("0").expect("0s"), 0);
    assert_eq!(parse_seconds_str_to_us("7.0").expect("7.0s"), 7_000_000);
    assert_eq!(
        parse_seconds_str_to_us("7.033333").expect("7.033333s"),
        7_033_333
    );
    assert_eq!(
        parse_seconds_str_to_us("1.0000005").expect("rounds half-up"),
        1_000_001
    );
    assert!(matches!(
        parse_seconds_str_to_us("-1.5"),
        Err(AppError::MediaProbeFailed(_))
    ));
    assert!(matches!(
        parse_seconds_str_to_us("N/A"),
        Err(AppError::MediaProbeFailed(_))
    ));

    assert_eq!(
        parse_rational_fps("30/1").expect("30fps"),
        RationalFps { num: 30, den: 1 }
    );
    assert_eq!(
        parse_rational_fps("30000/1001").expect("29.97fps"),
        RationalFps {
            num: 30_000,
            den: 1_001
        }
    );
    assert_eq!(
        parse_rational_fps("60000/2000").expect("gcd reduced"),
        RationalFps { num: 30, den: 1 }
    );
    assert!(matches!(
        parse_rational_fps("0/0"),
        Err(AppError::MediaProbeFailed(_))
    ));
    assert!(matches!(
        parse_rational_fps("30/0"),
        Err(AppError::MediaProbeFailed(_))
    ));
}

#[test]
fn ffprobe_json_parser_handles_video_image_audio_and_malformed_payloads() {
    let video_json = r#"{
        "streams": [
            {
                "codec_type": "video",
                "codec_name": "h264",
                "width": 1080,
                "height": 1920,
                "avg_frame_rate": "30000/1001",
                "r_frame_rate": "30000/1001",
                "duration": "7.500000"
            },
            {
                "codec_type": "audio",
                "codec_name": "aac",
                "sample_rate": "48000",
                "channels": 2
            }
        ],
        "format": {
            "format_name": "mov,mp4,m4a,3gp,3g2,mj2",
            "duration": "7.500000",
            "size": "4194304",
            "bit_rate": "4473924"
        }
    }"#;
    let video = parse_ffprobe_json(video_json, MediaKind::Video, 100).expect("parse video");
    assert_eq!(video.width, Some(1080));
    assert_eq!(video.height, Some(1920));
    assert_eq!(video.duration_us, Some(7_500_000));
    assert_eq!(
        video.fps,
        Some(RationalFps {
            num: 30_000,
            den: 1_001
        })
    );
    assert_eq!(video.video_codec.as_deref(), Some("h264"));
    assert!(video.has_audio);
    assert_eq!(video.audio_codec.as_deref(), Some("aac"));
    assert_eq!(video.audio_sample_rate, Some(48_000));
    assert_eq!(video.audio_channels, Some(2));
    assert_eq!(video.file_size_bytes, 4_194_304);

    // Still image without duration or FPS must succeed cleanly
    let image_json = r#"{
        "streams": [
            { "codec_type": "video", "codec_name": "png", "width": 1920, "height": 1080 }
        ],
        "format": { "format_name": "png_pipe", "size": "20480" }
    }"#;
    let image = parse_ffprobe_json(image_json, MediaKind::Image, 20480).expect("parse image");
    assert_eq!(image.kind, MediaKind::Image);
    assert_eq!(image.width, Some(1920));
    assert_eq!(image.height, Some(1080));
    assert_eq!(image.duration_us, None);
    assert_eq!(image.fps, None);
    assert_eq!(image.video_codec.as_deref(), Some("png"));
    assert!(!image.has_audio);

    // Audio with embedded attached_pic cover art must still parse as pure audio
    let audio_json = r#"{
        "streams": [
            { "codec_type": "video", "codec_name": "mjpeg", "width": 500, "height": 500, "disposition": { "attached_pic": 1 } },
            { "codec_type": "audio", "codec_name": "mp3", "sample_rate": "44100", "channels": 2, "duration": "12.250000" }
        ],
        "format": { "format_name": "mp3", "duration": "12.250000", "size": "196608" }
    }"#;
    let audio = parse_ffprobe_json(audio_json, MediaKind::Audio, 196608).expect("parse audio");
    assert_eq!(audio.kind, MediaKind::Audio);
    assert_eq!(audio.duration_us, Some(12_250_000));
    assert_eq!(audio.audio_codec.as_deref(), Some("mp3"));
    assert_eq!(audio.audio_sample_rate, Some(44_100));
    assert_eq!(audio.audio_channels, Some(2));
    assert_eq!(audio.width, None);
    assert_eq!(audio.height, None);

    // Malformed & empty payloads rejected cleanly
    assert!(matches!(
        parse_ffprobe_json("{not json", MediaKind::Video, 100),
        Err(AppError::MediaProbeFailed(_))
    ));
    assert!(matches!(
        parse_ffprobe_json("", MediaKind::Video, 100),
        Err(AppError::MediaProbeFailed(_))
    ));
}

#[tokio::test]
async fn binary_resolver_rejects_invalid_override_and_maps_probe_error_codes() {
    let resolver =
        BinaryResolver::with_overrides(Some(PathBuf::from("/nonexistent/bin/ffprobe")), None);
    let err = resolver.resolve_ffprobe().await;
    assert!(matches!(err, Err(AppError::BinaryNotFound(_))));

    let timeout_err = AppError::MediaProbeTimeout("timed out".into());
    assert_eq!(timeout_err.code(), "MEDIA_PROBE_TIMEOUT");
    assert!(timeout_err.is_retryable());

    let probe_err = AppError::MediaProbeFailed("bad stream".into());
    assert_eq!(probe_err.code(), "MEDIA_PROBE_FAILED");
    assert!(!probe_err.is_retryable());
}

#[tokio::test]
async fn full_file_streaming_sha256_handles_empty_large_tail_changes_and_cancellation() {
    let temp = TempTestDir::new("sha256_unit");

    // 1. Empty file matches standard NIST SHA-256("")
    let empty_path = temp.path().join("empty.bin");
    fs::write(&empty_path, b"").expect("write empty file");
    let empty_hash = compute_file_sha256(empty_path, None)
        .await
        .expect("hash empty file");
    assert_eq!(
        empty_hash,
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );

    // 2. Known "abc" vector matches standard NIST SHA-256("abc")
    let abc_path = temp.path().join("abc.bin");
    fs::write(&abc_path, b"abc").expect("write abc file");
    let abc_hash = compute_file_sha256(abc_path, None)
        .await
        .expect("hash abc file");
    assert_eq!(
        abc_hash,
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );

    // 3. Large multi-chunk file (> 4 * 64 KiB): changing 1 byte at the very end MUST change the hash
    let large_len = SHA256_CHUNK_SIZE_BYTES * 5 + 123;
    let mut bytes_a = vec![0x42_u8; large_len];
    let large_a = temp.path().join("large_a.bin");
    fs::write(&large_a, &bytes_a).expect("write large_a");

    let last_idx = bytes_a.len() - 1;
    bytes_a[last_idx] = 0x43;
    let large_b = temp.path().join("large_b.bin");
    fs::write(&large_b, &bytes_a).expect("write large_b");

    let hash_a = compute_file_sha256(large_a.clone(), None)
        .await
        .expect("hash large_a");
    let hash_b = compute_file_sha256(large_b, None)
        .await
        .expect("hash large_b");
    assert_eq!(hash_a.len(), 64);
    assert_ne!(
        hash_a, hash_b,
        "Full-file SHA-256 must detect single-byte differences near the end of multi-chunk files"
    );

    // 4. Pre-cancelled token aborts cleanly with ImportCancelled
    let token = CancellationToken::new();
    token.cancel();
    let cancel_err = compute_file_sha256_blocking(&large_a, Some(&token));
    assert!(matches!(cancel_err, Err(AppError::ImportCancelled(_))));

    // 5. Missing file returns FileNotFound & new error codes match contract
    let missing_err = compute_file_sha256(temp.path().join("missing.bin"), None).await;
    assert!(matches!(missing_err, Err(AppError::FileNotFound(_))));
    assert_eq!(
        AppError::ContentHashMismatch("x".into()).code(),
        "CONTENT_HASH_MISMATCH"
    );
    assert_eq!(
        AppError::ImportCancelled("x".into()).code(),
        "IMPORT_CANCELLED"
    );
}

#[test]
fn ranking_clip_properties_validation_enforces_schema_and_bounds() {
    // 1. Default JSON round-trips cleanly and matches struct default
    let default_json = default_ranking_clip_properties_json();
    let parsed_default =
        RankingClipProperties::from_json_validated(&default_json).expect("valid default json");
    assert_eq!(parsed_default, RankingClipProperties::default());

    let serialized = parsed_default
        .to_validated_json()
        .expect("serialize validated default");
    let roundtrip =
        RankingClipProperties::from_json_validated(&serialized).expect("roundtrip default");
    assert_eq!(roundtrip, parsed_default);

    // 2. Unsupported schemaVersion rejected
    let bad_schema = RankingClipProperties {
        schema_version: 99,
        ..Default::default()
    };
    assert!(matches!(
        bad_schema.validate(),
        Err(AppError::Validation(_))
    ));

    // 3. Out-of-range position offset rejected
    let bad_pos = RankingClipProperties {
        position: ClipPositionOffsets {
            top: 101,
            right: 0,
            left: 0,
            bottom: 0,
        },
        ..Default::default()
    };
    assert!(matches!(bad_pos.validate(), Err(AppError::Validation(_))));

    // 4. Invalid hex colors, badge size, title size, and presets rejected
    let bad_badge = RankingClipProperties {
        number_appearance: RankNumberAppearance {
            label_override: Some("Top\n1".to_string()),
            color: "#F59E0B".to_string(),
            size_percent: 100,
            ..Default::default()
        },
        ..Default::default()
    };
    assert!(matches!(bad_badge.validate(), Err(AppError::Validation(_))));

    let bad_color = RankingClipProperties {
        title_style: ClipTitleStyle {
            color: "red".to_string(),
            font_size: 28,
            ..Default::default()
        },
        ..Default::default()
    };
    assert!(matches!(bad_color.validate(), Err(AppError::Validation(_))));

    let bad_anim = RankingClipProperties {
        animation_transition: ClipAnimationTransition {
            enter_animation: "explode_3d".to_string(),
            transition_kind: "none".to_string(),
            ..Default::default()
        },
        ..Default::default()
    };
    assert!(matches!(bad_anim.validate(), Err(AppError::Validation(_))));

    // 5. Clip volume validator enforces strict finite [0.0, 1.0] (0%–100%)
    assert_eq!(
        validate_clip_volume("volume", 0.0).expect("min volume"),
        0.0
    );
    assert_eq!(
        validate_clip_volume("volume", 1.0).expect("max volume"),
        1.0
    );
    assert!(matches!(
        validate_clip_volume("volume", -0.01),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_clip_volume("volume", 1.01),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_clip_volume("volume", 1.5),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_clip_volume("volume", 2.0),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_clip_volume("volume", f64::NAN),
        Err(AppError::Validation(_))
    ));

    // 6. Future voiceover/sfx gain validator continues enforcing finite [0.0, 2.0]
    assert_eq!(
        validate_gain("voiceover_volume", 0.0).expect("min gain"),
        0.0
    );
    assert_eq!(
        validate_gain("voiceover_volume", 2.0).expect("max gain"),
        2.0
    );
    assert!(matches!(
        validate_gain("voiceover_volume", -0.01),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_gain("voiceover_volume", 2.01),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_gain("voiceover_volume", f64::NAN),
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        validate_gain("voiceover_volume", f64::INFINITY),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn http_byte_range_parser_handles_valid_bounded_malformed_and_unsatisfiable_ranges() {
    use senz_studio_lib::media::playback::{
        RangeParseError, ResolvedByteRange, parse_http_byte_range,
    };

    // Valid closed, open-ended, and suffix ranges
    assert_eq!(
        parse_http_byte_range("bytes=0-1", 1000, 512),
        Ok(ResolvedByteRange {
            start: 0,
            end: 1,
            total_size: 1000
        })
    );
    assert_eq!(
        parse_http_byte_range("bytes=900-", 1000, 512),
        Ok(ResolvedByteRange {
            start: 900,
            end: 999,
            total_size: 1000
        })
    );
    assert_eq!(
        parse_http_byte_range("bytes=-64", 1000, 512),
        Ok(ResolvedByteRange {
            start: 936,
            end: 999,
            total_size: 1000
        })
    );

    // Bounded chunk clamping prevents loading whole multi-GB files in a single response
    assert_eq!(
        parse_http_byte_range("bytes=0-", 10_000, 256),
        Ok(ResolvedByteRange {
            start: 0,
            end: 255,
            total_size: 10_000
        })
    );
    assert_eq!(
        parse_http_byte_range("bytes=100-99999", 10_000, 256),
        Ok(ResolvedByteRange {
            start: 100,
            end: 355,
            total_size: 10_000
        })
    );
    assert_eq!(
        parse_http_byte_range("bytes=-5000", 10_000, 256),
        Ok(ResolvedByteRange {
            start: 9744,
            end: 9999,
            total_size: 10_000
        })
    );

    // Malformed syntax & unsupported multi-range / units -> BadSyntax (400)
    assert_eq!(
        parse_http_byte_range("items=0-1", 1000, 256),
        Err(RangeParseError::BadSyntax)
    );
    assert_eq!(
        parse_http_byte_range("bytes=0-1, 2-3", 1000, 256),
        Err(RangeParseError::BadSyntax)
    );
    assert_eq!(
        parse_http_byte_range("bytes=-", 1000, 256),
        Err(RangeParseError::BadSyntax)
    );
    assert_eq!(
        parse_http_byte_range("bytes=abc-10", 1000, 256),
        Err(RangeParseError::BadSyntax)
    );

    // Unsatisfiable ranges -> 416
    assert_eq!(
        parse_http_byte_range("bytes=1000-", 1000, 256),
        Err(RangeParseError::Unsatisfiable)
    );
    assert_eq!(
        parse_http_byte_range("bytes=50-10", 1000, 256),
        Err(RangeParseError::Unsatisfiable)
    );
    assert_eq!(
        parse_http_byte_range("bytes=-0", 1000, 256),
        Err(RangeParseError::Unsatisfiable)
    );
    assert_eq!(
        parse_http_byte_range("bytes=0-0", 0, 256),
        Err(RangeParseError::Unsatisfiable)
    );
}

#[test]
fn media_format_mime_allowlist_and_native_preview_capabilities_are_strict() {
    use senz_studio_lib::media::format::{MediaFormat, NativePreviewSupport};

    let cases = [
        (
            MediaFormat::Mp4,
            "video/mp4",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Mov,
            "video/quicktime",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Mkv,
            "video/x-matroska",
            NativePreviewSupport::Unsupported,
        ),
        (
            MediaFormat::Webm,
            "video/webm",
            NativePreviewSupport::Partial,
        ),
        (
            MediaFormat::Png,
            "image/png",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Jpeg,
            "image/jpeg",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Webp,
            "image/webp",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Mp3,
            "audio/mpeg",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Wav,
            "audio/wav",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Aac,
            "audio/aac",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::M4a,
            "audio/mp4",
            NativePreviewSupport::Supported,
        ),
        (
            MediaFormat::Flac,
            "audio/flac",
            NativePreviewSupport::Supported,
        ),
    ];

    for (fmt, expected_mime, expected_support) in cases {
        assert_eq!(fmt.mime_type(), expected_mime);
        assert_eq!(fmt.native_preview_support(), expected_support);
    }
    assert!(MediaFormat::Mkv.native_preview_note().is_some());
    assert!(MediaFormat::Webm.native_preview_note().is_some());
    assert!(MediaFormat::Mp4.native_preview_note().is_none());
}

#[test]
fn playback_range_unit_is_case_insensitive_and_uri_and_origin_validation_are_strict() {
    use senz_studio_lib::media::playback::{
        DEFAULT_PROD_APP_ORIGIN, ResolvedByteRange, derive_trusted_app_origin,
        extract_validated_grant_id, parse_http_byte_range,
    };

    // Case-insensitive HTTP range unit (RFC 9110 §14.1.1)
    assert_eq!(
        parse_http_byte_range("BYTES=0-3", 100, 64),
        Ok(ResolvedByteRange {
            start: 0,
            end: 3,
            total_size: 100
        })
    );
    assert_eq!(
        parse_http_byte_range("Bytes=10-19", 100, 64),
        Ok(ResolvedByteRange {
            start: 10,
            end: 19,
            total_size: 100
        })
    );

    // Strict URI validation: exact senzmedia://localhost/<64-lowercase-hex>
    let valid_token = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    let valid_uri: tauri::http::Uri = format!("senzmedia://localhost/{valid_token}")
        .parse()
        .expect("valid uri");
    assert_eq!(extract_validated_grant_id(&valid_uri), Some(valid_token));

    let rejected_uris = [
        format!("/{valid_token}"),          // missing scheme & host
        format!("senzmedia:{valid_token}"), // authority-form missing host/path
        format!("senzmedia://localhost:1420/{valid_token}"), // unexpected port
        format!("http://localhost/{valid_token}"), // wrong scheme
        format!("senzmedia://otherhost/{valid_token}"), // wrong host
        format!("senzmedia://localhost/{valid_token}/extra"), // extra segment
        format!("senzmedia://localhost/{valid_token}?a=1"), // query string
        format!("senzmedia://localhost/{}", valid_token.to_uppercase()), // uppercase hex
        "senzmedia://localhost/../etc/passwd".to_string(),
    ];
    for raw in rejected_uris {
        let uri: tauri::http::Uri = raw.parse().expect("parse rejected uri");
        assert!(
            extract_validated_grant_id(&uri).is_none(),
            "URI '{raw}' must be rejected"
        );
    }

    // Trusted origin derivation from Tauri config (never wildcard, never external host)
    let dev_url = url::Url::parse("http://localhost:1420/index.html").expect("dev url");
    assert_eq!(
        derive_trusted_app_origin(Some(&dev_url), true),
        "http://localhost:1420"
    );
    assert_eq!(
        derive_trusted_app_origin(Some(&dev_url), false),
        DEFAULT_PROD_APP_ORIGIN
    );
    let untrusted_url = url::Url::parse("https://evil.example/app").expect("evil url");
    assert_eq!(
        derive_trusted_app_origin(Some(&untrusted_url), true),
        DEFAULT_PROD_APP_ORIGIN
    );
    assert_eq!(
        derive_trusted_app_origin(None, true),
        DEFAULT_PROD_APP_ORIGIN
    );
}

#[test]
fn ranking_header_style_and_extended_clip_properties_validate_and_load_legacy_json() {
    use senz_studio_lib::domain::ranking::{RankingClipProperties, RankingHeaderStyle};

    // Legacy minimal header JSON hydrates cleanly with documented defaults
    let legacy_header =
        RankingHeaderStyle::from_json_validated(r#"{"schemaVersion":1}"#).expect("legacy header");
    assert_eq!(legacy_header, RankingHeaderStyle::default());
    assert!(legacy_header.enabled);
    assert_eq!(legacy_header.font_family, "Archivo Black");
    assert_eq!(legacy_header.x_percent, 50);
    assert_eq!(legacy_header.y_percent, 0);
    assert_eq!(legacy_header.width_percent, 100);
    assert_eq!(legacy_header.height_percent, 10);
    assert_eq!(legacy_header.corner_radius_px, 0);
    assert_eq!(legacy_header.blur_px, 8);
    assert_eq!(legacy_header.alignment, "center");
    assert!(legacy_header.bold);
    assert!(!legacy_header.italic);

    // Custom header style validates and round-trips cleanly
    let custom_header = RankingHeaderStyle {
        enabled: true,
        font_family: "Impact".to_string(),
        background_color: "#112233".to_string(),
        background_opacity: 85,
        blur_px: 16,
        x_percent: 48,
        y_percent: 4,
        width_percent: 68,
        height_percent: 14,
        corner_radius_px: 8,
        alignment: "left".to_string(),
        font_size: 36,
        bold: false,
        italic: true,
        text_color: "#FACC15".to_string(),
        stroke_color: "#0A0A0A".to_string(),
        stroke_width: 4,
        ..RankingHeaderStyle::default()
    };
    let serialized = custom_header
        .to_validated_json()
        .expect("serialize custom header");
    let round_tripped =
        RankingHeaderStyle::from_json_validated(&serialized).expect("parse custom header");
    assert_eq!(round_tripped, custom_header);

    // Reject out-of-range header values
    let mut bad_font = custom_header.clone();
    bad_font.font_family = "Comic Sans Malicious".to_string();
    assert!(matches!(bad_font.validate(), Err(AppError::Validation(_))));

    let mut bad_height = custom_header.clone();
    bad_height.height_percent = 50;
    assert!(matches!(
        bad_height.validate(),
        Err(AppError::Validation(_))
    ));

    let mut bad_radius = custom_header.clone();
    bad_radius.corner_radius_px = 40;
    assert!(matches!(
        bad_radius.validate(),
        Err(AppError::Validation(_))
    ));

    let mut bad_width = custom_header.clone();
    bad_width.width_percent = 15;
    assert!(matches!(bad_width.validate(), Err(AppError::Validation(_))));

    let mut bad_blur = custom_header.clone();
    bad_blur.blur_px = 40;
    assert!(matches!(bad_blur.validate(), Err(AppError::Validation(_))));

    let mut bad_align = custom_header.clone();
    bad_align.alignment = "justify".to_string();
    assert!(matches!(bad_align.validate(), Err(AppError::Validation(_))));

    let mut bad_stroke = custom_header.clone();
    bad_stroke.stroke_width = 20;
    assert!(matches!(
        bad_stroke.validate(),
        Err(AppError::Validation(_))
    ));

    // Legacy clip properties JSON (missing new x_percent, y_percent, bold, stroke_* fields) hydrates cleanly
    let legacy_clip_json = r##"{"schemaVersion":1,"position":{"top":0,"right":0,"left":0,"bottom":0},"number_appearance":{"label_override":"#1","color":"#EF4444","size_percent":120},"title_style":{"color":"#60A5FA","font_size":34},"animation_transition":{"enter_animation":"none","transition_kind":"none"},"voiceover_volume":1.0,"sfx_gain":0.8,"is_muted":false}"##;
    let parsed_clip =
        RankingClipProperties::from_json_validated(legacy_clip_json).expect("legacy clip props");
    assert_eq!(parsed_clip.number_appearance.x_percent, 6);
    assert_eq!(parsed_clip.number_appearance.y_percent, None);
    assert!(parsed_clip.number_appearance.bold);
    assert_eq!(parsed_clip.number_appearance.stroke_color, "#000000");
    assert_eq!(parsed_clip.number_appearance.stroke_width, 2);
    assert!(parsed_clip.title_style.enabled);
    assert!(parsed_clip.title_style.bold);
    assert_eq!(parsed_clip.title_style.stroke_color, "#000000");
    assert_eq!(parsed_clip.title_style.stroke_width, 2);
    assert_eq!(parsed_clip.title_style.x_percent, 50);
    assert_eq!(parsed_clip.title_style.y_percent, 78);

    let mut disabled_label = parsed_clip.clone();
    disabled_label.title_style.enabled = false;
    let disabled_json = disabled_label
        .to_validated_json()
        .expect("serialize disabled clip label");
    let disabled_rt =
        RankingClipProperties::from_json_validated(&disabled_json).expect("roundtrip disabled");
    assert!(!disabled_rt.title_style.enabled);

    // Reject out-of-range extended clip properties
    let mut bad_x = parsed_clip.clone();
    bad_x.number_appearance.x_percent = 105;
    assert!(matches!(bad_x.validate(), Err(AppError::Validation(_))));

    let mut bad_y = parsed_clip.clone();
    bad_y.number_appearance.y_percent = Some(-1);
    assert!(matches!(bad_y.validate(), Err(AppError::Validation(_))));

    let mut bad_title_stroke = parsed_clip;
    bad_title_stroke.title_style.stroke_width = 15;
    assert!(matches!(
        bad_title_stroke.validate(),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn rich_text_document_validates_multiline_runs_and_rejects_unsafe_payloads() {
    use senz_studio_lib::domain::ranking::{
        RankingClipProperties, RankingHeaderStyle, RichTextDocument, RichTextLine, RichTextRun,
        RichTextRunStyle,
    };

    let doc = RichTextDocument {
        schema_version: 1,
        lines: vec![
            RichTextLine {
                runs: vec![
                    RichTextRun {
                        text: "Ranking ".to_string(),
                        style: None,
                    },
                    RichTextRun {
                        text: "funny".to_string(),
                        style: Some(RichTextRunStyle {
                            color: Some("#EF4444".to_string()),
                            bold: Some(true),
                            italic: None,
                            underline: None,
                            font_size: Some(42),
                            font_family: Some("Impact".to_string()),
                        }),
                    },
                ],
            },
            RichTextLine {
                runs: vec![
                    RichTextRun {
                        text: "baby".to_string(),
                        style: Some(RichTextRunStyle {
                            color: Some("#FACC15".to_string()),
                            bold: None,
                            italic: Some(true),
                            underline: None,
                            font_size: None,
                            font_family: None,
                        }),
                    },
                    RichTextRun {
                        text: " moments".to_string(),
                        style: None,
                    },
                ],
            },
        ],
    };

    let header = RankingHeaderStyle {
        rich_text: Some(doc.clone()),
        ..RankingHeaderStyle::default()
    };
    let serialized_header = header
        .to_validated_json()
        .expect("serialize header with rich_text");
    let parsed_header =
        RankingHeaderStyle::from_json_validated(&serialized_header).expect("roundtrip header");
    assert_eq!(parsed_header.rich_text, Some(doc.clone()));

    let mut clip_props = RankingClipProperties::default();
    clip_props.title_style.rich_text = Some(doc);
    let serialized_clip = clip_props
        .to_validated_json()
        .expect("serialize clip with rich_text");
    let parsed_clip =
        RankingClipProperties::from_json_validated(&serialized_clip).expect("roundtrip clip");
    assert_eq!(
        parsed_clip.title_style.rich_text,
        clip_props.title_style.rich_text
    );

    // Reject raw newline inside a run (must use separate RichTextLine entries)
    let bad_newline = RichTextDocument {
        schema_version: 1,
        lines: vec![RichTextLine {
            runs: vec![RichTextRun {
                text: "line1\nline2".to_string(),
                style: None,
            }],
        }],
    };
    assert!(matches!(
        bad_newline.validate(),
        Err(AppError::Validation(_))
    ));

    // Reject invalid hex color or unsupported font_family inside a run
    let bad_color = RichTextDocument {
        schema_version: 1,
        lines: vec![RichTextLine {
            runs: vec![RichTextRun {
                text: "oops".to_string(),
                style: Some(RichTextRunStyle {
                    color: Some("red".to_string()),
                    ..Default::default()
                }),
            }],
        }],
    };
    assert!(matches!(bad_color.validate(), Err(AppError::Validation(_))));

    let bad_font = RichTextDocument {
        schema_version: 1,
        lines: vec![RichTextLine {
            runs: vec![RichTextRun {
                text: "oops".to_string(),
                style: Some(RichTextRunStyle {
                    font_family: Some("UnknownFont".to_string()),
                    ..Default::default()
                }),
            }],
        }],
    };
    assert!(matches!(bad_font.validate(), Err(AppError::Validation(_))));
}

#[test]
fn project_settings_and_clip_overrides_validate_bounds_enums_and_load_legacy_json() {
    use senz_studio_lib::domain::ranking::{
        CanvasBackgroundSettings, ClipBackgroundOverride, ProjectSettings, RankNumberPanelOverride,
        RankingClipProperties, RankingNumberGlobalSettings, RankingNumberPanelLayout,
    };

    // 1. Legacy project_config.settings_json (`{"schemaVersion":1}` and unknown fields like `snap`) load safely
    let legacy_empty =
        ProjectSettings::from_json_validated(r#"{"schemaVersion":1}"#).expect("legacy minimal");
    assert_eq!(legacy_empty, ProjectSettings::default());
    assert_eq!(legacy_empty.canvas_background.mode, "solid");
    assert!(legacy_empty.ranking_numbers.enabled);

    let legacy_with_extra =
        ProjectSettings::from_json_validated(r#"{"schemaVersion":1,"snap":true}"#)
            .expect("legacy with unknown field");
    assert_eq!(legacy_with_extra, ProjectSettings::default());

    // 2. Full custom ProjectSettings round-trip cleanly
    let custom_settings = ProjectSettings {
        schema_version: 1,
        canvas_background: CanvasBackgroundSettings {
            mode: "blurred".to_string(),
            blur_intensity: 80,
            fill_mode: "cover".to_string(),
        },
        ranking_numbers: RankingNumberGlobalSettings {
            enabled: true,
            font_family: "Impact".to_string(),
            size_percent: 140,
            color: "#60A5FA".to_string(),
            bold: true,
            stroke_enabled: true,
            stroke_color: "#111827".to_string(),
            stroke_width: 5,
            panel: RankingNumberPanelLayout {
                x_percent: 6,
                y_percent: 22,
                width_percent: 32,
                height_percent: 54,
                horizontal_align: "center".to_string(),
                vertical_align: "center".to_string(),
                row_spacing_px: 16,
                proportional_scale: true,
            },
            active_highlight_mode: "glow".to_string(),
            active_highlight_color: "#FACC15".to_string(),
        },
    };
    let serialized = custom_settings
        .to_validated_json()
        .expect("serialize custom project settings");
    let roundtripped =
        ProjectSettings::from_json_validated(&serialized).expect("roundtrip project settings");
    assert_eq!(roundtripped, custom_settings);

    // 3. Reject invalid background mode, blur intensity, panel bounds, and highlight mode
    let mut bad_mode = custom_settings.clone();
    bad_mode.canvas_background.mode = "radial".to_string();
    assert!(matches!(bad_mode.validate(), Err(AppError::Validation(_))));

    let mut bad_blur = custom_settings.clone();
    bad_blur.canvas_background.blur_intensity = 101;
    assert!(matches!(bad_blur.validate(), Err(AppError::Validation(_))));

    let mut bad_panel_w = custom_settings.clone();
    bad_panel_w.ranking_numbers.panel.width_percent = 4;
    assert!(matches!(
        bad_panel_w.validate(),
        Err(AppError::Validation(_))
    ));

    let mut bad_highlight = custom_settings.clone();
    bad_highlight.ranking_numbers.active_highlight_mode = "rainbow".to_string();
    assert!(matches!(
        bad_highlight.validate(),
        Err(AppError::Validation(_))
    ));

    // 4. Per-clip background override & separate panel_override validate and round-trip cleanly
    let mut clip_props = RankingClipProperties {
        background_override: Some(ClipBackgroundOverride {
            inherit_global: false,
            mode: Some("blurred".to_string()),
            blur_intensity: Some(35),
            solid_color: Some("#1E293B".to_string()),
            fill_mode: Some("contain".to_string()),
        }),
        ..Default::default()
    };
    clip_props.number_appearance.inherit_global = Some(false);
    clip_props.number_appearance.font_family = Some("Montserrat".to_string());
    clip_props.number_appearance.stroke_enabled = Some(false);
    clip_props.number_appearance.panel_override = Some(RankNumberPanelOverride {
        x_percent: Some(10),
        y_percent: Some(20),
        width_percent: Some(35),
        height_percent: Some(45),
    });

    let serialized_clip = clip_props
        .to_validated_json()
        .expect("serialize clip overrides");
    let parsed_clip =
        RankingClipProperties::from_json_validated(&serialized_clip).expect("roundtrip clip");
    assert_eq!(parsed_clip, clip_props);

    // Reject out-of-bounds per-clip background & panel overrides
    let mut bad_clip = clip_props.clone();
    bad_clip.background_override = Some(ClipBackgroundOverride {
        inherit_global: false,
        solid_color: Some("bad-hex".to_string()),
        ..Default::default()
    });
    assert!(matches!(bad_clip.validate(), Err(AppError::Validation(_))));

    let mut bad_panel_override = clip_props;
    bad_panel_override.number_appearance.panel_override = Some(RankNumberPanelOverride {
        width_percent: Some(2),
        ..Default::default()
    });
    assert!(matches!(
        bad_panel_override.validate(),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn clip_title_style_alignment_hydrates_legacy_json_and_validates_bounds() {
    // Legacy clip properties JSON omitting `alignment` hydrates cleanly to `"center"`
    let legacy_json = r##"{"schemaVersion":1,"title_style":{"font_size":34,"color":"#FACC15"}}"##;
    let parsed = RankingClipProperties::from_json_validated(legacy_json)
        .expect("hydrate legacy clip title_style without alignment");
    assert_eq!(parsed.title_style.alignment, "center");
    assert_eq!(parsed.title_style.font_size, 34);
    assert_eq!(parsed.title_style.color, "#FACC15");

    // Valid alignments round-trip cleanly
    for valid_align in ["left", "center", "right"] {
        let mut props = RankingClipProperties::default();
        props.title_style.alignment = valid_align.to_string();
        let serialized = props
            .to_validated_json()
            .expect("serialize valid clip alignment");
        let roundtripped = RankingClipProperties::from_json_validated(&serialized)
            .expect("roundtrip valid clip alignment");
        assert_eq!(roundtripped.title_style.alignment, valid_align);
    }

    // Invalid alignment is rejected cleanly
    let mut bad = RankingClipProperties::default();
    bad.title_style.alignment = "justify".to_string();
    assert!(matches!(bad.validate(), Err(AppError::Validation(_))));
}

#[test]
fn phase2_clip_text_effects_video_transform_and_animation_timing_roundtrip_and_validate() {
    use senz_studio_lib::domain::ranking::{
        ClipTextBackground, ClipTextBlend, ClipTextCurve, ClipTextGlow, ClipTextShadow,
        ClipTextTransform, ClipVideoTransform, RichTextDocument, RichTextLine, RichTextRun,
        RichTextRunStyle,
    };

    // 1. Legacy JSON without any Phase 2 fields hydrates cleanly with None defaults
    let legacy_json = r##"{"schemaVersion":1,"title_style":{"font_size":30,"color":"#FFFFFF"},"animation_transition":{"enter_animation":"fade","transition_kind":"none"}}"##;
    let legacy = RankingClipProperties::from_json_validated(legacy_json)
        .expect("hydrate legacy JSON without Phase 2 fields");
    assert!(legacy.video_transform.is_none());
    assert!(legacy.title_style.underline.is_none());
    assert!(legacy.title_style.transform.is_none());
    assert!(legacy.title_style.blend.is_none());
    assert!(legacy.title_style.background.is_none());
    assert!(legacy.title_style.glow.is_none());
    assert!(legacy.title_style.shadow.is_none());
    assert!(legacy.title_style.curve.is_none());
    assert!(legacy.animation_transition.duration_ms.is_none());

    // 2. Full Phase 2 clip effects, video transform, underline, and animation timing round-trip
    let mut props = RankingClipProperties::default();
    props.title_style.underline = Some(true);
    props.title_style.letter_spacing_px = Some(4);
    props.title_style.line_height_percent = Some(135);
    props.title_style.stroke_enabled = Some(true);
    props.title_style.preset_id = Some("neon-pink".to_string());
    props.title_style.transform = Some(ClipTextTransform {
        scale_percent: Some(125),
        uniform_scale: Some(false),
        scale_x_percent: Some(110),
        scale_y_percent: Some(140),
        rotation_deg: Some(-15),
    });
    props.title_style.blend = Some(ClipTextBlend {
        enabled: true,
        mode: Some("screen".to_string()),
        opacity: Some(85),
    });
    props.title_style.background = Some(ClipTextBackground {
        enabled: true,
        style: Some("pill".to_string()),
        color: Some("#111827".to_string()),
        opacity: Some(90),
        corner_radius_px: Some(16),
        padding_x_px: Some(18),
        padding_y_px: Some(8),
        offset_x_px: Some(4),
        offset_y_px: Some(-2),
    });
    props.title_style.glow = Some(ClipTextGlow {
        enabled: true,
        preset: Some("neon".to_string()),
        color: Some("#EC4899".to_string()),
        intensity: Some(80),
        range_px: Some(24),
        offset_x_px: Some(2),
        offset_y_px: Some(-2),
    });
    props.title_style.shadow = Some(ClipTextShadow {
        enabled: true,
        color: Some("#000000".to_string()),
        opacity: Some(90),
        blur_px: Some(10),
        distance_px: Some(8),
        angle_deg: Some(-45),
    });
    props.title_style.curve = Some(ClipTextCurve {
        enabled: true,
        style: Some("arc_down".to_string()),
        strength_deg: Some(45),
    });
    props.title_style.rich_text = Some(RichTextDocument {
        schema_version: 1,
        lines: vec![RichTextLine {
            runs: vec![RichTextRun {
                text: "Underlined".to_string(),
                style: Some(RichTextRunStyle {
                    color: Some("#FACC15".to_string()),
                    bold: Some(true),
                    italic: Some(false),
                    underline: Some(true),
                    font_size: Some(36),
                    font_family: Some("Impact".to_string()),
                }),
            }],
        }],
    });
    props.video_transform = Some(ClipVideoTransform {
        scale_percent: Some(130),
        uniform_scale: Some(false),
        scale_x_percent: Some(130),
        scale_y_percent: Some(115),
        rotation_deg: Some(10),
    });
    props.animation_transition.enter_animation = "pop".to_string();
    props.animation_transition.duration_ms = Some(450);
    props.animation_transition.delay_ms = Some(150);
    props.animation_transition.transition_kind = "crossfade".to_string();
    props.animation_transition.transition_duration_ms = Some(400);

    let serialized = props
        .to_validated_json()
        .expect("serialize valid Phase 2 properties");
    let roundtripped = RankingClipProperties::from_json_validated(&serialized)
        .expect("roundtrip valid Phase 2 properties");
    assert_eq!(roundtripped, props);

    // 3. Reject out-of-bounds / invalid values across Phase 2 structs
    let mut bad_blend = props.clone();
    bad_blend.title_style.blend = Some(ClipTextBlend {
        enabled: true,
        mode: Some("invalid_blend".to_string()),
        opacity: Some(100),
    });
    assert!(matches!(bad_blend.validate(), Err(AppError::Validation(_))));

    let mut bad_curve = props.clone();
    bad_curve.title_style.curve = Some(ClipTextCurve {
        enabled: true,
        style: Some("arc_up".to_string()),
        strength_deg: Some(250),
    });
    assert!(matches!(bad_curve.validate(), Err(AppError::Validation(_))));

    let mut bad_video_scale = props.clone();
    bad_video_scale.video_transform = Some(ClipVideoTransform {
        scale_percent: Some(500),
        ..Default::default()
    });
    assert!(matches!(
        bad_video_scale.validate(),
        Err(AppError::Validation(_))
    ));

    let mut bad_anim_duration = props;
    bad_anim_duration.animation_transition.duration_ms = Some(5000);
    assert!(matches!(
        bad_anim_duration.validate(),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn main_ranking_title_advanced_effects_roundtrip_hydrate_legacy_and_validate_bounds() {
    use senz_studio_lib::domain::ranking::{
        ClipTextBackground, ClipTextBlend, ClipTextCurve, ClipTextGlow, ClipTextShadow,
        ClipTextTransform, RankingHeaderStyle,
    };

    // 1. Legacy header JSON without any new Basic/Bubble/Effects fields hydrates cleanly
    let legacy_header_json = r##"{"schemaVersion":1,"enabled":true,"font_family":"Archivo Black","font_size":32,"text_color":"#FFFFFF"}"##;
    let legacy = RankingHeaderStyle::from_json_validated(legacy_header_json)
        .expect("hydrate legacy RankingHeaderStyle");
    assert_eq!(legacy.font_size, 32);
    assert!(legacy.underline.is_none());
    assert!(legacy.transform.is_none());
    assert!(legacy.blend.is_none());
    assert!(legacy.background.is_none());
    assert!(legacy.glow.is_none());
    assert!(legacy.shadow.is_none());
    assert!(legacy.curve.is_none());

    // 2. Full Main Ranking Title Basic/Bubble/Effects payload round-trips cleanly
    let header = RankingHeaderStyle {
        underline: Some(true),
        letter_spacing_px: Some(5),
        line_height_percent: Some(140),
        stroke_enabled: Some(true),
        preset_id: Some("neon-pink".to_string()),
        transform: Some(ClipTextTransform {
            scale_percent: Some(115),
            uniform_scale: Some(false),
            scale_x_percent: Some(120),
            scale_y_percent: Some(110),
            rotation_deg: Some(-8),
        }),
        blend: Some(ClipTextBlend {
            enabled: true,
            mode: Some("screen".to_string()),
            opacity: Some(90),
        }),
        background: Some(ClipTextBackground {
            enabled: true,
            style: Some("line".to_string()),
            color: Some("#000000".to_string()),
            opacity: Some(88),
            corner_radius_px: Some(8),
            padding_x_px: Some(12),
            padding_y_px: Some(6),
            offset_x_px: Some(0),
            offset_y_px: Some(2),
        }),
        glow: Some(ClipTextGlow {
            enabled: true,
            preset: Some("neon".to_string()),
            color: Some("#EC4899".to_string()),
            intensity: Some(85),
            range_px: Some(24),
            offset_x_px: Some(0),
            offset_y_px: Some(0),
        }),
        shadow: Some(ClipTextShadow {
            enabled: true,
            color: Some("#000000".to_string()),
            opacity: Some(90),
            blur_px: Some(10),
            distance_px: Some(6),
            angle_deg: Some(-45),
        }),
        curve: Some(ClipTextCurve {
            enabled: true,
            style: Some("arc_up".to_string()),
            strength_deg: Some(40),
        }),
        ..RankingHeaderStyle::default()
    };

    let serialized = header
        .to_validated_json()
        .expect("serialize Main Ranking Title advanced style");
    let roundtripped = RankingHeaderStyle::from_json_validated(&serialized)
        .expect("roundtrip Main Ranking Title advanced style");
    assert_eq!(roundtripped, header);

    // 3. Reject out-of-bounds values cleanly
    let mut bad_spacing = header.clone();
    bad_spacing.letter_spacing_px = Some(50);
    assert!(matches!(
        bad_spacing.validate(),
        Err(AppError::Validation(_))
    ));

    let mut bad_line_height = header.clone();
    bad_line_height.line_height_percent = Some(400);
    assert!(matches!(
        bad_line_height.validate(),
        Err(AppError::Validation(_))
    ));

    let mut bad_curve = header;
    bad_curve.curve = Some(ClipTextCurve {
        enabled: true,
        style: Some("arc_up".to_string()),
        strength_deg: Some(180),
    });
    assert!(matches!(bad_curve.validate(), Err(AppError::Validation(_))));
}
