use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{DatabaseManager, ProjectDb};
use crate::domain::project::{
    MediaAsset, ProjectConfig, ProjectRegistryEntry, RankingClip, RankingConfig,
};
use crate::domain::time::RationalFps;
use crate::error::{AppError, AppResult};
use crate::media::persistence::verify_and_list_project_media;
use crate::services::RankingService;

const DEFAULT_WIDTH: i64 = 1080;
const DEFAULT_HEIGHT: i64 = 1920;
const DEFAULT_FPS_NUM: i64 = 30;
const DEFAULT_FPS_DEN: i64 = 1;
const DEFAULT_BG_COLOR: &str = "#000000";
const MAX_PROJECT_NAME_LEN: usize = 100;
const MAX_SLUG_LEN: usize = 64;
const MIN_DIMENSION: i64 = 160;
const MAX_DIMENSION: i64 = 7680;

/// Request payload for `create_project` IPC command.
#[derive(Debug, Clone, Deserialize)]
pub struct CreateProjectInput {
    pub name: String,
    pub folder_slug: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub fps_num: Option<i64>,
    pub fps_den: Option<i64>,
    pub background_color: Option<String>,
}

/// Request payload for `save_project_draft` IPC command.
#[derive(Debug, Clone, Deserialize)]
pub struct SaveProjectDraftInput {
    pub name: Option<String>,
    pub ranking_title: Option<String>,
    pub video_height_percent: Option<i64>,
    pub background_color: Option<String>,
    pub enable_caption: Option<bool>,
    pub custom_playback_order: Option<bool>,
    pub playback_mode: Option<String>,
}

/// Complete project metadata returned across IPC on create, open, get, and save.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProjectDetails {
    pub summary: ProjectRegistryEntry,
    pub config: ProjectConfig,
    pub ranking_config: RankingConfig,
    pub ranking_clips: Vec<RankingClip>,
    pub media_assets: Vec<MediaAsset>,
    pub schema_version: i64,
}

/// Application-level project lifecycle service sitting cleanly between thin
/// Tauri commands and the hybrid SQLite `DatabaseManager`.
pub struct ProjectService {
    db: DatabaseManager,
    projects_root: PathBuf,
}

impl ProjectService {
    pub fn new(db: DatabaseManager, projects_root: impl Into<PathBuf>) -> Self {
        Self {
            db,
            projects_root: projects_root.into(),
        }
    }

    /// Resolves the managed projects directory sibling to `app.db`:
    /// `~/Library/Application Support/com.senzstudio.app/projects`.
    pub fn default_projects_root(global_db_path: &Path) -> AppResult<PathBuf> {
        let parent = global_db_path.parent().ok_or_else(|| {
            AppError::InvalidPath("Global database path has no parent directory".to_string())
        })?;
        Ok(parent.join("projects"))
    }

    pub fn db_manager(&self) -> &DatabaseManager {
        &self.db
    }

    pub fn projects_root(&self) -> &Path {
        &self.projects_root
    }

    /// Validates inputs, provisions a unique managed `<projects_root>/<slug>/` directory,
    /// initializes `project.db`, registers the project in `app.db`, and activates it.
    pub async fn create_project(&self, input: CreateProjectInput) -> AppResult<ProjectDetails> {
        let name = validate_project_name(&input.name)?;
        let slug = derive_safe_slug(&name, input.folder_slug.as_deref())?;
        let width = validate_dimension("width", input.width.unwrap_or(DEFAULT_WIDTH))?;
        let height = validate_dimension("height", input.height.unwrap_or(DEFAULT_HEIGHT))?;
        let fps = RationalFps::new(
            input.fps_num.unwrap_or(DEFAULT_FPS_NUM),
            input.fps_den.unwrap_or(DEFAULT_FPS_DEN),
        )?;
        let background_color = validate_hex_color(
            input
                .background_color
                .as_deref()
                .unwrap_or(DEFAULT_BG_COLOR),
        )?;

        let project_dir = self.projects_root.join(&slug);
        if project_dir.exists() {
            return Err(AppError::Validation(format!(
                "A project folder named '{slug}' already exists. Choose a different project name or folder slug."
            )));
        }

        // Prevent duplicate project_dir registration in app.db via indexed lookup.
        let project_dir_str = project_dir.to_string_lossy().into_owned();
        if self
            .db
            .global()
            .get_project_by_dir(project_dir_str)
            .await?
            .is_some()
        {
            return Err(AppError::Validation(format!(
                "A project is already registered at '{slug}'."
            )));
        }

        let now = Utc::now().to_rfc3339();
        let project_id = Uuid::new_v4().to_string();
        let config = ProjectConfig {
            id: project_id.clone(),
            name,
            width,
            height,
            fps,
            background_color,
            settings_json: r#"{"schemaVersion":1}"#.to_string(),
            created_at: now.clone(),
            updated_at: now,
        };

        let project_db = self.db.create_project(&project_dir, config).await?;
        self.load_details_from_db(&project_id, &project_db).await
    }

