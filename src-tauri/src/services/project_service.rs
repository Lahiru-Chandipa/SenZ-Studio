use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{DatabaseManager, ProjectDb};
use crate::domain::project::{
    MediaAsset, ProjectConfig, ProjectRegistryEntry, RankingClip, RankingConfig,
};
use crate::domain::ranking::{
    ProjectSettings, RankingClipProperties, RankingHeaderStyle, default_project_settings_json,
    default_ranking_header_style_json, validate_clip_volume,
};
use crate::domain::time::{Microseconds, RationalFps, validate_non_negative_us};
use crate::error::{AppError, AppResult};
use crate::media::ffprobe::MediaMetadataService;
use crate::media::local_import::LocalImportPolicy;
use crate::media::persistence::{
    import_local_media_paths_to_project, verify_and_list_project_media,
};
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
#[derive(Debug, Clone, Default, Deserialize)]
pub struct SaveProjectDraftInput {
    pub name: Option<String>,
    pub ranking_title: Option<String>,
    pub title_style: Option<RankingHeaderStyle>,
    #[serde(default)]
    pub project_settings: Option<ProjectSettings>,
    pub video_height_percent: Option<i64>,
    pub background_color: Option<String>,
    pub enable_caption: Option<bool>,
    pub custom_playback_order: Option<bool>,
    pub playback_mode: Option<String>,
}

/// Temporary local media reference captured during a project-less draft session.
#[derive(Debug, Clone, Deserialize)]
pub struct DraftMediaSourceInput {
    pub temp_id: String,
    pub file_path: String,
}

/// Temporary ranking slot state captured during a project-less draft session.
#[derive(Debug, Clone, Deserialize)]
pub struct DraftRankingClipInput {
    pub rank_number: i64,
    pub playback_order: i64,
    pub temp_media_id: Option<String>,
    pub start_us: Microseconds,
    pub end_us: Microseconds,
    pub volume: f64,
    pub title_text: String,
    pub properties: RankingClipProperties,
}

