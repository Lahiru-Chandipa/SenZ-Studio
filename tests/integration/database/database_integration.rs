use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::Utc;
use rusqlite::Connection;
use senz_studio_lib::db::connection::open_configured_connection;
use senz_studio_lib::db::migrations::{Migration, apply_migrations, current_schema_version};
use senz_studio_lib::db::{DatabaseManager, GlobalDb, ProjectDb, global_repo, project_repo};
use senz_studio_lib::domain::project::{
    ImportJob, MediaAsset, ProjectConfig, ProjectRegistryEntry, RankingClip, TimelineItem, Track,
};
use senz_studio_lib::domain::ranking::{
    ClipAnimationTransition, ClipPositionOffsets, ClipTitleStyle, RankNumberAppearance,
    RankingClipProperties,
};
use senz_studio_lib::domain::time::RationalFps;
use senz_studio_lib::error::AppError;
use senz_studio_lib::services::project_service::{
    CreateProjectInput, ProjectService, SaveProjectDraftInput,
};
use senz_studio_lib::services::ranking_service::{
    RankingService, ReorderRankingClipsInput, UpdateRankingClipInput,
};
use uuid::Uuid;

static WORKSPACE_COUNTER: AtomicU64 = AtomicU64::new(1);

struct IsolatedDbWorkspace {
    root: PathBuf,
}

impl IsolatedDbWorkspace {
    fn new(name: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = WORKSPACE_COUNTER.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "senz_studio_db_int_{name}_{}_{nanos}_{seq}",
            std::process::id()
        ));
        fs::create_dir_all(&root).expect("create isolated database test workspace");
        Self { root }
    }

    fn path(&self) -> &Path {
        &self.root
    }
}

impl Drop for IsolatedDbWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn sample_project_config(name: &str) -> ProjectConfig {
    let now = Utc::now().to_rfc3339();
    ProjectConfig {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        width: 1080,
        height: 1920,
        fps: RationalFps { num: 30, den: 1 },
        background_color: "#000000".to_string(),
        settings_json: r#"{"schemaVersion":1,"snap":true}"#.to_string(),
        created_at: now.clone(),
        updated_at: now,
    }
}

fn sample_media_asset(id: &str, path: &str) -> MediaAsset {
    MediaAsset {
        id: id.to_string(),
        kind: "video".to_string(),
        display_name: "clip-01.mp4".to_string(),
        storage_mode: "external".to_string(),
        source_type: "local_file".to_string(),
        source_url: None,
        source_provider: None,
        file_path: path.to_string(),
        file_size_bytes: 1_048_576,
        content_hash: "sha256:abcdef0123456789".to_string(),
        duration_us: Some(7_000_000),
        width: Some(1080),
        height: Some(1920),
        fps_num: Some(30),
        fps_den: Some(1),
        has_audio: true,
        codec_name: Some("h264".to_string()),
        thumbnail_path: None,
        waveform_path: None,
        proxy_path: None,
        is_missing: false,
        imported_at: Utc::now().to_rfc3339(),
    }
}

#[test]
fn hybrid_project_directory_layout_can_be_provisioned_in_isolation() {
    let workspace = IsolatedDbWorkspace::new("layout");
    let project_dir = workspace.path().join("sample-project");
    fs::create_dir_all(project_dir.join("assets/imported")).expect("create assets/imported dir");
    fs::create_dir_all(project_dir.join("backups")).expect("create backups dir");

    assert!(project_dir.join("assets/imported").is_dir());
    assert!(project_dir.join("backups").is_dir());
}

