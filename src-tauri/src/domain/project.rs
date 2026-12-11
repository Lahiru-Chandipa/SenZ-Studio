use serde::{Deserialize, Serialize};

use super::time::{Microseconds, RationalFps};

/// Summary row persisted in global `app.db` (`project_registry`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectRegistryEntry {
    pub id: String,
    pub name: String,
    pub project_dir: String,
    pub width: i64,
    pub height: i64,
    pub fps: RationalFps,
    pub duration_us: Microseconds,
    pub preview_thumb_path: Option<String>,
    pub last_opened_at: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Application setting row persisted in global `app.db` (`app_settings`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppSetting {
    pub key: String,
    pub value_json: String,
    pub updated_at: String,
}

/// Project configuration row persisted in `<ProjectDir>/project.db` (`project_config`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectConfig {
    pub id: String,
    pub name: String,
    pub width: i64,
    pub height: i64,
    pub fps: RationalFps,
    pub background_color: String,
    pub settings_json: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Lightweight manifest written to `<ProjectDir>/project.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectManifest {
    pub schema_version: i64,
    pub project_id: String,
    pub name: String,
    pub width: i64,
    pub height: i64,
    pub fps_num: i64,
    pub fps_den: i64,
    pub updated_at: String,
}

/// Video Ranking project-level settings persisted in `ranking_configs`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankingConfig {
    pub id: String,
    pub project_id: String,
    pub title_text: String,
    pub title_style_json: String,
    pub video_height_percent: i64,
    pub background_color: String,
    pub enable_caption: bool,
    pub custom_playback_order: bool,
    pub playback_mode: String,
    pub updated_at: String,
}

/// Individual Video Ranking clip record persisted in `ranking_clips`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RankingClip {
    pub id: String,
    pub ranking_config_id: String,
    pub rank_number: i64,
    pub playback_order: i64,
    pub media_asset_id: Option<String>,
    pub start_us: Microseconds,
    pub end_us: Microseconds,
    pub volume: f64,
    pub title_text: String,
    pub properties_json: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Media asset metadata and filesystem reference persisted in `media_assets`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MediaAsset {
    pub id: String,
    pub kind: String,
    pub display_name: String,
    pub storage_mode: String,
    pub source_type: String,
    pub source_url: Option<String>,
    pub source_provider: Option<String>,
    pub file_path: String,
    pub file_size_bytes: i64,
    pub content_hash: String,
    pub duration_us: Option<Microseconds>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub fps_num: Option<i64>,
    pub fps_den: Option<i64>,
    pub has_audio: bool,
    pub codec_name: Option<String>,
    pub thumbnail_path: Option<String>,
    pub waveform_path: Option<String>,
    pub proxy_path: Option<String>,
    pub is_missing: bool,
    pub imported_at: String,
}

/// Import job lifecycle record persisted in `import_jobs`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportJob {
    pub id: String,
    pub source_kind: String,
    pub source_input: String,
    pub provider_id: Option<String>,
    pub status: String,
    pub bytes_downloaded: i64,
    pub total_bytes: Option<i64>,
    pub media_asset_id: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub finished_at: Option<String>,
}

/// Multi-track NLE lane persisted in `tracks`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub order_index: i64,
    pub is_muted: bool,
    pub is_solo: bool,
    pub is_locked: bool,
    pub is_hidden: bool,
    pub created_at: String,
}

/// Placed timeline clip or overlay persisted in `timeline_items`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineItem {
    pub id: String,
    pub track_id: String,
    pub media_asset_id: Option<String>,
    pub item_kind: String,
    pub label: String,
    pub start_us: Microseconds,
    pub duration_us: Microseconds,
    pub source_in_us: Microseconds,
    pub source_out_us: Microseconds,
    pub volume: f64,
    pub fade_in_us: Microseconds,
    pub fade_out_us: Microseconds,
    pub is_muted: bool,
    pub properties_json: String,
    pub created_at: String,
    pub updated_at: String,
}