/// Request payload for `create_project_from_ranking_draft` — atomically creates a new
/// project and persists the complete temporary Video Ranking draft into its `project.db`.
#[derive(Debug, Clone, Deserialize)]
pub struct CreateProjectFromDraftInput {
    pub project: CreateProjectInput,
    #[serde(default)]
    pub ranking: SaveProjectDraftInput,
    #[serde(default)]
    pub media_sources: Vec<DraftMediaSourceInput>,
    #[serde(default)]
    pub ranking_clips: Vec<DraftRankingClipInput>,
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
            settings_json: default_project_settings_json(),
            created_at: now.clone(),
            updated_at: now,
        };

        let project_db = self.db.create_project(&project_dir, config).await?;
        self.load_details_from_db(&project_id, &project_db).await
    }

    /// Creates a brand-new project and atomically persists a complete project-less Video Ranking
    /// temporary draft (global ranking settings, all local media references deduplicated via
    /// SHA-256, and every ranking slot's independent assignment and configuration).
    ///
    /// Rolls back the newly created project directory and global registry entry on any failure
    /// so the caller's temporary draft remains intact and retryable.
    pub async fn create_project_from_ranking_draft(
        &self,
        input: CreateProjectFromDraftInput,
        metadata_service: &MediaMetadataService,
    ) -> AppResult<ProjectDetails> {
        let name = validate_project_name(&input.project.name)?;
        let slug = derive_safe_slug(&name, input.project.folder_slug.as_deref())?;
        let width = validate_dimension("width", input.project.width.unwrap_or(DEFAULT_WIDTH))?;
        let height = validate_dimension("height", input.project.height.unwrap_or(DEFAULT_HEIGHT))?;
        let fps = RationalFps::new(
            input.project.fps_num.unwrap_or(DEFAULT_FPS_NUM),
            input.project.fps_den.unwrap_or(DEFAULT_FPS_DEN),
        )?;
        let raw_bg = input
            .ranking
            .background_color
            .as_deref()
            .or(input.project.background_color.as_deref())
            .unwrap_or(DEFAULT_BG_COLOR);
        let background_color = validate_hex_color(raw_bg)?;

        // Validate ranking config draft fields before touching disk or SQLite.
        let ranking_title = input.ranking.ranking_title.unwrap_or_default();
        if ranking_title.chars().count() > 200 {
            return Err(AppError::Validation(
                "Ranking title must be 200 characters or fewer".to_string(),
            ));
        }
        let title_style_json = match input.ranking.title_style {
            Some(ref style) => style.to_validated_json()?,
            None => default_ranking_header_style_json(),
        };
        let project_settings_json = match input.ranking.project_settings {
            Some(ref settings) => settings.to_validated_json()?,
            None => default_project_settings_json(),
        };
        let video_height_percent = input.ranking.video_height_percent.unwrap_or(80);
        if !(10..=100).contains(&video_height_percent) {
            return Err(AppError::Validation(format!(
                "Video height must be between 10% and 100% (got {video_height_percent})"
            )));
        }
        let enable_caption = input.ranking.enable_caption.unwrap_or(false);
        let custom_playback_order = input.ranking.custom_playback_order.unwrap_or(false);
        let playback_mode = input
            .ranking
            .playback_mode
            .unwrap_or_else(|| "manual".to_string());
        if playback_mode != "manual" && playback_mode != "shuffle" {
            return Err(AppError::Validation(format!(
                "Playback mode must be 'manual' or 'shuffle' (got '{playback_mode}')"
            )));
        }

        // Validate media source descriptors & every draft ranking slot before provisioning.
        let mut known_temp_ids = HashSet::with_capacity(input.media_sources.len());
        for src in &input.media_sources {
            let tid = validate_id("temp_id", &src.temp_id)?;
            if src.file_path.trim().is_empty() {
                return Err(AppError::Validation(format!(
                    "Media source '{tid}' has an empty file path."
                )));
            }
            if !known_temp_ids.insert(tid.clone()) {
                return Err(AppError::Validation(format!(
                    "Duplicate temporary media source ID '{tid}'."
                )));
            }
        }

        let mut validated_clips: Vec<(DraftRankingClipInput, String)> =
            Vec::with_capacity(input.ranking_clips.len());
        for clip in input.ranking_clips {
            if clip.rank_number < 1 {
                return Err(AppError::Validation(format!(
                    "rank_number must be >= 1 (got {})",
                    clip.rank_number
                )));
            }
            if clip.playback_order < 0 {
                return Err(AppError::Validation(format!(
                    "playback_order must be >= 0 (got {})",
                    clip.playback_order
                )));
            }
            validate_non_negative_us("start_us", clip.start_us)?;
            validate_non_negative_us("end_us", clip.end_us)?;
            if clip.end_us < clip.start_us {
                return Err(AppError::Validation(format!(
                    "Slot {} end_us ({}) must be >= start_us ({}).",
                    clip.rank_number, clip.end_us, clip.start_us
                )));
            }
            validate_clip_volume("volume", clip.volume)?;
            if clip.title_text.chars().count() > 200
                || clip.title_text.chars().any(|c| c.is_control() && c != '\n')
            {
                return Err(AppError::Validation(format!(
                    "Slot {} title must be 200 characters or fewer without unsupported control characters.",
                    clip.rank_number
                )));
            }
            if let Some(ref tid) = clip.temp_media_id
                && !known_temp_ids.contains(tid.trim())
            {
                return Err(AppError::Validation(format!(
                    "Slot {} references unknown temporary media ID '{tid}'.",
                    clip.rank_number
                )));
            }
            let props_json = clip.properties.to_validated_json()?;
            validated_clips.push((clip, props_json));
        }

        let project_dir = self.projects_root.join(&slug);
        if project_dir.exists() {
            return Err(AppError::Validation(format!(
                "A project folder named '{slug}' already exists. Choose a different project name or folder slug."
            )));
        }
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
            background_color: background_color.clone(),
            settings_json: project_settings_json,
            created_at: now.clone(),
            updated_at: now.clone(),
        };

        let project_db = self.db.create_project(&project_dir, config.clone()).await?;

        let persist_result: AppResult<ProjectDetails> = async {
            // 1. Import all temporary local media files into project.db (SHA-256 deduplicated).
            let mut temp_to_persisted: HashMap<String, MediaAsset> =
                HashMap::with_capacity(input.media_sources.len());
            for src in &input.media_sources {
                let outcome = import_local_media_paths_to_project(
                    &project_db,
                    vec![PathBuf::from(&src.file_path)],
                    None,
                    LocalImportPolicy::default(),
                    metadata_service,
                    None,
                )
                .await?;

                if let Some(first_imported) = outcome.imported.into_iter().next() {
                    temp_to_persisted.insert(src.temp_id.trim().to_string(), first_imported.asset);
                } else if let Some(rejected) = outcome.rejected.into_iter().next() {
                    return Err(AppError::InvalidMediaFile(format!(
                        "Failed to import '{}': {}",
                        rejected.display_name, rejected.message
                    )));
                } else {
                    return Err(AppError::InvalidMediaFile(format!(
                        "Failed to import media source '{}'.",
                        src.file_path
                    )));
                }
            }

            // 2. Build finalized RankingConfig & RankingClips mapped to persisted media_asset_id.
            let mut ranking_cfg = project_db
                .get_ranking_config(project_id.clone())
                .await?
                .ok_or_else(|| {
                    AppError::NotFound("Newly initialized ranking config is missing".to_string())
                })?;
            ranking_cfg.title_text = ranking_title;
            ranking_cfg.title_style_json = title_style_json;
            ranking_cfg.video_height_percent = video_height_percent;
            ranking_cfg.background_color = background_color;
            ranking_cfg.enable_caption = enable_caption;
            ranking_cfg.custom_playback_order = custom_playback_order;
            ranking_cfg.playback_mode = playback_mode;
            ranking_cfg.updated_at = now.clone();

            let mut persisted_clips = Vec::with_capacity(validated_clips.len());
            for (idx, (clip, props_json)) in validated_clips.into_iter().enumerate() {
                let resolved_asset = match clip.temp_media_id.as_deref() {
                    Some(tid) => {
                        let asset = temp_to_persisted.get(tid.trim()).ok_or_else(|| {
                            AppError::NotFound(format!(
                                "Resolved media asset for temporary ID '{tid}' was not found."
                            ))
                        })?;
                        if asset.kind != "image"
                            && let Some(source_dur) = asset.duration_us
                            && clip.end_us > source_dur
                        {
                            return Err(AppError::Validation(format!(
                                "Slot {} end_us ({}) exceeds source media duration ({source_dur} us).",
                                clip.rank_number, clip.end_us
                            )));
                        }
                        Some(asset.id.clone())
                    }
                    None => None,
                };

                let rank_num = i64::try_from(idx + 1)
                    .map_err(|_| AppError::Validation("Rank index overflow".to_string()))?;
                persisted_clips.push(RankingClip {
                    id: Uuid::new_v4().to_string(),
                    ranking_config_id: ranking_cfg.id.clone(),
                    rank_number: rank_num,
                    playback_order: clip.playback_order,
                    media_asset_id: resolved_asset,
                    start_us: clip.start_us,
                    end_us: clip.end_us,
                    volume: clip.volume,
                    title_text: clip.title_text,
                    properties_json: props_json,
                    created_at: now.clone(),
                    updated_at: now.clone(),
                });
            }

            // 3. Atomically commit config, ranking settings, and all ranking clips.
            project_db
                .save_complete_ranking_draft(config, ranking_cfg, persisted_clips)
                .await?;

            self.load_details_from_db(&project_id, &project_db).await
        }
        .await;

        match persist_result {
            Ok(details) => Ok(details),
            Err(err) => {
                self.db
                    .rollback_created_project(&project_id, &project_dir)
                    .await;
                Err(err)
            }
        }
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
        if let Some(ref style) = input.title_style {
            ranking.title_style_json = style.to_validated_json()?;
        }
        if let Some(ref settings) = input.project_settings {
            config.settings_json = settings.to_validated_json()?;
            config.updated_at = now.clone();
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
