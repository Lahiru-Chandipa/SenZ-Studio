use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, Transaction};

use super::connection::{
    checkpoint_wal_truncate, create_online_backup, open_configured_connection, restore_from_backup,
    run_immediate_tx,
};
use super::global_repo;
use super::migrations::{GLOBAL_MIGRATIONS, apply_migrations, current_schema_version};
use crate::domain::project::{AppSetting, ProjectRegistryEntry};
use crate::domain::time::Microseconds;
use crate::error::{AppError, AppResult};

const APP_IDENTIFIER: &str = "com.senzstudio.app";
const GLOBAL_DB_FILENAME: &str = "app.db";

/// Non-blocking handle to the global application SQLite database (`app.db`).
///
/// All synchronous `rusqlite` calls execute inside `tokio::task::spawn_blocking` so
/// neither the Tauri UI thread nor Tokio's async reactor threads are blocked.
#[derive(Clone)]
pub struct GlobalDb {
    path: PathBuf,
    conn: Arc<Mutex<Option<Connection>>>,
}

impl GlobalDb {
    /// Returns the approved macOS Application Support path:
    /// `~/Library/Application Support/com.senzstudio.app/app.db`.
    pub fn default_macos_db_path() -> AppResult<PathBuf> {
        let home = std::env::var_os("HOME").ok_or_else(|| {
            AppError::InvalidPath("HOME environment variable is not set".to_string())
        })?;
        Ok(PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join(APP_IDENTIFIER)
            .join(GLOBAL_DB_FILENAME))
    }

    /// Opens the global database at the approved default macOS location.
    pub async fn open_default() -> AppResult<Self> {
        let path = Self::default_macos_db_path()?;
        Self::open_at(path).await
    }

    /// Opens (or initializes) a global database at an explicit path (used by production
    /// and isolated test suites).
    pub async fn open_at(path: impl Into<PathBuf>) -> AppResult<Self> {
        let path = path.into();
        let open_path = path.clone();

        let conn = tokio::task::spawn_blocking(move || -> AppResult<Connection> {
            let mut conn = open_configured_connection(&open_path)?;
            let backup_dir = open_path.parent().map(|p| p.join("backups"));
            apply_migrations(&mut conn, GLOBAL_MIGRATIONS, backup_dir.as_deref())?;
            Ok(conn)
        })
        .await??;

        Ok(Self {
            path,
            conn: Arc::new(Mutex::new(Some(conn))),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Runs a read or single-statement closure against the underlying SQLite connection
    /// on Tokio's blocking thread pool.
    pub async fn with_conn<T, F>(&self, operation: F) -> AppResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&Connection) -> AppResult<T> + Send + 'static,
    {
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("GlobalDb mutex poisoned".to_string()))?;
            let conn = guard.as_ref().ok_or(AppError::DbClosed)?;
            operation(conn)
        })
        .await?
    }

    /// Runs a multi-statement write closure inside an atomic `BEGIN IMMEDIATE` transaction
    /// on Tokio's blocking thread pool.
    pub async fn with_write_tx<T, F>(&self, operation: F) -> AppResult<T>
    where
        T: Send + 'static,
        F: FnOnce(&Transaction<'_>) -> AppResult<T> + Send + 'static,
    {
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let mut guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("GlobalDb mutex poisoned".to_string()))?;
            let conn = guard.as_mut().ok_or(AppError::DbClosed)?;
            run_immediate_tx(conn, operation)
        })
        .await?
    }

    pub async fn schema_version(&self) -> AppResult<i64> {
        self.with_conn(current_schema_version).await
    }

    pub async fn upsert_project(&self, entry: ProjectRegistryEntry) -> AppResult<()> {
        self.with_write_tx(move |tx| global_repo::upsert_project_registry(tx, &entry))
            .await
    }

    pub async fn list_recent_projects(
        &self,
        limit: Option<usize>,
    ) -> AppResult<Vec<ProjectRegistryEntry>> {
        self.with_conn(move |conn| global_repo::list_recent_projects(conn, limit))
            .await
    }

    pub async fn get_project(&self, id: String) -> AppResult<Option<ProjectRegistryEntry>> {
        self.with_conn(move |conn| global_repo::get_project_by_id(conn, &id))
            .await
    }

    pub async fn get_project_by_dir(
        &self,
        project_dir: String,
    ) -> AppResult<Option<ProjectRegistryEntry>> {
        self.with_conn(move |conn| global_repo::get_project_by_dir(conn, &project_dir))
            .await
    }

    pub async fn touch_project_last_opened(&self, id: String, opened_at: String) -> AppResult<()> {
        self.with_write_tx(move |tx| global_repo::touch_project_last_opened(tx, &id, &opened_at))
            .await
    }

    pub async fn update_project_summary(
        &self,
        id: String,
        name: String,
        duration_us: Microseconds,
        preview_thumb_path: Option<String>,
    ) -> AppResult<()> {
        self.with_write_tx(move |tx| {
            global_repo::update_project_summary(
                tx,
                &id,
                &name,
                duration_us,
                preview_thumb_path.as_deref(),
            )
        })
        .await
    }

    pub async fn delete_project(&self, id: String) -> AppResult<bool> {
        self.with_write_tx(move |tx| global_repo::delete_project_registry(tx, &id))
            .await
    }

    pub async fn set_setting(&self, key: String, value_json: String) -> AppResult<()> {
        self.with_write_tx(move |tx| global_repo::set_app_setting(tx, &key, &value_json))
            .await
    }

    pub async fn get_setting(&self, key: String) -> AppResult<Option<AppSetting>> {
        self.with_conn(move |conn| global_repo::get_app_setting(conn, &key))
            .await
    }

    pub async fn list_settings(&self) -> AppResult<Vec<AppSetting>> {
        self.with_conn(global_repo::list_app_settings).await
    }

    pub async fn delete_setting(&self, key: String) -> AppResult<bool> {
        self.with_write_tx(move |tx| global_repo::delete_app_setting(tx, &key))
            .await
    }

    /// Creates an integrity-checked online SQLite backup at `dest_path`.
    pub async fn backup_to(&self, dest_path: impl Into<PathBuf>) -> AppResult<PathBuf> {
        let dest = dest_path.into();
        self.with_conn(move |conn| create_online_backup(conn, &dest))
            .await
    }

    /// Restores `app.db` from a verified SQLite backup file.
    pub async fn restore_from(&self, backup_path: impl Into<PathBuf>) -> AppResult<()> {
        let src = backup_path.into();
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let mut guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("GlobalDb mutex poisoned".to_string()))?;
            let conn = guard.as_mut().ok_or(AppError::DbClosed)?;
            restore_from_backup(&src, conn)
        })
        .await?
    }

    /// Runs `PRAGMA wal_checkpoint(TRUNCATE)` and cleanly closes the SQLite connection.
    pub async fn close(&self) -> AppResult<()> {
        let conn_arc = Arc::clone(&self.conn);
        tokio::task::spawn_blocking(move || {
            let mut guard = conn_arc
                .lock()
                .map_err(|_| AppError::Concurrency("GlobalDb mutex poisoned".to_string()))?;
            if let Some(conn) = guard.take() {
                checkpoint_wal_truncate(&conn)?;
            }
            Ok(())
        })
        .await?
    }
}