    /// Lists registered projects ordered by `last_opened_at DESC`.
    pub async fn list_projects(
        &self,
        limit: Option<usize>,
    ) -> AppResult<Vec<ProjectRegistryEntry>> {
        self.db.global().list_recent_projects(limit).await
    }

    /// Opens an existing registered project by UUID (never trusting arbitrary paths from IPC).
    pub async fn open_project(&self, project_id: &str) -> AppResult<ProjectDetails> {
        let project_id = validate_id("project_id", project_id)?;
        let entry = self
            .db
            .global()
            .get_project(project_id.clone())
            .await?
            .ok_or_else(|| AppError::NotFound(format!("Project '{project_id}' was not found")))?;

        let project_dir = PathBuf::from(&entry.project_dir);
        let project_db = self.db.open_project(&project_dir).await?;
        self.load_details_from_db(&project_id, &project_db).await
    }

    /// Closes and checkpoints the currently active project, if any.
    pub async fn close_project(&self) -> AppResult<()> {
        self.db.close_active_project().await
    }

    /// Returns details for the requested registered project ID, or for the currently
    /// active project when `project_id` is `None`.
    pub async fn get_project_details(
        &self,
        project_id: Option<&str>,
    ) -> AppResult<Option<ProjectDetails>> {
        let active = self.db.active_project().await;

        match project_id {
            None => match active {
                Some(project_db) => {
                    let cfg = project_db.get_project_config().await?.ok_or_else(|| {
                        AppError::NotFound("Active project configuration is missing".to_string())
                    })?;
                    let details = self.load_details_from_db(&cfg.id, &project_db).await?;
                    Ok(Some(details))
                }
                None => Ok(None),
            },
            Some(raw_id) => {
                let id = validate_id("project_id", raw_id)?;
                if let Some(active_db) = active
                    && let Some(cfg) = active_db.get_project_config().await?
                    && cfg.id == id
                {
                    let details = self.load_details_from_db(&id, &active_db).await?;
                    return Ok(Some(details));
                }

                let Some(entry) = self.db.global().get_project(id.clone()).await? else {
                    return Ok(None);
                };
                let transient_db = ProjectDb::open_in_dir(&entry.project_dir).await?;
                let details_result = self.load_details_from_db(&id, &transient_db).await;
                let _ = transient_db.close().await;
                Ok(Some(details_result?))
            }
        }
    }

    /// Persists updated project metadata and Video Ranking draft settings atomically
    /// to the active `project.db`, refreshes `project.json`, and syncs `app.db`.
    pub async fn save_project_draft(
        &self,
        input: SaveProjectDraftInput,
    ) -> AppResult<ProjectDetails> {
        let project_db =
            self.db.active_project().await.ok_or_else(|| {
                AppError::NotFound("No active project is open to save".to_string())
            })?;

        let mut config = project_db.get_project_config().await?.ok_or_else(|| {
            AppError::NotFound("Active project configuration is missing".to_string())
        })?;
        let mut ranking = project_db
            .get_ranking_config(config.id.clone())
            .await?
            .ok_or_else(|| {
                AppError::NotFound("Active project ranking configuration is missing".to_string())
            })?;

        let now = Utc::now().to_rfc3339();

        if let Some(raw_name) = input.name.as_deref() {
            config.name = validate_project_name(raw_name)?;
            config.updated_at = now.clone();
        }
        if let Some(title) = input.ranking_title {
            if title.chars().count() > 200 {
                return Err(AppError::Validation(
                    "Ranking title must be 200 characters or fewer".to_string(),
                ));
            }
            ranking.title_text = title;
        }
        if let Some(height_pct) = input.video_height_percent {
            if !(10..=100).contains(&height_pct) {
                return Err(AppError::Validation(format!(
                    "Video height must be between 10% and 100% (got {height_pct})"
                )));
            }
            ranking.video_height_percent = height_pct;
        }
        if let Some(raw_bg) = input.background_color.as_deref() {
            let valid_bg = validate_hex_color(raw_bg)?;
            ranking.background_color = valid_bg.clone();
            config.background_color = valid_bg;
            config.updated_at = now.clone();
        }
        if let Some(caption) = input.enable_caption {
            ranking.enable_caption = caption;
        }
        if let Some(custom_order) = input.custom_playback_order {
            ranking.custom_playback_order = custom_order;
        }
        if let Some(mode) = input.playback_mode {
            if mode != "manual" && mode != "shuffle" {
                return Err(AppError::Validation(format!(
                    "Playback mode must be 'manual' or 'shuffle' (got '{mode}')"
                )));
            }
            ranking.playback_mode = mode;
        }
        ranking.updated_at = now;

        // Single atomic transaction updating project_config, ranking_configs, and project.json.
        project_db
            .save_project_and_ranking_config(config.clone(), ranking)
            .await?;

        let existing_summary = self.db.global().get_project(config.id.clone()).await?;
        let duration_us = existing_summary.as_ref().map_or(0, |s| s.duration_us);
        let thumb = existing_summary.and_then(|s| s.preview_thumb_path);
        self.db
            .global()
            .update_project_summary(config.id.clone(), config.name.clone(), duration_us, thumb)
            .await?;

        self.load_details_from_db(&config.id, &project_db).await
    }

