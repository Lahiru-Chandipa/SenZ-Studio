use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;
use rusqlite::{Connection, Transaction};
use uuid::Uuid;

use super::connection::{
    checkpoint_wal_truncate, create_online_backup, open_configured_connection, restore_from_backup,
    run_immediate_tx,
};
use super::migrations::{PROJECT_MIGRATIONS, apply_migrations, current_schema_version};
use super::project_repo;
use crate::domain::project::{
    ImportJob, MediaAsset, ProjectConfig, ProjectManifest, RankingClip, RankingConfig,
    TimelineItem, Track,
};
use crate::domain::ranking::default_ranking_header_style_json;
use crate::error::{AppError, AppResult};

const PROJECT_DB_FILENAME: &str = "project.db";
const PROJECT_MANIFEST_FILENAME: &str = "project.json";

/// Non-blocking handle to a single project's SQLite database (`<ProjectDir>/project.db`).
///
/// Manages structured project directories (`project.db`, `project.json`,
/// `assets/imported/`, `backups/`), runs all SQLite I/O off the UI/async reactor thread,
/// and checkpoints WAL cleanly on close.
#[derive(Clone)]
pub struct ProjectDb {
    project_dir: PathBuf,
    db_path: PathBuf,
    conn: Arc<Mutex<Option<Connection>>>,
}

impl ProjectDb {
    /// Provisions a new structured project directory, initializes `project.db` with all
    /// migrations, inserts `project_config` + default `ranking_configs`, and writes
    /// `<ProjectDir>/project.json`.
    pub async fn create_in_dir(
        project_dir: impl Into<PathBuf>,
        config: ProjectConfig,
    ) -> AppResult<Self> {
        let project_dir = project_dir.into();
        if project_dir.as_os_str().is_empty() {
            return Err(AppError::InvalidPath(
                "Project directory path cannot be empty".to_string(),
            ));
        }

        let db_path = project_dir.join(PROJECT_DB_FILENAME);
        let dir_clone = project_dir.clone();
        let db_path_clone = db_path.clone();

        let conn = tokio::task::spawn_blocking(move || -> AppResult<Connection> {
            if db_path_clone.exists() {
                return Err(AppError::Validation(format!(
                    "Project database already exists at {}",
                    db_path_clone.display()
                )));
            }
            let dir_existed_before = dir_clone.exists();
            let init_result = (|| -> AppResult<Connection> {
                fs::create_dir_all(dir_clone.join("assets").join("imported"))?;
                fs::create_dir_all(dir_clone.join("backups"))?;

                let mut conn = open_configured_connection(&db_path_clone)?;
                let version = apply_migrations(
                    &mut conn,
                    PROJECT_MIGRATIONS,
                    Some(&dir_clone.join("backups")),
                )?;

                let default_ranking = RankingConfig {
                    id: Uuid::new_v4().to_string(),
                    project_id: config.id.clone(),
                    title_text: String::new(),
                    title_style_json: default_ranking_header_style_json(),
                    video_height_percent: 80,
                    background_color: config.background_color.clone(),
                    enable_caption: false,
                    custom_playback_order: false,
                    playback_mode: "manual".to_string(),
                    updated_at: config.updated_at.clone(),
                };

                run_immediate_tx(&mut conn, |tx| {
                    project_repo::upsert_project_config(tx, &config)?;
                    project_repo::upsert_ranking_config(tx, &default_ranking)?;
                    Ok(())
                })?;

                write_project_manifest(&dir_clone, &config, version)?;
                Ok(conn)
            })();

            if init_result.is_err() && !dir_existed_before {
                let _ = fs::remove_dir_all(&dir_clone);
            }
            init_result
        })
        .await??;

        Ok(Self {
            project_dir,
            db_path,
            conn: Arc::new(Mutex::new(Some(conn))),
        })
    }

