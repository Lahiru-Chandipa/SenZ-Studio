use std::fs;
use std::path::PathBuf;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("tests")
        .join("fixtures")
}

#[test]
fn synthetic_image_fixture_has_valid_png_signature() {
    let png_path = fixtures_dir().join("images").join("sample-1x1.png");
    let bytes = fs::read(&png_path).expect("read synthetic PNG fixture");
    assert!(bytes.len() >= 8, "PNG fixture should contain 8-byte header");
    assert_eq!(
        &bytes[..8],
        &[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A],
        "PNG magic signature must match"
    );
}

#[test]
fn synthetic_audio_fixture_has_valid_wav_riff_signature() {
    let wav_path = fixtures_dir().join("audio").join("sample-silence.wav");
    let bytes = fs::read(&wav_path).expect("read synthetic WAV fixture");
    assert!(
        bytes.len() >= 12,
        "WAV fixture should contain RIFF/WAVE header"
    );
    assert_eq!(&bytes[..4], b"RIFF", "WAV RIFF header must match");
    assert_eq!(&bytes[8..12], b"WAVE", "WAV WAVE format tag must match");
}

#[test]
#[ignore = "Pending Milestone 2: MediaImportService, ProviderRegistry & MediaDownloadManager"]
fn authorized_direct_https_url_import_validates_ssrf_mime_and_signature() {
    // Planned Milestone 2 integration harness (using a local mock HTTP server,
    // never live external internet URLs in standard CI/test runs):
    // - Verify DirectMediaUrlAdapter capability checks & streaming download
    // - Verify private/loopback IP blocking, redirect checks, size cap, MIME + magic-byte checks
    // - Verify sanitized storage under <ProjectDir>/assets/imported/ and import_jobs persistence
}
