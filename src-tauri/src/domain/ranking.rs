use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const RANKING_CLIP_PROPERTIES_SCHEMA_VERSION: u32 = 1;
pub const ALLOWED_ENTER_ANIMATIONS: &[&str] =
    &["none", "fade", "pop", "slide_up", "slide_left", "bounce"];
pub const ALLOWED_TRANSITION_KINDS: &[&str] = &[
    "none",
    "crossfade",
    "slide_left",
    "slide_right",
    "wipe",
    "dip_black",
];

/// Independent per-slot framing/position offsets (Size & Position tab).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipPositionOffsets {
    #[serde(default)]
    pub top: i32,
    #[serde(default)]
    pub right: i32,
    #[serde(default)]
    pub left: i32,
    #[serde(default)]
    pub bottom: i32,
}

/// Independent per-slot rank badge styling (Number Appearance tab).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankNumberAppearance {
    #[serde(default)]
    pub label_override: Option<String>,
    #[serde(default = "default_badge_color")]
    pub color: String,
    #[serde(default = "default_badge_size_percent")]
    pub size_percent: i32,
}

impl Default for RankNumberAppearance {
    fn default() -> Self {
        Self {
            label_override: None,
            color: default_badge_color(),
            size_percent: default_badge_size_percent(),
        }
    }
}

/// Independent per-slot caption styling (Video Title tab).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTitleStyle {
    #[serde(default = "default_title_color")]
    pub color: String,
    #[serde(default = "default_title_font_size")]
    pub font_size: i32,
}

impl Default for ClipTitleStyle {
    fn default() -> Self {
        Self {
            color: default_title_color(),
            font_size: default_title_font_size(),
        }
    }
}

/// Independent per-slot entrance animation and clip transition preset.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipAnimationTransition {
    #[serde(default = "default_none_preset")]
    pub enter_animation: String,
    #[serde(default = "default_none_preset")]
    pub transition_kind: String,
}

impl Default for ClipAnimationTransition {
    fn default() -> Self {
        Self {
            enter_animation: default_none_preset(),
            transition_kind: default_none_preset(),
        }
    }
}

/// Versioned per-slot editing configuration stored in `ranking_clips.properties_json`.
///
/// Strictly separated from shared `media_assets` metadata so multiple ranking slots can
/// reference the same `media_asset_id` with completely independent editing settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RankingClipProperties {
    #[serde(rename = "schemaVersion", default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub position: ClipPositionOffsets,
    #[serde(default)]
    pub number_appearance: RankNumberAppearance,
    #[serde(default)]
    pub title_style: ClipTitleStyle,
    #[serde(default)]
    pub animation_transition: ClipAnimationTransition,
    #[serde(default = "default_voiceover_volume")]
    pub voiceover_volume: f64,
    #[serde(default = "default_sfx_gain")]
    pub sfx_gain: f64,
    #[serde(default)]
    pub is_muted: bool,
}

impl Default for RankingClipProperties {
    fn default() -> Self {
        Self {
            schema_version: RANKING_CLIP_PROPERTIES_SCHEMA_VERSION,
            position: ClipPositionOffsets::default(),
            number_appearance: RankNumberAppearance::default(),
            title_style: ClipTitleStyle::default(),
            animation_transition: ClipAnimationTransition::default(),
            voiceover_volume: default_voiceover_volume(),
            sfx_gain: default_sfx_gain(),
            is_muted: false,
        }
    }
}