    /// Opens an existing project directory (`<ProjectDir>/project.db`), validating directory
    /// presence, integrity, and forward-only schema migrations.
    pub async fn open_in_dir(project_dir: impl Into<PathBuf>) -> AppResult<Self> {
        let project_dir = project_dir.into();
        let db_path = project_dir.join(PROJECT_DB_FILENAME);
        let dir_clone = project_dir.clone();
        let db_path_clone = db_path.clone();

        let conn = tokio::task::spawn_blocking(move || -> AppResult<Connection> {
            if !dir_clone.is_dir() {
                return Err(AppError::InvalidPath(format!(
                    "Project directory does not exist: {}",
                    dir_clone.display()
                )));
            }
            if !db_path_clone.is_file() {
                return Err(AppError::DbOpenFailed(format!(
                    "Project database not found at {}",
                    db_path_clone.display()
                )));
            }

            let backups_dir = dir_clone.join("backups");
            fs::create_dir_all(&backups_dir)?;

            let mut conn = open_configured_connection(&db_path_clone)?;
            apply_migrations(&mut conn, PROJECT_MIGRATIONS, Some(&backups_dir))?;
            Ok(conn)
        })
        .await??;

        Ok(Self {
            project_dir,
            db_path,
            conn: Arc::new(Mutex::new(Some(conn))),
        })
    }

    pub fn project_dir(&self) -> &Path {
        &self.project_dir
    }

    pub fn db_path(&self) -> &Path {
        &self.db_path
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.project_dir.join("backups")
    }