    async fn load_details_from_db(
        &self,
        project_id: &str,
        project_db: &ProjectDb,
    ) -> AppResult<ProjectDetails> {
        let summary = self
            .db
            .global()
            .get_project(project_id.to_string())
            .await?
            .ok_or_else(|| {
                AppError::NotFound(format!(
                    "Project registry entry '{project_id}' was not found"
                ))
            })?;
        let config = project_db.get_project_config().await?.ok_or_else(|| {
            AppError::NotFound(format!(
                "Project config inside '{}' is missing",
                project_db.db_path().display()
            ))
        })?;
        let ranking_config = project_db
            .get_ranking_config(config.id.clone())
            .await?
            .ok_or_else(|| {
                AppError::NotFound(format!(
                    "Ranking config inside '{}' is missing",
                    project_db.db_path().display()
                ))
            })?;
        let ranking_clips =
            RankingService::ensure_and_list_slots(project_db, &ranking_config.id).await?;
        let media_assets = verify_and_list_project_media(project_db).await?;
        let schema_version = project_db.schema_version().await?;

        Ok(ProjectDetails {
            summary,
            config,
            ranking_config,
            ranking_clips,
            media_assets,
            schema_version,
        })
    }
}

pub fn validate_project_name(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(
            "Project name cannot be empty".to_string(),
        ));
    }
    if trimmed.chars().count() > MAX_PROJECT_NAME_LEN {
        return Err(AppError::Validation(format!(
            "Project name must be {MAX_PROJECT_NAME_LEN} characters or fewer"
        )));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(AppError::Validation(
            "Project name cannot contain control characters".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn derive_safe_slug(project_name: &str, custom_slug: Option<&str>) -> AppResult<String> {
    if let Some(raw_slug) = custom_slug {
        let trimmed = raw_slug.trim();
        if trimmed.is_empty() {
            return Err(AppError::Validation(
                "Folder slug cannot be empty when provided".to_string(),
            ));
        }
        if trimmed.len() > MAX_SLUG_LEN
            || trimmed.starts_with('.')
            || trimmed.contains("..")
            || trimmed.contains('/')
            || trimmed.contains('\\')
            || !trimmed
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(AppError::Validation(
                "Folder slug may only contain ASCII letters, numbers, hyphens, and underscores (max 64 chars)"
                    .to_string(),
            ));
        }
        return Ok(trimmed.to_ascii_lowercase());
    }

    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in project_name.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
        if slug.len() >= MAX_SLUG_LEN {
            break;
        }
    }
    let slug = slug.trim_matches('-').to_string();
    if slug.is_empty() {
        return Err(AppError::Validation(
            "Project name must contain at least one letter or number to create a safe folder name"
                .to_string(),
        ));
    }
    Ok(slug)
}

fn validate_id(field: &str, raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 || trimmed.chars().any(char::is_control) {
        return Err(AppError::Validation(format!(
            "{field} must be a non-empty valid identifier"
        )));
    }
    Ok(trimmed.to_string())
}

fn validate_dimension(field: &str, value: i64) -> AppResult<i64> {
    if !(MIN_DIMENSION..=MAX_DIMENSION).contains(&value) {
        return Err(AppError::Validation(format!(
            "{field} must be between {MIN_DIMENSION} and {MAX_DIMENSION} pixels (got {value})"
        )));
    }
    Ok(value)
}

fn validate_hex_color(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    let valid = trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !valid {
        return Err(AppError::Validation(format!(
            "Background color must be a 6-digit hex color like #2B2A2A (got '{trimmed}')"
        )));
    }
    Ok(trimmed.to_ascii_uppercase())
}