impl RankingClipProperties {
    pub fn validate(&self) -> AppResult<()> {
        if self.schema_version != RANKING_CLIP_PROPERTIES_SCHEMA_VERSION {
            return Err(AppError::Validation(format!(
                "Unsupported ranking clip properties schemaVersion {} (expected {RANKING_CLIP_PROPERTIES_SCHEMA_VERSION})",
                self.schema_version
            )));
        }

        for (edge, value) in [
            ("position.top", self.position.top),
            ("position.right", self.position.right),
            ("position.left", self.position.left),
            ("position.bottom", self.position.bottom),
        ] {
            if !(-100..=100).contains(&value) {
                return Err(AppError::Validation(format!(
                    "{edge} must be between -100 and 100 (got {value})"
                )));
            }
        }

        if let Some(ref label) = self.number_appearance.label_override
            && (label.chars().count() > 32 || label.chars().any(char::is_control))
        {
            return Err(AppError::Validation(
                "number_appearance.label_override must be 32 chars or fewer without control characters"
                    .to_string(),
            ));
        }
        validate_hex_color("number_appearance.color", &self.number_appearance.color)?;
        if !(25..=200).contains(&self.number_appearance.size_percent) {
            return Err(AppError::Validation(format!(
                "number_appearance.size_percent must be between 25 and 200 (got {})",
                self.number_appearance.size_percent
            )));
        }

        validate_hex_color("title_style.color", &self.title_style.color)?;
        if !(12..=120).contains(&self.title_style.font_size) {
            return Err(AppError::Validation(format!(
                "title_style.font_size must be between 12 and 120 (got {})",
                self.title_style.font_size
            )));
        }

        if !ALLOWED_ENTER_ANIMATIONS.contains(&self.animation_transition.enter_animation.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported enter_animation '{}'",
                self.animation_transition.enter_animation
            )));
        }
        if !ALLOWED_TRANSITION_KINDS.contains(&self.animation_transition.transition_kind.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported transition_kind '{}'",
                self.animation_transition.transition_kind
            )));
        }

        validate_gain("voiceover_volume", self.voiceover_volume)?;
        validate_gain("sfx_gain", self.sfx_gain)?;

        Ok(())
    }

    pub fn to_validated_json(&self) -> AppResult<String> {
        self.validate()?;
        Ok(serde_json::to_string(self)?)
    }

    pub fn from_json_validated(raw: &str) -> AppResult<Self> {
        let parsed: Self = serde_json::from_str(raw)?;
        parsed.validate()?;
        Ok(parsed)
    }
}

pub fn default_ranking_clip_properties_json() -> String {
    r##"{"schemaVersion":1,"position":{"top":0,"right":0,"left":0,"bottom":0},"number_appearance":{"label_override":null,"color":"#F59E0B","size_percent":100},"title_style":{"color":"#FFFFFF","font_size":28},"animation_transition":{"enter_animation":"none","transition_kind":"none"},"voiceover_volume":1.0,"sfx_gain":0.8,"is_muted":false}"##.to_string()
}

/// Validates ranking clip audio volume strictly within `[0.0, 1.0]` (`0%–100%`).
pub fn validate_clip_volume(field: &str, value: f64) -> AppResult<f64> {
    if !value.is_finite() || !(0.0..=1.0).contains(&value) {
        return Err(AppError::Validation(format!(
            "{field} must be a finite number between 0.0 and 1.0 (got {value})"
        )));
    }
    Ok(value)
}

pub fn validate_gain(field: &str, value: f64) -> AppResult<f64> {
    if !value.is_finite() || !(0.0..=2.0).contains(&value) {
        return Err(AppError::Validation(format!(
            "{field} must be a finite number between 0.0 and 2.0 (got {value})"
        )));
    }
    Ok(value)
}

fn validate_hex_color(field: &str, raw: &str) -> AppResult<()> {
    let trimmed = raw.trim();
    let valid = trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit());
    if !valid {
        return Err(AppError::Validation(format!(
            "{field} must be a 6-digit hex color like #FFFFFF (got '{trimmed}')"
        )));
    }
    Ok(())
}

fn default_schema_version() -> u32 {
    RANKING_CLIP_PROPERTIES_SCHEMA_VERSION
}

fn default_badge_color() -> String {
    "#F59E0B".to_string()
}

fn default_badge_size_percent() -> i32 {
    100
}

fn default_title_color() -> String {
    "#FFFFFF".to_string()
}

fn default_title_font_size() -> i32 {
    28
}

fn default_none_preset() -> String {
    "none".to_string()
}

fn default_voiceover_volume() -> f64 {
    1.0
}

fn default_sfx_gain() -> f64 {
    0.8
}