    pub async fn with_conn<T, F>(&self, operation: F) -> AppResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> AppResult<T> + Send + 'static,
    {
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("ProjectDb mutex poisoned".to_string()))?;
            let conn = guard.as_ref().ok_or(AppError::DbClosed)?;
            operation(conn)
        })
        .await?
    }

    pub async fn with_write_tx<T, F>(&self, operation: F) -> AppResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> AppResult<T> + Send + 'static,
    {
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let mut guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("ProjectDb mutex poisoned".to_string()))?;
            let conn = guard.as_mut().ok_or(AppError::DbClosed)?;
            run_immediate_tx(conn, operation)
        })
        .await?
    }

    pub async fn schema_version(&self) -> AppResult<i64> {
        self.with_conn(current_schema_version).await
    }

    pub async fn get_project_config(&self) -> AppResult<Option<ProjectConfig>> {
        self.with_conn(project_repo::get_project_config).await
    }

    pub async fn upsert_project_config(&self, config: ProjectConfig) -> AppResult<()> {
        let project_dir = self.project_dir.clone();
        self.with_write_tx(move |tx| {
            project_repo::upsert_project_config(tx, &config)?;
            let version = current_schema_version(tx)?;
            write_project_manifest(&project_dir, &config, version)?;
            Ok(())
        })
        .await
    }

    /// Atomically updates both `project_config` and `ranking_configs` in a single
    /// `BEGIN IMMEDIATE` transaction and refreshes `project.json`.
    pub async fn save_project_and_ranking_config(
        &self,
        config: ProjectConfig,
        ranking: RankingConfig,
    ) -> AppResult<()> {
        let project_dir = self.project_dir.clone();
        self.with_write_tx(move |tx| {
            project_repo::upsert_project_config(tx, &config)?;
            project_repo::upsert_ranking_config(tx, &ranking)?;
            let version = current_schema_version(tx)?;
            write_project_manifest(&project_dir, &config, version)?;
            Ok(())
        })
        .await
    }

    /// Atomically persists `project_config`, `ranking_configs`, and the complete set of
    /// `ranking_clips` (used when promoting a project-less draft into a brand-new project).
    pub async fn save_complete_ranking_draft(
        &self,
        config: ProjectConfig,
        ranking: RankingConfig,
        clips: Vec<RankingClip>,
    ) -> AppResult<()> {
        let project_dir = self.project_dir.clone();
        self.with_write_tx(move |tx| {
            project_repo::upsert_project_config(tx, &config)?;
            project_repo::upsert_ranking_config(tx, &ranking)?;
            for clip in &clips {
                project_repo::upsert_ranking_clip(tx, clip)?;
            }
            let version = current_schema_version(tx)?;
            write_project_manifest(&project_dir, &config, version)?;
            Ok(())
        })
        .await
    }

    pub async fn get_ranking_config(&self, project_id: String) -> AppResult<Option<RankingConfig>> {
        self.with_conn(move |conn| project_repo::get_ranking_config(conn, &project_id))
            .await
    }

    pub async fn upsert_ranking_config(&self, config: RankingConfig) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::upsert_ranking_config(tx, &config))
            .await
    }

    pub async fn upsert_ranking_clip(&self, clip: RankingClip) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::upsert_ranking_clip(tx, &clip))
            .await
    }

    pub async fn list_ranking_clips(
        &self,
        ranking_config_id: String,
    ) -> AppResult<Vec<RankingClip>> {
        self.with_conn(move |conn| project_repo::list_ranking_clips(conn, &ranking_config_id))
            .await
    }

    pub async fn list_ranking_clips_by_rank(
        &self,
        ranking_config_id: String,
    ) -> AppResult<Vec<RankingClip>> {
        self.with_conn(move |conn| {
            project_repo::list_ranking_clips_by_rank(conn, &ranking_config_id)
        })
        .await
    }

    pub async fn get_ranking_clip(&self, clip_id: String) -> AppResult<Option<RankingClip>> {
        self.with_conn(move |conn| project_repo::get_ranking_clip(conn, &clip_id))
            .await
    }

    /// Idempotently seeds 2 default empty ranking slots (`Video Rank 1` and `Video Rank 2`)
    /// inside a single `BEGIN IMMEDIATE` transaction ONLY when `ranking_clips` has 0 rows
    /// for `ranking_config_id`. Never duplicates slots on repeated project opens.
    pub async fn ensure_default_ranking_slots(
        &self,
        ranking_config_id: String,
        default_properties_json: String,
    ) -> AppResult<Vec<RankingClip>> {
        self.with_write_tx(move |tx| {
            let count = project_repo::count_ranking_clips(tx, &ranking_config_id)?;
            if count == 0 {
                let now = Utc::now().to_rfc3339();
                for rank_num in 1_i64..=2_i64 {
                    let clip = RankingClip {
                        id: Uuid::new_v4().to_string(),
                        ranking_config_id: ranking_config_id.clone(),
                        rank_number: rank_num,
                        playback_order: rank_num - 1,
                        media_asset_id: None,
                        start_us: 0,
                        end_us: 0,
                        volume: 1.0,
                        title_text: String::new(),
                        properties_json: default_properties_json.clone(),
                        created_at: now.clone(),
                        updated_at: now.clone(),
                    };
                    project_repo::upsert_ranking_clip(tx, &clip)?;
                }
            }
            project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)
        })
        .await
    }

    pub async fn reorder_ranking_clips(&self, ordered_clip_ids: Vec<String>) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::reorder_ranking_clips(tx, &ordered_clip_ids))
            .await
    }

    pub async fn delete_ranking_clip(&self, clip_id: String) -> AppResult<bool> {
        self.with_write_tx(move |tx| project_repo::delete_ranking_clip(tx, &clip_id))
            .await
    }

    pub async fn upsert_media_asset(&self, asset: MediaAsset) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::upsert_media_asset(tx, &asset))
            .await
    }

    pub async fn list_media_assets(&self) -> AppResult<Vec<MediaAsset>> {
        self.with_conn(project_repo::list_media_assets).await
    }

    pub async fn get_media_asset(&self, asset_id: String) -> AppResult<Option<MediaAsset>> {
        self.with_conn(move |conn| project_repo::get_media_asset(conn, &asset_id))
            .await
    }

    pub async fn get_media_asset_by_hash(
        &self,
        content_hash: String,
    ) -> AppResult<Option<MediaAsset>> {
        self.with_conn(move |conn| project_repo::get_media_asset_by_hash(conn, &content_hash))
            .await
    }

    /// Atomically deduplicates (by full-file SHA-256 `content_hash`) or inserts a `media_assets`
    /// row together with its completed `import_jobs` audit record inside a single
    /// `BEGIN IMMEDIATE` transaction.
    ///
    /// Returns `(persisted_asset, deduplicated)`.
    pub async fn commit_imported_media_asset(
        &self,
        asset: MediaAsset,
        mut job: ImportJob,
    ) -> AppResult<(MediaAsset, bool)> {
        self.with_write_tx(move |tx| {
            if let Some(mut existing) =
                project_repo::get_media_asset_by_hash(tx, &asset.content_hash)?
            {
                // If the existing external record was marked missing and the user just re-imported
                // the exact same file from a valid path, heal the reference automatically.
                if existing.is_missing && existing.storage_mode == "external" {
                    project_repo::relink_media_asset_path(
                        tx,
                        &existing.id,
                        &asset.file_path,
                        &asset.display_name,
                    )?;
                    existing.file_path = asset.file_path;
                    existing.display_name = asset.display_name;
                    existing.is_missing = false;
                }
                job.media_asset_id = Some(existing.id.clone());
                project_repo::upsert_import_job(tx, &job)?;
                return Ok((existing, true));
            }

            job.media_asset_id = Some(asset.id.clone());
            project_repo::upsert_media_asset(tx, &asset)?;
            project_repo::upsert_import_job(tx, &job)?;
            Ok((asset, false))
        })
        .await
    }

    /// Updates `is_missing` flags in a single `BEGIN IMMEDIATE` transaction for assets whose
    /// on-disk availability changed.
    pub async fn batch_set_media_missing(&self, updates: Vec<(String, bool)>) -> AppResult<()> {
        if updates.is_empty() {
            return Ok(());
        }
        self.with_write_tx(move |tx| {
            for (asset_id, is_missing) in updates {
                project_repo::set_media_asset_missing(tx, &asset_id, is_missing)?;
            }
            Ok(())
        })
        .await
    }

    pub async fn relink_media_asset(
        &self,
        asset_id: String,
        new_file_path: String,
        new_display_name: String,
    ) -> AppResult<MediaAsset> {
        self.with_write_tx(move |tx| {
            let updated = project_repo::relink_media_asset_path(
                tx,
                &asset_id,
                &new_file_path,
                &new_display_name,
            )?;
            if !updated {
                return Err(AppError::NotFound(format!(
                    "Media asset '{asset_id}' was not found"
                )));
            }
            project_repo::get_media_asset(tx, &asset_id)?.ok_or_else(|| {
                AppError::NotFound(format!("Media asset '{asset_id}' was not found"))
            })
        })
        .await
    }

    pub async fn delete_media_asset(&self, asset_id: String) -> AppResult<bool> {
        self.with_write_tx(move |tx| project_repo::delete_media_asset(tx, &asset_id))
            .await
    }

    pub async fn upsert_import_job(&self, job: ImportJob) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::upsert_import_job(tx, &job))
            .await
    }

    pub async fn list_import_jobs(&self, limit: Option<usize>) -> AppResult<Vec<ImportJob>> {
        self.with_conn(move |conn| project_repo::list_import_jobs(conn, limit))
            .await
    }

    pub async fn insert_track(&self, track: Track) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::insert_track(tx, &track))
            .await
    }

    pub async fn insert_timeline_item(&self, item: TimelineItem) -> AppResult<()> {
        self.with_write_tx(move |tx| project_repo::insert_timeline_item(tx, &item))
            .await
    }

    /// Creates a timestamped, integrity-checked online SQLite backup inside `<ProjectDir>/backups/`.
    pub async fn create_backup(&self) -> AppResult<PathBuf> {
        let timestamp = Utc::now().format("%Y%m%d-%H%M%S");
        let suffix = &Uuid::new_v4().simple().to_string()[..8];
        let dest = self
            .backups_dir()
            .join(format!("project-{timestamp}-{suffix}.db"));
        self.backup_to(dest).await
    }

    /// Creates an integrity-checked online SQLite backup at a caller-specified path.
    pub async fn backup_to(&self, dest_path: impl Into<PathBuf>) -> AppResult<PathBuf> {
        let dest = dest_path.into();
        self.with_conn(move |conn| create_online_backup(conn, &dest))
            .await
    }

    /// Restores `project.db` from a verified backup snapshot.
    pub async fn restore_from_backup(&self, backup_path: impl Into<PathBuf>) -> AppResult<()> {
        let src = backup_path.into();
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let mut guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("ProjectDb mutex poisoned".to_string()))?;
            let conn = guard.as_mut().ok_or(AppError::DbClosed)?;
            restore_from_backup(&src, conn)
        })
        .await?
    }

    /// Runs `PRAGMA wal_checkpoint(TRUNCATE)` and closes the project SQLite connection cleanly.
    pub async fn close(&self) -> AppResult<()> {
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let mut guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("ProjectDb mutex poisoned".to_string()))?;
            if let Some(conn) = guard.take() {
                checkpoint_wal_truncate(&conn)?;
            }
            Ok(())
        })
        .await?
    }
}

fn write_project_manifest(
    project_dir: &Path,
    config: &ProjectConfig,
    schema_version: i64,
) -> AppResult<()> {
    let manifest = ProjectManifest {
        schema_version,
        project_id: config.id.clone(),
        name: config.name.clone(),
        width: config.width,
        height: config.height,
        fps_num: config.fps.num,
        fps_den: config.fps.den,
        updated_at: config.updated_at.clone(),
    };
    let json = serde_json::to_string_pretty(&manifest)?;
    let tmp_path = project_dir.join(format!("{PROJECT_MANIFEST_FILENAME}.tmp"));
    let final_path = project_dir.join(PROJECT_MANIFEST_FILENAME);
    fs::write(&tmp_path, json)?;
    fs::rename(&tmp_path, &final_path)?;
    Ok(())
}
