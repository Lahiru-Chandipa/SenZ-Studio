use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use senz_studio_lib::db::GlobalDb;
use senz_studio_lib::domain::time::{RationalFps, validate_non_negative_us, validate_positive_us};
use senz_studio_lib::error::AppError;
use senz_studio_lib::services::project_service::{derive_safe_slug, validate_project_name};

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
