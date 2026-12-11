pub mod connection;
pub mod global_db;
pub mod global_repo;
pub mod migrations;
pub mod project_db;
pub mod project_repo;

use std::path::PathBuf;

use chrono::Utc;
use tokio::sync::RwLock;

use crate::domain::project::{ProjectConfig, ProjectRegistryEntry};
use crate::error::AppResult;

pub use global_db::GlobalDb;
pub use project_db::ProjectDb;

/// Coordinates the hybrid two-tier SQLite lifecycle:
/// - Always-available `GlobalDb` (`app.db`)
/// - At most one active `ProjectDb` (`<ProjectDir>/project.db`) closed & checkpointed on switch/exit.
pub struct DatabaseManager {
    global: GlobalDb,
    active_project: RwLock<Option<ProjectDb>>,
}

impl DatabaseManager {
    pub fn new(global: GlobalDb) -> Self {
        Self {
            global,
            active_project: RwLock::new(None),
        }
    }

    pub fn global(&self) -> &GlobalDb {
        &self.global
    }

    /// Creates a structured project directory with `project.db`, registers it in `app.db`,
    /// closes any previously open project cleanly, and activates the new project.
    ///
    /// Initializes the new project BEFORE closing the currently active project so a failed
    /// creation never drops the user's open project or leaves an orphan folder behind.
    pub async fn create_project(
        &self,
        project_dir: impl Into<PathBuf>,
        config: ProjectConfig,
    ) -> AppResult<ProjectDb> {
        let project_dir = project_dir.into();
        let project_db = ProjectDb::create_in_dir(&project_dir, config.clone()).await?;
        let now = Utc::now().to_rfc3339();
        let entry = ProjectRegistryEntry {
            id: config.id,
            name: config.name,
            project_dir: project_dir.to_string_lossy().into_owned(),
            width: config.width,
            height: config.height,
            fps: config.fps,
            duration_us: 0,
            preview_thumb_path: None,
            last_opened_at: now,
            created_at: config.created_at,
            updated_at: config.updated_at,
        };
        if let Err(err) = self.global.upsert_project(entry).await {
            let _ = project_db.close().await;
            let _ = std::fs::remove_dir_all(&project_dir);
            return Err(err);
        }

        let previous = {
            let mut guard = self.active_project.write().await;
            guard.replace(project_db.clone())
        };
        if let Some(prev_db) = previous {
            let _ = prev_db.close().await;
        }
        Ok(project_db)
    }

    /// Opens an existing `<ProjectDir>/project.db`, closes any previously open project,
    /// updates `last_opened_at` in `app.db`, and returns the active `ProjectDb`.
    pub async fn open_project(&self, project_dir: impl Into<PathBuf>) -> AppResult<ProjectDb> {
        let project_dir = project_dir.into();
        let previous_same_dir = {
            let guard = self.active_project.read().await;
            guard
                .as_ref()
                .is_some_and(|active| active.project_dir() == project_dir.as_path())
        };
        if previous_same_dir {
            self.close_active_project().await?;
        }

        let project_db = ProjectDb::open_in_dir(&project_dir).await?;
        if let Some(cfg) = project_db.get_project_config().await? {
            let now = Utc::now().to_rfc3339();
            let dir_str = project_dir.to_string_lossy().into_owned();
            if let Some(mut existing) = self.global.get_project(cfg.id.clone()).await? {
                existing.name = cfg.name;
                existing.project_dir = dir_str;
                existing.width = cfg.width;
                existing.height = cfg.height;
                existing.fps = cfg.fps;
                existing.last_opened_at = now.clone();
                existing.updated_at = now;
                self.global.upsert_project(existing).await?;
            } else {
                let entry = ProjectRegistryEntry {
                    id: cfg.id,
                    name: cfg.name,
                    project_dir: dir_str,
                    width: cfg.width,
                    height: cfg.height,
                    fps: cfg.fps,
                    duration_us: 0,
                    preview_thumb_path: None,
                    last_opened_at: now,
                    created_at: cfg.created_at,
                    updated_at: cfg.updated_at,
                };
                self.global.upsert_project(entry).await?;
            }
        }

        let previous = {
            let mut guard = self.active_project.write().await;
            guard.replace(project_db.clone())
        };
        if let Some(prev_db) = previous {
            let _ = prev_db.close().await;
        }
        Ok(project_db)
    }

    /// Cleans up a newly created project if post-creation draft persistence fails,
    /// ensuring no orphaned directory or registry row remains.
    pub async fn rollback_created_project(&self, project_id: &str, project_dir: &std::path::Path) {
        let to_close = {
            let mut guard = self.active_project.write().await;
            if guard
                .as_ref()
                .is_some_and(|active| active.project_dir() == project_dir)
            {
                guard.take()
            } else {
                None
            }
        };
        if let Some(db) = to_close {
            let _ = db.close().await;
        }
        let _ = self.global.delete_project(project_id.to_string()).await;
        let _ = std::fs::remove_dir_all(project_dir);
    }

    pub async fn active_project(&self) -> Option<ProjectDb> {
        self.active_project.read().await.clone()
    }

    /// Checkpoints WAL and closes the currently open project database, if any.
    pub async fn close_active_project(&self) -> AppResult<()> {
        let current = {
            let mut guard = self.active_project.write().await;
            guard.take()
        };
        if let Some(project_db) = current {
            project_db.close().await?;
        }
        Ok(())
    }

    /// Cleanly closes the active project database and the global database on app shutdown.
    pub async fn shutdown(&self) -> AppResult<()> {
        self.close_active_project().await?;
        self.global.close().await?;
        Ok(())
    }
}