#[tokio::test]
async fn global_db_initializes_pragmas_migrations_settings_and_registry() {
    let ws = IsolatedDbWorkspace::new("global_init");
    let db_path = ws.path().join("app.db");
    let global = GlobalDb::open_at(&db_path).await.expect("open global db");

    assert_eq!(global.schema_version().await.expect("version"), 1);

    // Verify required PRAGMAs on active connection
    let (fk, journal_mode, busy_timeout): (i64, String, i64) = global
        .with_conn(|conn| {
            let fk: i64 = conn.query_row("PRAGMA foreign_keys;", [], |r| r.get(0))?;
            let jm: String = conn.query_row("PRAGMA journal_mode;", [], |r| r.get(0))?;
            let bt: i64 = conn.query_row("PRAGMA busy_timeout;", [], |r| r.get(0))?;
            Ok((fk, jm, bt))
        })
        .await
        .expect("query pragmas");

    assert_eq!(fk, 1);
    assert_eq!(journal_mode.to_lowercase(), "wal");
    assert_eq!(busy_timeout, 5_000);

    // Settings CRUD
    global
        .set_setting("theme".to_string(), r#""midnight""#.to_string())
        .await
        .expect("set setting");
    let setting = global
        .get_setting("theme".to_string())
        .await
        .expect("get setting")
        .expect("setting exists");
    assert_eq!(setting.value_json, r#""midnight""#);

    // Invalid JSON setting is rejected
    let invalid_json = global
        .set_setting("broken".to_string(), "{not json".to_string())
        .await;
    assert!(matches!(invalid_json, Err(AppError::Serialization(_))));

    // Registry ordering by last_opened_at DESC
    let older = ProjectRegistryEntry {
        id: "proj-1".to_string(),
        name: "Older Project".to_string(),
        project_dir: ws.path().join("proj-1").to_string_lossy().into_owned(),
        width: 1080,
        height: 1920,
        fps: RationalFps { num: 30, den: 1 },
        duration_us: 15_000_000,
        preview_thumb_path: None,
        last_opened_at: "2026-12-10T10:00:00Z".to_string(),
        created_at: "2026-12-10T09:00:00Z".to_string(),
        updated_at: "2026-12-10T10:00:00Z".to_string(),
    };
    let newer = ProjectRegistryEntry {
        id: "proj-2".to_string(),
        name: "Newer Project".to_string(),
        project_dir: ws.path().join("proj-2").to_string_lossy().into_owned(),
        width: 1920,
        height: 1080,
        fps: RationalFps { num: 60, den: 1 },
        duration_us: 30_000_000,
        preview_thumb_path: Some("thumb.jpg".to_string()),
        last_opened_at: "2026-12-11T12:00:00Z".to_string(),
        created_at: "2026-12-11T11:00:00Z".to_string(),
        updated_at: "2026-12-11T12:00:00Z".to_string(),
    };

    global.upsert_project(older).await.expect("upsert older");
    global.upsert_project(newer).await.expect("upsert newer");

    let recent = global
        .list_recent_projects(Some(10))
        .await
        .expect("list recent");
    assert_eq!(recent.len(), 2);
    assert_eq!(recent[0].id, "proj-2");
    assert_eq!(recent[1].id, "proj-1");

    // Touch older so it becomes most recent
    global
        .touch_project_last_opened("proj-1".to_string(), "2026-12-12T00:00:00Z".to_string())
        .await
        .expect("touch proj-1");
    let recent_after = global
        .list_recent_projects(Some(1))
        .await
        .expect("list top 1");
    assert_eq!(recent_after.len(), 1);
    assert_eq!(recent_after[0].id, "proj-1");

    global.close().await.expect("close global db");
    // Querying after close fails cleanly with AppError::DbClosed
    assert!(matches!(
        global.list_settings().await,
        Err(AppError::DbClosed)
    ));
}

#[tokio::test]
async fn project_db_initializes_structured_dir_ranking_records_and_persists_across_reopen() {
    let ws = IsolatedDbWorkspace::new("project_lifecycle");
    let global = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open global");
    let manager = DatabaseManager::new(global);

    let project_dir = ws.path().join("top-3-weather");
    let cfg = sample_project_config("Top 3 Weather");
    let project_id = cfg.id.clone();

    let project_db = manager
        .create_project(&project_dir, cfg)
        .await
        .expect("create project");

    // Verify structured directory & manifest
    assert!(project_dir.join("project.db").is_file());
    assert!(project_dir.join("project.json").is_file());
    assert!(project_dir.join("assets/imported").is_dir());
    assert!(project_dir.join("backups").is_dir());
    assert_eq!(project_db.schema_version().await.expect("schema v3"), 3);

    // Update ranking config & insert media asset + 2 ranking clips
    let mut ranking_cfg = project_db
        .get_ranking_config(project_id.clone())
        .await
        .expect("load ranking cfg")
        .expect("default ranking cfg exists");
    ranking_cfg.title_text = "Ranking the Top 3 Moments".to_string();
    ranking_cfg.custom_playback_order = true;
    project_db
        .upsert_ranking_config(ranking_cfg.clone())
        .await
        .expect("update ranking cfg");

    let asset = sample_media_asset("asset-1", "/tmp/external-clip-1.mp4");
    project_db
        .upsert_media_asset(asset.clone())
        .await
        .expect("upsert asset");

    let now = Utc::now().to_rfc3339();
    let clip_1 = RankingClip {
        id: "clip-1".to_string(),
        ranking_config_id: ranking_cfg.id.clone(),
        rank_number: 1,
        playback_order: 1,
        media_asset_id: Some(asset.id.clone()),
        start_us: 500_000,
        end_us: 6_500_000,
        volume: 0.85,
        title_text: "Storm Peak".to_string(),
        properties_json:
            r#"{"schemaVersion":1,"position":{"top":0,"right":0,"left":0,"bottom":0}}"#.to_string(),
        created_at: now.clone(),
        updated_at: now.clone(),
    };
    let clip_2 = RankingClip {
        id: "clip-2".to_string(),
        ranking_config_id: ranking_cfg.id.clone(),
        rank_number: 2,
        playback_order: 0,
        media_asset_id: None,
        start_us: 0,
        end_us: 4_000_000,
        volume: 1.0,
        title_text: "Runner Up".to_string(),
        properties_json: r#"{"schemaVersion":1}"#.to_string(),
        created_at: now.clone(),
        updated_at: now,
    };

    project_db
        .upsert_ranking_clip(clip_1)
        .await
        .expect("insert clip 1");
    project_db
        .upsert_ranking_clip(clip_2)
        .await
        .expect("insert clip 2");

    // Reorder playback: clip-1 first, clip-2 second
    project_db
        .reorder_ranking_clips(vec!["clip-1".to_string(), "clip-2".to_string()])
        .await
        .expect("reorder clips");

    // Close active project (WAL checkpoint + drop connection) and reopen
    manager
        .close_active_project()
        .await
        .expect("close active project");
    assert!(manager.active_project().await.is_none());

    // Repeated open & initialization must be idempotent and preserve all state
    let reopened = manager
        .open_project(&project_dir)
        .await
        .expect("reopen project");
    assert_eq!(reopened.schema_version().await.expect("version"), 3);

    let loaded_cfg = reopened
        .get_ranking_config(project_id.clone())
        .await
        .expect("get ranking cfg")
        .expect("exists");
    assert_eq!(loaded_cfg.title_text, "Ranking the Top 3 Moments");
    assert!(loaded_cfg.custom_playback_order);

    let clips = reopened
        .list_ranking_clips(loaded_cfg.id)
        .await
        .expect("list clips");
    assert_eq!(clips.len(), 2);
    assert_eq!(clips[0].id, "clip-1");
    assert_eq!(clips[0].playback_order, 0);
    assert_eq!(clips[0].start_us, 500_000);
    assert_eq!(clips[0].end_us, 6_500_000);
    assert_eq!(clips[1].id, "clip-2");
    assert_eq!(clips[1].playback_order, 1);

    let registered = manager
        .global()
        .get_project(project_id)
        .await
        .expect("lookup registry")
        .expect("project registered");
    assert_eq!(registered.name, "Top 3 Weather");

    manager.shutdown().await.expect("clean shutdown");
}

#[tokio::test]
async fn transaction_commit_and_rollback_preserve_atomicity() {
    let ws = IsolatedDbWorkspace::new("tx_atomicity");
    let global = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open global");

    // 1. Committed multi-step write persists both settings
    global
        .with_write_tx(|tx| {
            global_repo::set_app_setting(tx, "k1", r#""v1""#)?;
            global_repo::set_app_setting(tx, "k2", r#""v2""#)?;
            Ok(())
        })
        .await
        .expect("commit tx");

    assert!(
        global
            .get_setting("k1".to_string())
            .await
            .unwrap()
            .is_some()
    );
    assert!(
        global
            .get_setting("k2".to_string())
            .await
            .unwrap()
            .is_some()
    );

    // 2. Failing multi-step write rolls back earlier insert completely
    let rollback_result: Result<(), AppError> = global
        .with_write_tx(|tx| {
            global_repo::set_app_setting(tx, "k3_should_rollback", r#""temp""#)?;
            Err(AppError::Validation("simulated failure".to_string()))
        })
        .await;

    assert!(matches!(rollback_result, Err(AppError::Validation(_))));
    assert!(
        global
            .get_setting("k3_should_rollback".to_string())
            .await
            .expect("query after rollback")
            .is_none()
    );

    global.close().await.expect("close");
}

#[tokio::test]
async fn foreign_key_constraints_enforce_restrict_and_cascade_rules() {
    let ws = IsolatedDbWorkspace::new("fk_constraints");
    let project_dir = ws.path().join("fk-project");
    let cfg = sample_project_config("FK Project");
    let project_id = cfg.id.clone();

    let project_db = ProjectDb::create_in_dir(&project_dir, cfg)
        .await
        .expect("create project");

    let ranking_cfg = project_db
        .get_ranking_config(project_id)
        .await
        .unwrap()
        .unwrap();

    // 1. Inserting a ranking clip referencing a non-existent media_asset fails FK check
    let now = Utc::now().to_rfc3339();
    let bad_clip = RankingClip {
        id: "bad-clip".to_string(),
        ranking_config_id: ranking_cfg.id.clone(),
        rank_number: 1,
        playback_order: 0,
        media_asset_id: Some("missing-asset-id".to_string()),
        start_us: 0,
        end_us: 1_000_000,
        volume: 1.0,
        title_text: String::new(),
        properties_json: r#"{"schemaVersion":1}"#.to_string(),
        created_at: now.clone(),
        updated_at: now.clone(),
    };
    let fk_err = project_db.upsert_ranking_clip(bad_clip).await;
    assert!(matches!(fk_err, Err(AppError::DbConstraintViolation(_))));

    // 2. Deleting a media_asset still referenced by timeline_items / ranking_clips returns AssetInUse
    let asset = sample_media_asset("asset-referenced", "/tmp/video.mp4");
    project_db
        .upsert_media_asset(asset.clone())
        .await
        .expect("insert asset");

    let track = Track {
        id: "track-v1".to_string(),
        kind: "video".to_string(),
        name: "Video 1".to_string(),
        order_index: 0,
        is_muted: false,
        is_solo: false,
        is_locked: false,
        is_hidden: false,
        created_at: now.clone(),
    };
    project_db.insert_track(track).await.expect("insert track");

    let item = TimelineItem {
        id: "item-1".to_string(),
        track_id: "track-v1".to_string(),
        media_asset_id: Some(asset.id.clone()),
        item_kind: "video_clip".to_string(),
        label: "Intro".to_string(),
        start_us: 0,
        duration_us: 3_000_000,
        source_in_us: 0,
        source_out_us: 3_000_000,
        volume: 1.0,
        fade_in_us: 0,
        fade_out_us: 0,
        is_muted: false,
        properties_json: r#"{"schemaVersion":1}"#.to_string(),
        created_at: now.clone(),
        updated_at: now.clone(),
    };
    project_db
        .insert_timeline_item(item)
        .await
        .expect("insert timeline item");

    let delete_err = project_db.delete_media_asset(asset.id.clone()).await;
    assert!(matches!(delete_err, Err(AppError::AssetInUse(_))));

    // 3. Import job ON DELETE SET NULL + Track ON DELETE CASCADE allow clean asset deletion afterward
    let job = ImportJob {
        id: "job-1".to_string(),
        source_kind: "local_file".to_string(),
        source_input: "/tmp/video.mp4".to_string(),
        provider_id: None,
        status: "completed".to_string(),
        bytes_downloaded: 1_048_576,
        total_bytes: Some(1_048_576),
        media_asset_id: Some(asset.id.clone()),
        error_code: None,
        error_message: None,
        created_at: now.clone(),
        updated_at: now.clone(),
        finished_at: Some(now),
    };
    project_db
        .upsert_import_job(job)
        .await
        .expect("insert import job");

    project_db
        .with_write_tx(|tx| {
            tx.execute("DELETE FROM tracks WHERE id = ?1;", ["track-v1"])?;
            Ok(())
        })
        .await
        .expect("delete track (cascades timeline_items)");

    assert!(
        project_db
            .delete_media_asset(asset.id.clone())
            .await
            .expect("delete unreferenced asset")
    );

    project_db.close().await.expect("close");
}

#[tokio::test]
async fn backup_creation_and_restoration_recovers_exact_state() {
    let ws = IsolatedDbWorkspace::new("backup_restore");
    let project_dir = ws.path().join("backup-project");
    let cfg = sample_project_config("Backup Project");
    let project_id = cfg.id.clone();

    let project_db = ProjectDb::create_in_dir(&project_dir, cfg)
        .await
        .expect("create project");

    // Seed original asset & ranking title
    let asset = sample_media_asset("asset-original", "/tmp/original.mp4");
    project_db
        .upsert_media_asset(asset)
        .await
        .expect("insert original asset");

    let mut ranking_cfg = project_db
        .get_ranking_config(project_id.clone())
        .await
        .unwrap()
        .unwrap();
    ranking_cfg.title_text = "Original Saved Title".to_string();
    project_db
        .upsert_ranking_config(ranking_cfg.clone())
        .await
        .expect("save original title");

    // Create online SQLite backup in <ProjectDir>/backups/
    let backup_path = project_db.create_backup().await.expect("create backup");
    assert!(backup_path.is_file());
    assert!(backup_path.starts_with(project_dir.join("backups")));

    // Mutate live database destructively
    ranking_cfg.title_text = "Accidental Overwrite".to_string();
    project_db
        .upsert_ranking_config(ranking_cfg)
        .await
        .expect("overwrite title");
    project_db
        .delete_media_asset("asset-original".to_string())
        .await
        .expect("delete original asset");
    assert!(project_db.list_media_assets().await.unwrap().is_empty());

    // Restore from backup and verify original state returns completely
    project_db
        .restore_from_backup(&backup_path)
        .await
        .expect("restore backup");

    let restored_cfg = project_db
        .get_ranking_config(project_id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(restored_cfg.title_text, "Original Saved Title");

    let restored_assets = project_db.list_media_assets().await.unwrap();
    assert_eq!(restored_assets.len(), 1);
    assert_eq!(restored_assets[0].id, "asset-original");

    // Attempting to restore from a corrupt non-SQLite file must fail cleanly
    let bad_backup = ws.path().join("corrupt.db");
    fs::write(&bad_backup, b"not a valid sqlite database file").expect("write junk file");
    let corrupt_err = project_db.restore_from_backup(&bad_backup).await;
    assert!(matches!(corrupt_err, Err(AppError::BackupFailed(_))));

    project_db.close().await.expect("close");
}

#[test]
fn migration_version_tracking_supports_upgrades_pre_backup_and_rejects_future_versions() {
    let ws = IsolatedDbWorkspace::new("migrations_versioning");
    let db_path = ws.path().join("versioned.db");
    let backup_dir = ws.path().join("backups");

    let mut conn = open_configured_connection(&db_path).expect("open conn");

    let v1 = [Migration {
        version: 1,
        name: "0001_initial",
        sql: "CREATE TABLE items (id INTEGER PRIMARY KEY, label TEXT NOT NULL);",
    }];

    assert_eq!(
        apply_migrations(&mut conn, &v1, Some(&backup_dir)).expect("apply v1"),
        1
    );
    // Repeated initialization is idempotent
    assert_eq!(
        apply_migrations(&mut conn, &v1, Some(&backup_dir)).expect("re-apply v1"),
        1
    );
    conn.execute("INSERT INTO items (id, label) VALUES (1, 'alpha');", [])
        .expect("seed v1 row");

    // Upgrade v1 -> v2 triggers automatic pre-migration backup in backup_dir
    let v2 = [
        v1[0],
        Migration {
            version: 2,
            name: "0002_add_notes",
            sql: "ALTER TABLE items ADD COLUMN notes TEXT NOT NULL DEFAULT '';",
        },
    ];
    assert_eq!(
        apply_migrations(&mut conn, &v2, Some(&backup_dir)).expect("apply v2"),
        2
    );
    assert_eq!(current_schema_version(&conn).expect("check v2"), 2);

    let backups: Vec<PathBuf> = fs::read_dir(&backup_dir)
        .expect("read backup dir")
        .filter_map(Result::ok)
        .map(|e| e.path())
        .collect();
    assert_eq!(
        backups.len(),
        1,
        "Expected automatic pre-migration backup on v1 -> v2 upgrade"
    );

    // Opening a v2 database with an older v1 binary returns UnsupportedSchemaVersion
    let err = apply_migrations(&mut conn, &v1, Some(&backup_dir));
    assert!(matches!(
        err,
        Err(AppError::UnsupportedSchemaVersion {
            found: 2,
            supported: 1
        })
    ));
}

#[tokio::test]
async fn concurrent_async_reads_and_writes_succeed_without_blocking_or_loss() {
    let ws = IsolatedDbWorkspace::new("concurrent_access");
    let global = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open global");

    let mut handles = Vec::new();
    for idx in 0..16_u32 {
        let db = global.clone();
        handles.push(tokio::spawn(async move {
            let key = format!("worker_key_{idx}");
            let value = format!(r#"{{"worker":{idx}}}"#);
            db.set_setting(key.clone(), value.clone()).await?;
            let read_back = db.get_setting(key).await?;
            assert_eq!(read_back.map(|s| s.value_json), Some(value));
            Ok::<(), AppError>(())
        }));
    }

    for handle in handles {
        handle
            .await
            .expect("task join")
            .expect("concurrent db op succeeded");
    }

    let all_settings = global.list_settings().await.expect("list settings");
    assert_eq!(all_settings.len(), 16);
    global.close().await.expect("close");
}

#[tokio::test]
async fn invalid_paths_and_corrupt_files_return_structured_errors() {
    let ws = IsolatedDbWorkspace::new("invalid_paths");

    // 1. Empty path
    assert!(matches!(
        GlobalDb::open_at(PathBuf::new()).await,
        Err(AppError::InvalidPath(_))
    ));

    // 2. Existing directory passed as SQLite file path
    assert!(matches!(
        GlobalDb::open_at(ws.path()).await,
        Err(AppError::InvalidPath(_))
    ));

    // 3. Opening non-existent project directory
    assert!(matches!(
        ProjectDb::open_in_dir(ws.path().join("does-not-exist")).await,
        Err(AppError::InvalidPath(_))
    ));

    // 4. Opening corrupt file as SQLite database
    let corrupt_path = ws.path().join("corrupt.db");
    fs::write(&corrupt_path, b"corrupted non-sqlite header bytes").expect("write corrupt file");
    assert!(matches!(
        GlobalDb::open_at(&corrupt_path).await,
        Err(AppError::DbCorrupt(_))
    ));

    // 5. Verify direct project_repo returns NotFound on missing reorder clip ID
    let project_dir = ws.path().join("missing-clip-project");
    let project_db = ProjectDb::create_in_dir(&project_dir, sample_project_config("P"))
        .await
        .expect("create");
    let missing_err = project_db
        .with_write_tx(|tx| project_repo::reorder_ranking_clips(tx, &["nonexistent".to_string()]))
        .await;
    assert!(matches!(missing_err, Err(AppError::NotFound(_))));

    // Verify helper handles raw rusqlite Connection open error cleanly
    assert!(Connection::open(ws.path()).is_err());

    project_db.close().await.expect("close");
}

async fn make_isolated_project_service(ws: &IsolatedDbWorkspace) -> ProjectService {
    let global = GlobalDb::open_at(ws.path().join("app.db"))
        .await
        .expect("open isolated global db");
    let manager = DatabaseManager::new(global);
    ProjectService::new(manager, ws.path().join("projects"))
}

#[tokio::test]
async fn project_service_creates_lists_opens_closes_and_persists_drafts_across_reopen() {
    let ws = IsolatedDbWorkspace::new("project_service_lifecycle");
    let service = make_isolated_project_service(&ws).await;

    // 1. Initially empty project list & no active project
    assert!(
        service
            .list_projects(None)
            .await
            .expect("list empty")
            .is_empty()
    );
    assert!(
        service
            .get_project_details(None)
            .await
            .expect("no active")
            .is_none()
    );

    // 2. Create first project
    let first = service
        .create_project(CreateProjectInput {
            name: "Top 3 Weather Moments".to_string(),
            folder_slug: None,
            width: Some(1080),
            height: Some(1920),
            fps_num: Some(30),
            fps_den: Some(1),
            background_color: Some("#111317".to_string()),
        })
        .await
        .expect("create first project");

    assert_eq!(first.config.name, "Top 3 Weather Moments");
    assert_eq!(first.config.background_color, "#111317");
    assert_eq!(first.schema_version, 3);
    assert_eq!(first.ranking_clips.len(), 2);
    assert!(
        ws.path()
            .join("projects/top-3-weather-moments/project.db")
            .is_file()
    );
    assert!(
        ws.path()
            .join("projects/top-3-weather-moments/project.json")
            .is_file()
    );

    // 3. Save draft metadata & ranking settings on active project
    let saved = service
        .save_project_draft(SaveProjectDraftInput {
            name: Some("Top 3 Extreme Storms".to_string()),
            ranking_title: Some("Ranking the Top 3 Extreme Storms".to_string()),
            title_style: None,
            project_settings: None,
            video_height_percent: Some(75),
            background_color: Some("#2B2A2A".to_string()),
            enable_caption: Some(true),
            custom_playback_order: Some(true),
            playback_mode: Some("shuffle".to_string()),
        })
        .await
        .expect("save project draft");

    assert_eq!(saved.config.name, "Top 3 Extreme Storms");
    assert_eq!(
        saved.ranking_config.title_text,
        "Ranking the Top 3 Extreme Storms"
    );
    assert_eq!(saved.ranking_config.video_height_percent, 75);
    assert_eq!(saved.config.background_color, "#2B2A2A");
    assert!(saved.ranking_config.enable_caption);
    assert!(saved.ranking_config.custom_playback_order);
    assert_eq!(saved.ranking_config.playback_mode, "shuffle");

    // 4. Create a second project (switches active project cleanly)
    let second = service
        .create_project(CreateProjectInput {
            name: "Best Racing Crashes".to_string(),
            folder_slug: Some("racing-2026".to_string()),
            width: Some(1920),
            height: Some(1080),
            fps_num: Some(60),
            fps_den: Some(1),
            background_color: None,
        })
        .await
        .expect("create second project");

    assert_eq!(second.config.width, 1920);
    assert_eq!(second.config.fps.num, 60);
    assert!(ws.path().join("projects/racing-2026/project.db").is_file());

    // 5. List projects returns both registered projects
    let listed = service
        .list_projects(Some(10))
        .await
        .expect("list projects");
    assert_eq!(listed.len(), 2);

    // 6. Close active project -> active details become None
    service.close_project().await.expect("close active project");
    assert!(
        service
            .get_project_details(None)
            .await
            .expect("active after close")
            .is_none()
    );

    // 7. Reopen first project by registered ID and confirm full persisted state
    let reopened = service
        .open_project(&first.config.id)
        .await
        .expect("reopen first project");
    assert_eq!(reopened.config.id, first.config.id);
    assert_eq!(reopened.config.name, "Top 3 Extreme Storms");
    assert_eq!(
        reopened.ranking_config.title_text,
        "Ranking the Top 3 Extreme Storms"
    );
    assert_eq!(reopened.ranking_config.video_height_percent, 75);
    assert_eq!(reopened.config.background_color, "#2B2A2A");
    assert!(reopened.ranking_config.enable_caption);
    assert!(reopened.ranking_config.custom_playback_order);
    assert_eq!(reopened.ranking_config.playback_mode, "shuffle");

    // 8. Querying a non-active project by explicit ID reads cleanly without switching active project
    let inspected_second = service
        .get_project_details(Some(&second.config.id))
        .await
        .expect("inspect second project")
        .expect("second project exists");
    assert_eq!(inspected_second.config.id, second.config.id);
    let still_active = service
        .get_project_details(None)
        .await
        .expect("active still first")
        .expect("first still active");
    assert_eq!(still_active.config.id, first.config.id);

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn project_service_rejects_invalid_names_duplicate_paths_and_unknown_ids() {
    let ws = IsolatedDbWorkspace::new("project_service_validation");
    let service = make_isolated_project_service(&ws).await;

    // Invalid empty name
    let empty_err = service
        .create_project(CreateProjectInput {
            name: "   ".to_string(),
            folder_slug: None,
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await;
    assert!(matches!(empty_err, Err(AppError::Validation(_))));

    // Path traversal attempt via folder_slug
    let traversal_err = service
        .create_project(CreateProjectInput {
            name: "Escape Attempt".to_string(),
            folder_slug: Some("../../etc".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await;
    assert!(matches!(traversal_err, Err(AppError::Validation(_))));

    // Create a valid project, then attempt to overwrite the same folder slug
    let original = service
        .create_project(CreateProjectInput {
            name: "Duplicate Check".to_string(),
            folder_slug: Some("dup-folder".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create original project");

    let dup_err = service
        .create_project(CreateProjectInput {
            name: "Different Display Name".to_string(),
            folder_slug: Some("dup-folder".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await;
    assert!(matches!(dup_err, Err(AppError::Validation(_))));

    // Original project must remain intact and un-overwritten
    let fetched = service
        .get_project_details(Some(&original.config.id))
        .await
        .expect("fetch original")
        .expect("original still present");
    assert_eq!(fetched.config.name, "Duplicate Check");

    // Opening unknown project ID returns structured NotFound
    let unknown_err = service.open_project("nonexistent-project-id").await;
    assert!(matches!(unknown_err, Err(AppError::NotFound(_))));

    // Saving draft when no project is active returns NotFound
    service.close_project().await.expect("close");
    let no_active_save = service
        .save_project_draft(SaveProjectDraftInput {
            name: None,
            ranking_title: Some("Orphan".to_string()),
            title_style: None,
            project_settings: None,
            video_height_percent: None,
            background_color: None,
            enable_caption: None,
            custom_playback_order: None,
            playback_mode: None,
        })
        .await;
    assert!(matches!(no_active_save, Err(AppError::NotFound(_))));

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn ranking_service_seeds_default_slots_idempotently_adds_reorders_and_deletes_safely() {
    let ws = IsolatedDbWorkspace::new("ranking_slots_lifecycle");
    let service = make_isolated_project_service(&ws).await;

    let created = service
        .create_project(CreateProjectInput {
            name: "Rank Lifecycle".to_string(),
            folder_slug: Some("rank-lifecycle".to_string()),
            width: None,
            height: None,
            fps_num: None,
            fps_den: None,
            background_color: None,
        })
        .await
        .expect("create project");

    // 1. Two default slots seeded automatically (Rank 1 & Rank 2)
    assert_eq!(created.ranking_clips.len(), 2);
    assert_eq!(created.ranking_clips[0].rank_number, 1);
    assert_eq!(created.ranking_clips[1].rank_number, 2);
    let initial_ids: Vec<String> = created.ranking_clips.iter().map(|c| c.id.clone()).collect();

    // 2. Repeated close & reopen MUST NOT duplicate default ranking slots
    service.close_project().await.expect("close 1");
    let reopen_1 = service
        .open_project(&created.config.id)
        .await
        .expect("reopen 1");
    assert_eq!(reopen_1.ranking_clips.len(), 2);
    assert_eq!(
        reopen_1
            .ranking_clips
            .iter()
            .map(|c| c.id.clone())
            .collect::<Vec<_>>(),
        initial_ids
    );
    service.close_project().await.expect("close 2");
    let reopen_2 = service
        .open_project(&created.config.id)
        .await
        .expect("reopen 2");
    assert_eq!(reopen_2.ranking_clips.len(), 2);

    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active project db");

    // 3. Add a 3rd slot
    let after_add = RankingService::add_slot(&active_db)
        .await
        .expect("add 3rd slot");
    assert_eq!(after_add.len(), 3);
    assert_eq!(after_add[2].rank_number, 3);
    assert_eq!(after_add[2].playback_order, 2);
    let id1 = after_add[0].id.clone();
    let id2 = after_add[1].id.clone();
    let id3 = after_add[2].id.clone();

    // 4. Reorder custom playback order only (update_rank_numbers = false)
    let custom_order = RankingService::reorder_slots(
        &active_db,
        ReorderRankingClipsInput {
            ordered_clip_ids: vec![id3.clone(), id1.clone(), id2.clone()],
            update_rank_numbers: false,
        },
    )
    .await
    .expect("reorder playback order");
    assert_eq!(custom_order[0].id, id1);
    assert_eq!(custom_order[0].rank_number, 1);
    assert_eq!(custom_order[0].playback_order, 1);
    assert_eq!(custom_order[2].id, id3);
    assert_eq!(custom_order[2].rank_number, 3);
    assert_eq!(custom_order[2].playback_order, 0);

    // 5. Reorder with update_rank_numbers = true renumbers ranks 1..=3
    let renumbered = RankingService::reorder_slots(
        &active_db,
        ReorderRankingClipsInput {
            ordered_clip_ids: vec![id3.clone(), id2.clone(), id1.clone()],
            update_rank_numbers: true,
        },
    )
    .await
    .expect("reorder and renumber");
    assert_eq!(renumbered[0].id, id3);
    assert_eq!(renumbered[0].rank_number, 1);
    assert_eq!(renumbered[1].id, id2);
    assert_eq!(renumbered[1].rank_number, 2);
    assert_eq!(renumbered[2].id, id1);
    assert_eq!(renumbered[2].rank_number, 3);

    // 6. Reject malformed reorder lists (duplicates, partial list, unknown ID)
    assert!(matches!(
        RankingService::reorder_slots(
            &active_db,
            ReorderRankingClipsInput {
                ordered_clip_ids: vec![id1.clone(), id1.clone(), id2.clone()],
                update_rank_numbers: false,
            },
        )
        .await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        RankingService::reorder_slots(
            &active_db,
            ReorderRankingClipsInput {
                ordered_clip_ids: vec![id1.clone(), id2.clone()],
                update_rank_numbers: false,
            },
        )
        .await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        RankingService::reorder_slots(
            &active_db,
            ReorderRankingClipsInput {
                ordered_clip_ids: vec![id1.clone(), id2.clone(), "unknown-clip".to_string()],
                update_rank_numbers: false,
            },
        )
        .await,
        Err(AppError::NotFound(_))
    ));

    // 7. Attach media asset to slot being deleted -> delete compacts ranks & preserves media_assets
    let asset = sample_media_asset("asset-keep", "/tmp/keep-me.mp4");
    active_db
        .upsert_media_asset(asset.clone())
        .await
        .expect("insert asset");
    RankingService::assign_media_to_slot(&active_db, &id2, Some(&asset.id))
        .await
        .expect("assign asset to middle slot");

    let after_del_1 = RankingService::delete_slot(&active_db, &id2)
        .await
        .expect("delete middle slot");
    assert_eq!(after_del_1.len(), 2);
    assert_eq!(after_del_1[0].rank_number, 1);
    assert_eq!(after_del_1[1].rank_number, 2);
    assert!(
        active_db
            .get_media_asset(asset.id.clone())
            .await
            .expect("query asset")
            .is_some(),
        "Deleting a ranking slot must NOT delete the underlying media_assets record"
    );

    let after_del_2 = RankingService::delete_slot(&active_db, &id1)
        .await
        .expect("delete second-to-last slot");
    assert_eq!(after_del_2.len(), 1);
    assert_eq!(after_del_2[0].id, id3);
    assert_eq!(after_del_2[0].rank_number, 1);

    // 8. Refuses to delete the final remaining slot
    assert!(matches!(
        RankingService::delete_slot(&active_db, &id3).await,
        Err(AppError::Validation(_))
    ));

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn ranking_service_assigns_shared_asset_to_multiple_slots_with_independent_configs_and_survives_reopen()
 {
    let ws = IsolatedDbWorkspace::new("ranking_shared_asset_independent");
    let service = make_isolated_project_service(&ws).await;

    let created = service
        .create_project(CreateProjectInput {
            name: "Shared Media Independence".to_string(),
            folder_slug: Some("shared-media".to_string()),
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
    let active_db = service
        .db_manager()
        .active_project()
        .await
        .expect("active db");

    // Seed one 7-second video asset and one still image asset
    let video_asset = sample_media_asset("shared-vid-1", "/tmp/shared-video.mp4");
    active_db
        .upsert_media_asset(video_asset.clone())
        .await
        .expect("insert video asset");

    let mut image_asset = sample_media_asset("img-2", "/tmp/slide.png");
    image_asset.kind = "image".to_string();
    image_asset.display_name = "slide.png".to_string();
    image_asset.duration_us = None;
    image_asset.has_audio = false;
    active_db
        .upsert_media_asset(image_asset.clone())
        .await
        .expect("insert image asset");

    // 1. Assign the SAME video_asset to BOTH Rank 1 and Rank 2
    let assigned_1 =
        RankingService::assign_media_to_slot(&active_db, &slot_1_id, Some(&video_asset.id))
            .await
            .expect("assign video to rank 1");
    let assigned_2 =
        RankingService::assign_media_to_slot(&active_db, &slot_2_id, Some(&video_asset.id))
            .await
            .expect("assign same video to rank 2");
    assert_eq!(assigned_1.end_us, 7_000_000);
    assert_eq!(assigned_2.end_us, 7_000_000);

    // 2. Edit Rank 1 and Rank 2 with completely independent trims, volume, titles, and properties
    let props_1 = RankingClipProperties {
        schema_version: 1,
        position: ClipPositionOffsets {
            top: 15,
            right: 0,
            left: -5,
            bottom: 0,
        },
        number_appearance: RankNumberAppearance {
            label_override: Some("TOP 1".to_string()),
            color: "#EF4444".to_string(),
            size_percent: 125,
            ..Default::default()
        },
        title_style: ClipTitleStyle {
            color: "#FFFFFF".to_string(),
            font_size: 36,
            ..Default::default()
        },
        background_override: None,
        animation_transition: ClipAnimationTransition {
            enter_animation: "pop".to_string(),
            transition_kind: "crossfade".to_string(),
            ..Default::default()
        },
        video_transform: None,
        voiceover_volume: 0.75,
        sfx_gain: 0.5,
        is_muted: true,
    };
    let props_2 = RankingClipProperties {
        schema_version: 1,
        position: ClipPositionOffsets {
            top: -10,
            right: 20,
            left: 0,
            bottom: 5,
        },
        number_appearance: RankNumberAppearance {
            label_override: None,
            color: "#3B82F6".to_string(),
            size_percent: 90,
            ..Default::default()
        },
        title_style: ClipTitleStyle {
            color: "#E5E7EB".to_string(),
            font_size: 24,
            ..Default::default()
        },
        background_override: None,
        animation_transition: ClipAnimationTransition {
            enter_animation: "fade".to_string(),
            transition_kind: "slide_left".to_string(),
            ..Default::default()
        },
        video_transform: None,
        voiceover_volume: 1.25,
        sfx_gain: 1.0,
        is_muted: false,
    };

    RankingService::update_slot(
        &active_db,
        UpdateRankingClipInput {
            clip_id: slot_1_id.clone(),
            start_us: Some(250_000),
            end_us: Some(2_750_000),
            volume: Some(0.35),
            title_text: Some("Opening Clip".to_string()),
            properties: Some(props_1.clone()),
        },
    )
    .await
    .expect("update rank 1 independently");

    RankingService::update_slot(
        &active_db,
        UpdateRankingClipInput {
            clip_id: slot_2_id.clone(),
            start_us: Some(3_000_000),
            end_us: Some(6_500_000),
            volume: Some(0.85),
            title_text: Some("Climax Moment".to_string()),
            properties: Some(props_2.clone()),
        },
    )
    .await
    .expect("update rank 2 independently");

    // 2b. Reject clip volume strictly > 1.0 (e.g. 1.5 / 2.0)
    assert!(matches!(
        RankingService::update_slot(
            &active_db,
            UpdateRankingClipInput {
                clip_id: slot_2_id.clone(),
                start_us: None,
                end_us: None,
                volume: Some(1.5),
                title_text: None,
                properties: None,
            },
        )
        .await,
        Err(AppError::Validation(_))
    ));

    // 3. Reject trim end_us exceeding source duration (7_000_000 us) or end_us < start_us
    assert!(matches!(
        RankingService::update_slot(
            &active_db,
            UpdateRankingClipInput {
                clip_id: slot_1_id.clone(),
                start_us: None,
                end_us: Some(8_000_000),
                volume: None,
                title_text: None,
                properties: None,
            },
        )
        .await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        RankingService::update_slot(
            &active_db,
            UpdateRankingClipInput {
                clip_id: slot_1_id.clone(),
                start_us: Some(2_000_000),
                end_us: Some(1_000_000),
                volume: None,
                title_text: None,
                properties: None,
            },
        )
        .await,
        Err(AppError::Validation(_))
    ));

    // 4. Close and reopen project -> both slots restore completely independent settings
    service.close_project().await.expect("close");
    let reopened = service
        .open_project(&created.config.id)
        .await
        .expect("reopen");
    assert_eq!(reopened.ranking_clips.len(), 2);

    let r1 = &reopened.ranking_clips[0];
    let r2 = &reopened.ranking_clips[1];
    assert_eq!(r1.media_asset_id.as_deref(), Some("shared-vid-1"));
    assert_eq!(r1.start_us, 250_000);
    assert_eq!(r1.end_us, 2_750_000);
    assert!((r1.volume - 0.35).abs() < f64::EPSILON);
    assert_eq!(r1.title_text, "Opening Clip");
    assert_eq!(
        RankingClipProperties::from_json_validated(&r1.properties_json).expect("r1 props"),
        props_1
    );

    assert_eq!(r2.media_asset_id.as_deref(), Some("shared-vid-1"));
    assert_eq!(r2.start_us, 3_000_000);
    assert_eq!(r2.end_us, 6_500_000);
    assert!((r2.volume - 0.85).abs() < f64::EPSILON);
    assert_eq!(r2.title_text, "Climax Moment");
    assert_eq!(
        RankingClipProperties::from_json_validated(&r2.properties_json).expect("r2 props"),
        props_2
    );

    // 4b. Legacy DB row with volume > 1.0 (e.g. 1.75) clamps safely to 1.0 on read without breaking reopen
    let reopened_db_for_legacy = service
        .db_manager()
        .active_project()
        .await
        .expect("reopened db for legacy check");
    let slot_2_clone = slot_2_id.clone();
    reopened_db_for_legacy
        .with_write_tx(move |tx| {
            tx.execute(
                "UPDATE ranking_clips SET volume = 1.75 WHERE id = ?1;",
                rusqlite::params![slot_2_clone],
            )?;
            Ok(())
        })
        .await
        .expect("seed legacy >1.0 clip volume directly in sqlite");
    let clamped_r2 = reopened_db_for_legacy
        .get_ranking_clip(slot_2_id.clone())
        .await
        .expect("read legacy row")
        .expect("slot 2 exists");
    assert!((clamped_r2.volume - 1.0).abs() < f64::EPSILON);

    // 5. Replace Rank 1 with image asset (defaults to 3_000_000 us), then clear Rank 1 (None)
    //    -> media_assets stays intact AND Rank 2 remains untouched!
    let reopened_db = service
        .db_manager()
        .active_project()
        .await
        .expect("reopened db");
    let replaced =
        RankingService::assign_media_to_slot(&reopened_db, &slot_1_id, Some(&image_asset.id))
            .await
            .expect("replace rank 1 with image");
    assert_eq!(replaced.media_asset_id.as_deref(), Some("img-2"));
    assert_eq!(replaced.end_us, 3_000_000);

    let cleared = RankingService::assign_media_to_slot(&reopened_db, &slot_1_id, None)
        .await
        .expect("clear rank 1");
    assert_eq!(cleared.media_asset_id, None);
    assert_eq!(cleared.start_us, 0);
    assert_eq!(cleared.end_us, 0);

    assert!(
        reopened_db
            .get_media_asset(video_asset.id.clone())
            .await
            .expect("check video asset")
            .is_some()
    );
    let r2_still = reopened_db
        .get_ranking_clip(slot_2_id)
        .await
        .expect("query r2")
        .expect("r2 exists");
    assert_eq!(r2_still.media_asset_id.as_deref(), Some("shared-vid-1"));
    assert_eq!(r2_still.start_us, 3_000_000);
    assert_eq!(r2_still.title_text, "Climax Moment");

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn ranking_service_enforces_strict_project_isolation() {
    let ws = IsolatedDbWorkspace::new("ranking_project_isolation");
    let service = make_isolated_project_service(&ws).await;

    let proj_a = service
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
        .expect("create project A");
    let proj_a_slot_id = proj_a.ranking_clips[0].id.clone();

    let db_a = service
        .db_manager()
        .active_project()
        .await
        .expect("active db A");
    let asset_a = sample_media_asset("asset-only-in-a", "/tmp/alpha.mp4");
    db_a.upsert_media_asset(asset_a.clone())
        .await
        .expect("seed asset in A");

    // Create Project B (becomes active)
    let proj_b = service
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
        .expect("create project B");
    let proj_b_slot_id = proj_b.ranking_clips[0].id.clone();
    let db_b = service
        .db_manager()
        .active_project()
        .await
        .expect("active db B");

    // Attempting to assign Project A's media_asset_id to Project B's slot MUST fail with NotFound
    let cross_asset_err =
        RankingService::assign_media_to_slot(&db_b, &proj_b_slot_id, Some(&asset_a.id)).await;
    assert!(matches!(cross_asset_err, Err(AppError::NotFound(_))));

    // Attempting to update or delete Project A's slot ID while Project B is active MUST fail with NotFound
    let cross_slot_update = RankingService::update_slot(
        &db_b,
        UpdateRankingClipInput {
            clip_id: proj_a_slot_id.clone(),
            start_us: None,
            end_us: None,
            volume: Some(0.5),
            title_text: None,
            properties: None,
        },
    )
    .await;
    assert!(matches!(cross_slot_update, Err(AppError::NotFound(_))));

    let cross_slot_delete = RankingService::delete_slot(&db_b, &proj_a_slot_id).await;
    assert!(matches!(cross_slot_delete, Err(AppError::NotFound(_))));

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn phase_2d1_header_style_and_extended_clip_properties_persist_and_preserve_legacy_data() {
    use senz_studio_lib::domain::ranking::{
        RankingHeaderStyle, RichTextDocument, RichTextLine, RichTextRun, RichTextRunStyle,
    };

    let ws = IsolatedDbWorkspace::new("phase_2d1_composition_persistence");
    let service = make_isolated_project_service(&ws).await;

    let created = service
        .create_project(CreateProjectInput {
            name: "Composition Persist Test".to_string(),
            folder_slug: Some("composition-persist".to_string()),
            width: Some(1080),
            height: Some(1920),
            fps_num: Some(30),
            fps_den: Some(1),
            background_color: Some("#111827".to_string()),
        })
        .await
        .expect("create project");

    // 1. Persist custom RankingHeaderStyle with multi-line per-word rich_text via save_project_draft
    let rich_header_doc = RichTextDocument {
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
                            ..Default::default()
                        }),
                    },
                ],
            },
            RichTextLine {
                runs: vec![RichTextRun {
                    text: "baby moments".to_string(),
                    style: Some(RichTextRunStyle {
                        color: Some("#FACC15".to_string()),
                        ..Default::default()
                    }),
                }],
            },
        ],
    };

    let custom_header = RankingHeaderStyle {
        enabled: true,
        font_family: "Impact".to_string(),
        background_color: "#0F172A".to_string(),
        background_opacity: 80,
        blur_px: 14,
        x_percent: 46,
        y_percent: 4,
        width_percent: 72,
        height_percent: 14,
        corner_radius_px: 10,
        alignment: "right".to_string(),
        font_size: 34,
        bold: true,
        italic: true,
        text_color: "#F8FAFC".to_string(),
        stroke_color: "#020617".to_string(),
        stroke_width: 3,
        rich_text: Some(rich_header_doc),
        ..RankingHeaderStyle::default()
    };

    service
        .save_project_draft(SaveProjectDraftInput {
            ranking_title: Some("Top 5 Mountain Peaks".to_string()),
            title_style: Some(custom_header.clone()),
            video_height_percent: Some(80),
            ..Default::default()
        })
        .await
        .expect("save custom header style");

    // 2. Subsequent partial save omitting title_style MUST preserve existing title_style_json
    service
        .save_project_draft(SaveProjectDraftInput {
            video_height_percent: Some(100),
            ..Default::default()
        })
        .await
        .expect("partial save preserving header style");

    // 3. Persist extended RankNumberAppearance & ClipTitleStyle on Slot 1
    let db = service
        .db_manager()
        .active_project()
        .await
        .expect("active project db");
    let slot_1_id = created.ranking_clips[0].id.clone();

    let mut custom_props = RankingClipProperties::default();
    custom_props.number_appearance.x_percent = 12;
    custom_props.number_appearance.y_percent = Some(38);
    custom_props.number_appearance.bold = false;
    custom_props.number_appearance.stroke_color = "#1E293B".to_string();
    custom_props.number_appearance.stroke_width = 4;
    custom_props.title_style.bold = false;
    custom_props.title_style.stroke_color = "#334155".to_string();
    custom_props.title_style.stroke_width = 5;
    custom_props.title_style.x_percent = 45;
    custom_props.title_style.y_percent = 84;

    RankingService::update_slot(
        &db,
        UpdateRankingClipInput {
            clip_id: slot_1_id.clone(),
            start_us: None,
            end_us: None,
            volume: None,
            title_text: Some("Everest Base".to_string()),
            properties: Some(custom_props.clone()),
        },
    )
    .await
    .expect("update slot 1 extended properties");

    // 4. Close and reopen -> verify complete round-trip fidelity
    service.close_project().await.expect("close");
    let reopened = service
        .open_project(&created.config.id)
        .await
        .expect("reopen");

    assert_eq!(reopened.ranking_config.video_height_percent, 100);
    let reopened_header =
        RankingHeaderStyle::from_json_validated(&reopened.ranking_config.title_style_json)
            .expect("parse reopened header style");
    assert_eq!(reopened_header, custom_header);

    let reopened_slot_1 = reopened
        .ranking_clips
        .iter()
        .find(|c| c.id == slot_1_id)
        .expect("slot 1 present");
    let reopened_props =
        RankingClipProperties::from_json_validated(&reopened_slot_1.properties_json)
            .expect("parse reopened slot 1 props");
    assert_eq!(reopened_props, custom_props);

    service.db_manager().shutdown().await.expect("shutdown");
}

#[tokio::test]
async fn phase_2d5a_project_settings_clip_overrides_and_multiline_labels_persist_across_reopen() {
    use senz_studio_lib::domain::ranking::{
        CanvasBackgroundSettings, ClipBackgroundOverride, ProjectSettings, RankNumberPanelOverride,
        RankingClipProperties, RankingNumberGlobalSettings, RankingNumberPanelLayout,
        RichTextDocument, RichTextLine, RichTextRun, RichTextRunStyle,
    };

    let ws = IsolatedDbWorkspace::new("phase_2d5a_settings_roundtrip");
    let service = make_isolated_project_service(&ws).await;

    // 1. Create a new project with a custom canonical background color -> defaults to Solid mode
    let created = service
        .create_project(CreateProjectInput {
            name: "Phase 2D-5A Settings Test".to_string(),
            folder_slug: Some("phase-2d5a-settings".to_string()),
            width: Some(1080),
            height: Some(1920),
            fps_num: Some(30),
            fps_den: Some(1),
            background_color: Some("#18202C".to_string()),
        })
        .await
        .expect("create project");

    let initial_settings = ProjectSettings::from_json_validated(&created.config.settings_json)
        .expect("parse initial project settings");
    assert_eq!(initial_settings.canvas_background.mode, "solid");
    assert_eq!(created.config.background_color, "#18202C");

    // 2. Save custom ProjectSettings (Blurred background + global ranking numbers) while preserving canonical color
    let updated_settings = ProjectSettings {
        schema_version: 1,
        canvas_background: CanvasBackgroundSettings {
            mode: "blurred".to_string(),
            blur_intensity: 70,
            fill_mode: "cover".to_string(),
        },
        ranking_numbers: RankingNumberGlobalSettings {
            enabled: true,
            font_family: "Impact".to_string(),
            size_percent: 125,
            color: "#38BDF8".to_string(),
            bold: true,
            stroke_enabled: true,
            stroke_color: "#0F172A".to_string(),
            stroke_width: 4,
            panel: RankingNumberPanelLayout {
                x_percent: 8,
                y_percent: 24,
                width_percent: 34,
                height_percent: 52,
                horizontal_align: "left".to_string(),
                vertical_align: "top".to_string(),
                row_spacing_px: 14,
                proportional_scale: false,
            },
            active_highlight_mode: "pill".to_string(),
            active_highlight_color: "#FACC15".to_string(),
        },
    };

    service
        .save_project_draft(SaveProjectDraftInput {
            project_settings: Some(updated_settings.clone()),
            ..Default::default()
        })
        .await
        .expect("save project settings");

    // 3. Persist per-clip background override, separate panel override, and multi-line rich-text clip label
    let db = service
        .db_manager()
        .active_project()
        .await
        .expect("active db");
    let slot_1_id = created.ranking_clips[0].id.clone();

    let mut slot_props = RankingClipProperties {
        background_override: Some(ClipBackgroundOverride {
            inherit_global: false,
            mode: Some("solid".to_string()),
            solid_color: Some("#0A0F14".to_string()),
            ..Default::default()
        }),
        ..Default::default()
    };
    slot_props.number_appearance.inherit_global = Some(false);
    slot_props.number_appearance.color = "#EF4444".to_string();
    slot_props.number_appearance.panel_override = Some(RankNumberPanelOverride {
        x_percent: Some(12),
        y_percent: Some(26),
        width_percent: Some(38),
        height_percent: Some(50),
    });
    slot_props.title_style.rich_text = Some(RichTextDocument {
        schema_version: 1,
        lines: vec![
            RichTextLine {
                runs: vec![RichTextRun {
                    text: "Line one".to_string(),
                    style: Some(RichTextRunStyle {
                        color: Some("#FFFFFF".to_string()),
                        ..Default::default()
                    }),
                }],
            },
            RichTextLine {
                runs: vec![RichTextRun {
                    text: "Line two".to_string(),
                    style: Some(RichTextRunStyle {
                        color: Some("#FACC15".to_string()),
                        ..Default::default()
                    }),
                }],
            },
        ],
    });

    RankingService::update_slot(
        &db,
        UpdateRankingClipInput {
            clip_id: slot_1_id.clone(),
            start_us: None,
            end_us: None,
            volume: None,
            title_text: Some("Line one\nLine two".to_string()),
            properties: Some(slot_props.clone()),
        },
    )
    .await
    .expect("update slot with multiline label & overrides");

    // 4. Close and reopen -> verify exact persistence of settings, canonical color, overrides & multiline label
    service.close_project().await.expect("close");
    let reopened = service
        .open_project(&created.config.id)
        .await
        .expect("reopen");

    assert_eq!(reopened.config.background_color, "#18202C");
    let reopened_settings = ProjectSettings::from_json_validated(&reopened.config.settings_json)
        .expect("parse reopened project settings");
    assert_eq!(reopened_settings, updated_settings);

    let reopened_slot_1 = reopened
        .ranking_clips
        .iter()
        .find(|c| c.id == slot_1_id)
        .expect("slot 1 present");
    assert_eq!(reopened_slot_1.title_text, "Line one\nLine two");
    let reopened_props =
        RankingClipProperties::from_json_validated(&reopened_slot_1.properties_json)
            .expect("parse reopened props");
    assert_eq!(reopened_props, slot_props);

    service.db_manager().shutdown().await.expect("shutdown");
}
