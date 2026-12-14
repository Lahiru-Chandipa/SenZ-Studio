use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const RANKING_CLIP_PROPERTIES_SCHEMA_VERSION: u32 = 1;
pub const RANKING_HEADER_STYLE_SCHEMA_VERSION: u32 = 1;
pub const PROJECT_SETTINGS_SCHEMA_VERSION: u32 = 1;
pub const RICH_TEXT_DOCUMENT_SCHEMA_VERSION: u32 = 1;
pub const MAX_RICH_TEXT_LINES: usize = 12;
pub const MAX_RICH_TEXT_RUNS_PER_LINE: usize = 64;
pub const MAX_RICH_TEXT_TOTAL_CHARS: usize = 500;
pub const ALLOWED_HEADER_ALIGNMENTS: &[&str] = &["left", "center", "right"];
pub const ALLOWED_VERTICAL_ALIGNMENTS: &[&str] = &["top", "center", "bottom"];
pub const ALLOWED_BACKGROUND_MODES: &[&str] = &["blurred", "solid", "original"];
pub const ALLOWED_BACKGROUND_FILL_MODES: &[&str] = &["cover", "contain", "stretch"];
pub const ALLOWED_ACTIVE_HIGHLIGHT_MODES: &[&str] = &["none", "color", "glow", "pill"];
pub const ALLOWED_TEXT_BLEND_MODES: &[&str] = &[
    "normal", "multiply", "screen", "overlay", "darken", "lighten",
];
pub const ALLOWED_TEXT_BACKGROUND_STYLES: &[&str] = &["box", "pill", "line"];
pub const ALLOWED_TEXT_GLOW_PRESETS: &[&str] = &["soft", "neon", "halo"];
pub const ALLOWED_TEXT_CURVE_STYLES: &[&str] = &["arc_up", "arc_down"];
pub const ALLOWED_HEADER_FONT_FAMILIES: &[&str] = &[
    "Archivo Black",
    "Inter",
    "Impact",
    "Montserrat",
    "Georgia",
    "Menlo",
];

/// Optional per-run rich-text styling override (plain JSON, never HTML).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RichTextRunStyle {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
}

impl RichTextRunStyle {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref color) = self.color {
            validate_hex_color("rich_text.run.style.color", color)?;
        }
        if let Some(font_size) = self.font_size
            && !(12..=120).contains(&font_size)
        {
            return Err(AppError::Validation(format!(
                "rich_text.run.style.font_size must be between 12 and 120 (got {font_size})"
            )));
        }
        if let Some(ref font_family) = self.font_family
            && !ALLOWED_HEADER_FONT_FAMILIES.contains(&font_family.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported rich_text.run.style.font_family '{font_family}'"
            )));
        }
        Ok(())
    }
}

/// A contiguous styled plain-text run within a single `RichTextLine`.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RichTextRun {
    #[serde(default)]
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<RichTextRunStyle>,
}

/// A genuine line of rich text (created by Enter, never a CSS spacing trick).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RichTextLine {
    #[serde(default)]
    pub runs: Vec<RichTextRun>,
}

/// Canonical typed rich-text composition document shared across Editor, Preview,
/// and future Milestone 5/6 SVG `<tspan>` & FFmpeg export (zero HTML storage).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RichTextDocument {
    #[serde(rename = "schemaVersion", default = "default_rich_text_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub lines: Vec<RichTextLine>,
}

impl Default for RichTextDocument {
    fn default() -> Self {
        Self {
            schema_version: RICH_TEXT_DOCUMENT_SCHEMA_VERSION,
            lines: vec![RichTextLine { runs: Vec::new() }],
        }
    }
}

impl RichTextDocument {
    pub fn validate(&self) -> AppResult<()> {
        if self.schema_version != RICH_TEXT_DOCUMENT_SCHEMA_VERSION {
            return Err(AppError::Validation(format!(
                "Unsupported rich_text schemaVersion {} (expected {RICH_TEXT_DOCUMENT_SCHEMA_VERSION})",
                self.schema_version
            )));
        }
        if self.lines.is_empty() || self.lines.len() > MAX_RICH_TEXT_LINES {
            return Err(AppError::Validation(format!(
                "rich_text.lines must contain between 1 and {MAX_RICH_TEXT_LINES} lines (got {})",
                self.lines.len()
            )));
        }
        let mut total_chars = 0usize;
        for line in &self.lines {
            if line.runs.len() > MAX_RICH_TEXT_RUNS_PER_LINE {
                return Err(AppError::Validation(format!(
                    "rich_text line exceeds maximum of {MAX_RICH_TEXT_RUNS_PER_LINE} runs"
                )));
            }
            for run in &line.runs {
                if run.text.contains('\n') || run.text.contains('\r') || run.text.contains('\0') {
                    return Err(AppError::Validation(
                        "rich_text run text cannot contain raw newline or null control characters"
                            .to_string(),
                    ));
                }
                total_chars = total_chars.saturating_add(run.text.chars().count());
                if total_chars > MAX_RICH_TEXT_TOTAL_CHARS {
                    return Err(AppError::Validation(format!(
                        "rich_text exceeds maximum length of {MAX_RICH_TEXT_TOTAL_CHARS} characters"
                    )));
                }
                if let Some(ref style) = run.style {
                    style.validate()?;
                }
            }
        }
        Ok(())
    }
}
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

/// Global configurable Ranking Header Bar style stored in `ranking_configs.title_style_json`.
///
/// Backward-compatible with legacy `{"schemaVersion":1}` rows via `#[serde(default)]` on every field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankingHeaderStyle {
    #[serde(rename = "schemaVersion", default = "default_header_schema_version")]
    pub schema_version: u32,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_header_font_family")]
    pub font_family: String,
    #[serde(default = "default_header_bg_color")]
    pub background_color: String,
    #[serde(default = "default_header_bg_opacity")]
    pub background_opacity: i32,
    #[serde(default = "default_header_blur_px")]
    pub blur_px: i32,
    #[serde(default = "default_header_x_percent")]
    pub x_percent: i32,
    #[serde(default = "default_header_y_percent")]
    pub y_percent: i32,
    #[serde(default = "default_header_width_percent")]
    pub width_percent: i32,
    #[serde(default = "default_header_height_percent")]
    pub height_percent: i32,
    #[serde(default)]
    pub corner_radius_px: i32,
    #[serde(default = "default_header_alignment")]
    pub alignment: String,
    #[serde(default = "default_title_font_size")]
    pub font_size: i32,
    #[serde(default = "default_true")]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default = "default_title_color")]
    pub text_color: String,
    #[serde(default = "default_stroke_color")]
    pub stroke_color: String,
    #[serde(default = "default_stroke_width")]
    pub stroke_width: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub letter_spacing_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_height_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transform: Option<ClipTextTransform>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blend: Option<ClipTextBlend>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<ClipTextBackground>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glow: Option<ClipTextGlow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<ClipTextShadow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curve: Option<ClipTextCurve>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rich_text: Option<RichTextDocument>,
}

impl Default for RankingHeaderStyle {
    fn default() -> Self {
        Self {
            schema_version: RANKING_HEADER_STYLE_SCHEMA_VERSION,
            enabled: true,
            font_family: default_header_font_family(),
            background_color: default_header_bg_color(),
            background_opacity: default_header_bg_opacity(),
            blur_px: default_header_blur_px(),
            x_percent: default_header_x_percent(),
            y_percent: default_header_y_percent(),
            width_percent: default_header_width_percent(),
            height_percent: default_header_height_percent(),
            corner_radius_px: 0,
            alignment: default_header_alignment(),
            font_size: default_title_font_size(),
            bold: true,
            italic: false,
            text_color: default_title_color(),
            stroke_color: default_stroke_color(),
            stroke_width: default_stroke_width(),
            underline: None,
            letter_spacing_px: None,
            line_height_percent: None,
            stroke_enabled: None,
            preset_id: None,
            transform: None,
            blend: None,
            background: None,
            glow: None,
            shadow: None,
            curve: None,
            rich_text: None,
        }
    }
}

impl RankingHeaderStyle {
    pub fn validate(&self) -> AppResult<()> {
        if self.schema_version != RANKING_HEADER_STYLE_SCHEMA_VERSION {
            return Err(AppError::Validation(format!(
                "Unsupported ranking header style schemaVersion {} (expected {RANKING_HEADER_STYLE_SCHEMA_VERSION})",
                self.schema_version
            )));
        }

        if !ALLOWED_HEADER_FONT_FAMILIES.contains(&self.font_family.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.font_family '{}'",
                self.font_family
            )));
        }
        validate_hex_color("title_style.background_color", &self.background_color)?;
        if !(0..=100).contains(&self.background_opacity) {
            return Err(AppError::Validation(format!(
                "title_style.background_opacity must be between 0 and 100 (got {})",
                self.background_opacity
            )));
        }
        if !(0..=32).contains(&self.blur_px) {
            return Err(AppError::Validation(format!(
                "title_style.blur_px must be between 0 and 32 (got {})",
                self.blur_px
            )));
        }
        if !(0..=100).contains(&self.x_percent) {
            return Err(AppError::Validation(format!(
                "title_style.x_percent must be between 0 and 100 (got {})",
                self.x_percent
            )));
        }
        if !(0..=100).contains(&self.y_percent) {
            return Err(AppError::Validation(format!(
                "title_style.y_percent must be between 0 and 100 (got {})",
                self.y_percent
            )));
        }
        if !(20..=100).contains(&self.width_percent) {
            return Err(AppError::Validation(format!(
                "title_style.width_percent must be between 20 and 100 (got {})",
                self.width_percent
            )));
        }
        if !(5..=40).contains(&self.height_percent) {
            return Err(AppError::Validation(format!(
                "title_style.height_percent must be between 5 and 40 (got {})",
                self.height_percent
            )));
        }
        if !(0..=32).contains(&self.corner_radius_px) {
            return Err(AppError::Validation(format!(
                "title_style.corner_radius_px must be between 0 and 32 (got {})",
                self.corner_radius_px
            )));
        }
        if !ALLOWED_HEADER_ALIGNMENTS.contains(&self.alignment.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.alignment '{}' (expected left, center, or right)",
                self.alignment
            )));
        }
        if !(14..=96).contains(&self.font_size) {
            return Err(AppError::Validation(format!(
                "title_style.font_size must be between 14 and 96 (got {})",
                self.font_size
            )));
        }
        validate_hex_color("title_style.text_color", &self.text_color)?;
        validate_hex_color("title_style.stroke_color", &self.stroke_color)?;
        if !(0..=12).contains(&self.stroke_width) {
            return Err(AppError::Validation(format!(
                "title_style.stroke_width must be between 0 and 12 (got {})",
                self.stroke_width
            )));
        }
        if let Some(letter_spacing) = self.letter_spacing_px
            && !(-4..=24).contains(&letter_spacing)
        {
            return Err(AppError::Validation(format!(
                "title_style.letter_spacing_px must be between -4 and 24 (got {letter_spacing})"
            )));
        }
        if let Some(line_height) = self.line_height_percent
            && !(80..=220).contains(&line_height)
        {
            return Err(AppError::Validation(format!(
                "title_style.line_height_percent must be between 80 and 220 (got {line_height})"
            )));
        }
        if let Some(ref preset_id) = self.preset_id
            && preset_id.chars().count() > 48
        {
            return Err(AppError::Validation(
                "title_style.preset_id cannot exceed 48 characters".to_string(),
            ));
        }
        if let Some(ref transform) = self.transform {
            transform.validate()?;
        }
        if let Some(ref blend) = self.blend {
            blend.validate()?;
        }
        if let Some(ref background) = self.background {
            background.validate()?;
        }
        if let Some(ref glow) = self.glow {
            glow.validate()?;
        }
        if let Some(ref shadow) = self.shadow {
            shadow.validate()?;
        }
        if let Some(ref curve) = self.curve {
            curve.validate()?;
        }
        if let Some(ref rich_text) = self.rich_text {
            rich_text.validate()?;
        }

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

pub fn default_ranking_header_style_json() -> String {
    r##"{"schemaVersion":1,"enabled":true,"font_family":"Archivo Black","background_color":"#000000","background_opacity":75,"blur_px":8,"x_percent":50,"y_percent":0,"width_percent":100,"height_percent":10,"corner_radius_px":0,"alignment":"center","font_size":28,"bold":true,"italic":false,"text_color":"#FFFFFF","stroke_color":"#000000","stroke_width":2}"##.to_string()
}

/// Global canvas background effect configuration stored in `project_config.settings_json`.
///
/// The canonical global solid background color lives in `project_config.background_color`
/// (and synced `ranking_configs.background_color`) so there is zero conflict or dual-source drift.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CanvasBackgroundSettings {
    #[serde(default = "default_background_mode")]
    pub mode: String,
    #[serde(default = "default_blur_intensity")]
    pub blur_intensity: i32,
    #[serde(default = "default_background_fill_mode")]
    pub fill_mode: String,
}

impl Default for CanvasBackgroundSettings {
    fn default() -> Self {
        Self {
            mode: default_background_mode(),
            blur_intensity: default_blur_intensity(),
            fill_mode: default_background_fill_mode(),
        }
    }
}

impl CanvasBackgroundSettings {
    pub fn validate(&self) -> AppResult<()> {
        if !ALLOWED_BACKGROUND_MODES.contains(&self.mode.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported canvas_background.mode '{}' (expected blurred, solid, or original)",
                self.mode
            )));
        }
        if !(0..=100).contains(&self.blur_intensity) {
            return Err(AppError::Validation(format!(
                "canvas_background.blur_intensity must be between 0 and 100 (got {})",
                self.blur_intensity
            )));
        }
        if !ALLOWED_BACKGROUND_FILL_MODES.contains(&self.fill_mode.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported canvas_background.fill_mode '{}' (expected cover, contain, or stretch)",
                self.fill_mode
            )));
        }
        Ok(())
    }
}

/// Global Ranking Number Panel geometry stored separately from individual number typography.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankingNumberPanelLayout {
    #[serde(default = "default_panel_x_percent")]
    pub x_percent: i32,
    #[serde(default = "default_panel_y_percent")]
    pub y_percent: i32,
    #[serde(default = "default_panel_width_percent")]
    pub width_percent: i32,
    #[serde(default = "default_panel_height_percent")]
    pub height_percent: i32,
    #[serde(default = "default_panel_horizontal_align")]
    pub horizontal_align: String,
    #[serde(default = "default_panel_vertical_align")]
    pub vertical_align: String,
    #[serde(default = "default_panel_row_spacing_px")]
    pub row_spacing_px: i32,
    #[serde(default)]
    pub proportional_scale: bool,
}

impl Default for RankingNumberPanelLayout {
    fn default() -> Self {
        Self {
            x_percent: default_panel_x_percent(),
            y_percent: default_panel_y_percent(),
            width_percent: default_panel_width_percent(),
            height_percent: default_panel_height_percent(),
            horizontal_align: default_panel_horizontal_align(),
            vertical_align: default_panel_vertical_align(),
            row_spacing_px: default_panel_row_spacing_px(),
            proportional_scale: false,
        }
    }
}

impl RankingNumberPanelLayout {
    pub fn validate(&self) -> AppResult<()> {
        if !(0..=100).contains(&self.x_percent) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.panel.x_percent must be between 0 and 100 (got {})",
                self.x_percent
            )));
        }
        if !(0..=100).contains(&self.y_percent) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.panel.y_percent must be between 0 and 100 (got {})",
                self.y_percent
            )));
        }
        if !(8..=100).contains(&self.width_percent) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.panel.width_percent must be between 8 and 100 (got {})",
                self.width_percent
            )));
        }
        if !(8..=100).contains(&self.height_percent) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.panel.height_percent must be between 8 and 100 (got {})",
                self.height_percent
            )));
        }
        if !ALLOWED_HEADER_ALIGNMENTS.contains(&self.horizontal_align.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported ranking_numbers.panel.horizontal_align '{}'",
                self.horizontal_align
            )));
        }
        if !ALLOWED_VERTICAL_ALIGNMENTS.contains(&self.vertical_align.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported ranking_numbers.panel.vertical_align '{}'",
                self.vertical_align
            )));
        }
        if !(0..=48).contains(&self.row_spacing_px) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.panel.row_spacing_px must be between 0 and 48 (got {})",
                self.row_spacing_px
            )));
        }
        Ok(())
    }
}

/// Global Ranking Number layer defaults stored in `project_config.settings_json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankingNumberGlobalSettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_header_font_family")]
    pub font_family: String,
    #[serde(default = "default_badge_size_percent")]
    pub size_percent: i32,
    #[serde(default = "default_badge_color")]
    pub color: String,
    #[serde(default = "default_true")]
    pub bold: bool,
    #[serde(default = "default_true")]
    pub stroke_enabled: bool,
    #[serde(default = "default_stroke_color")]
    pub stroke_color: String,
    #[serde(default = "default_stroke_width")]
    pub stroke_width: i32,
    #[serde(default)]
    pub panel: RankingNumberPanelLayout,
    #[serde(default = "default_none_preset")]
    pub active_highlight_mode: String,
    #[serde(default = "default_active_highlight_color")]
    pub active_highlight_color: String,
}

impl Default for RankingNumberGlobalSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            font_family: default_header_font_family(),
            size_percent: default_badge_size_percent(),
            color: default_badge_color(),
            bold: true,
            stroke_enabled: true,
            stroke_color: default_stroke_color(),
            stroke_width: default_stroke_width(),
            panel: RankingNumberPanelLayout::default(),
            active_highlight_mode: default_none_preset(),
            active_highlight_color: default_active_highlight_color(),
        }
    }
}

impl RankingNumberGlobalSettings {
    pub fn validate(&self) -> AppResult<()> {
        if !ALLOWED_HEADER_FONT_FAMILIES.contains(&self.font_family.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported ranking_numbers.font_family '{}'",
                self.font_family
            )));
        }
        if !(25..=200).contains(&self.size_percent) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.size_percent must be between 25 and 200 (got {})",
                self.size_percent
            )));
        }
        validate_hex_color("ranking_numbers.color", &self.color)?;
        validate_hex_color("ranking_numbers.stroke_color", &self.stroke_color)?;
        if !(0..=12).contains(&self.stroke_width) {
            return Err(AppError::Validation(format!(
                "ranking_numbers.stroke_width must be between 0 and 12 (got {})",
                self.stroke_width
            )));
        }
        self.panel.validate()?;
        if !ALLOWED_ACTIVE_HIGHLIGHT_MODES.contains(&self.active_highlight_mode.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported ranking_numbers.active_highlight_mode '{}'",
                self.active_highlight_mode
            )));
        }
        validate_hex_color(
            "ranking_numbers.active_highlight_color",
            &self.active_highlight_color,
        )?;
        Ok(())
    }
}

/// Versioned project-wide composition settings persisted in `project_config.settings_json`.
///
/// Backward-compatible with legacy `{"schemaVersion":1}` and `{}` JSON payloads via `#[serde(default)]`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectSettings {
    #[serde(
        rename = "schemaVersion",
        default = "default_project_settings_schema_version"
    )]
    pub schema_version: u32,
    #[serde(default)]
    pub canvas_background: CanvasBackgroundSettings,
    #[serde(default)]
    pub ranking_numbers: RankingNumberGlobalSettings,
}

impl Default for ProjectSettings {
    fn default() -> Self {
        Self {
            schema_version: PROJECT_SETTINGS_SCHEMA_VERSION,
            canvas_background: CanvasBackgroundSettings::default(),
            ranking_numbers: RankingNumberGlobalSettings::default(),
        }
    }
}

impl ProjectSettings {
    pub fn validate(&self) -> AppResult<()> {
        if self.schema_version != PROJECT_SETTINGS_SCHEMA_VERSION {
            return Err(AppError::Validation(format!(
                "Unsupported project settings schemaVersion {} (expected {PROJECT_SETTINGS_SCHEMA_VERSION})",
                self.schema_version
            )));
        }
        self.canvas_background.validate()?;
        self.ranking_numbers.validate()?;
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

pub fn default_project_settings_json() -> String {
    serde_json::to_string(&ProjectSettings::default())
        .unwrap_or_else(|_| r#"{"schemaVersion":1}"#.to_string())
}

/// Optional per-clip canvas background override stored in `ranking_clips.properties_json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipBackgroundOverride {
    #[serde(default = "default_true")]
    pub inherit_global: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur_intensity: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub solid_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill_mode: Option<String>,
}

impl Default for ClipBackgroundOverride {
    fn default() -> Self {
        Self {
            inherit_global: true,
            mode: None,
            blur_intensity: None,
            solid_color: None,
            fill_mode: None,
        }
    }
}

impl ClipBackgroundOverride {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref mode) = self.mode
            && !ALLOWED_BACKGROUND_MODES.contains(&mode.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported background_override.mode '{mode}'"
            )));
        }
        if let Some(blur_intensity) = self.blur_intensity
            && !(0..=100).contains(&blur_intensity)
        {
            return Err(AppError::Validation(format!(
                "background_override.blur_intensity must be between 0 and 100 (got {blur_intensity})"
            )));
        }
        if let Some(ref color) = self.solid_color {
            validate_hex_color("background_override.solid_color", color)?;
        }
        if let Some(ref fill_mode) = self.fill_mode
            && !ALLOWED_BACKGROUND_FILL_MODES.contains(&fill_mode.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported background_override.fill_mode '{fill_mode}'"
            )));
        }
        Ok(())
    }
}

/// Optional per-clip Ranking Number Panel geometry override, strictly separated from
/// individual number typography (`color`, `size_percent`, `bold`, `stroke`).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankNumberPanelOverride {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub x_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub y_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height_percent: Option<i32>,
}

impl RankNumberPanelOverride {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(x) = self.x_percent
            && !(0..=100).contains(&x)
        {
            return Err(AppError::Validation(format!(
                "number_appearance.panel_override.x_percent must be between 0 and 100 (got {x})"
            )));
        }
        if let Some(y) = self.y_percent
            && !(0..=100).contains(&y)
        {
            return Err(AppError::Validation(format!(
                "number_appearance.panel_override.y_percent must be between 0 and 100 (got {y})"
            )));
        }
        if let Some(w) = self.width_percent
            && !(8..=100).contains(&w)
        {
            return Err(AppError::Validation(format!(
                "number_appearance.panel_override.width_percent must be between 8 and 100 (got {w})"
            )));
        }
        if let Some(h) = self.height_percent
            && !(8..=100).contains(&h)
        {
            return Err(AppError::Validation(format!(
                "number_appearance.panel_override.height_percent must be between 8 and 100 (got {h})"
            )));
        }
        Ok(())
    }
}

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

/// Independent per-slot rank badge styling & optional global inheritance/overrides (Number Appearance tab).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RankNumberAppearance {
    /// `Some(true)` = inherit global ranking number typography; `Some(false)` = use per-clip typography override;
    /// `None` = legacy JSON row (composition preserves customized values rather than silently resetting them).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inherit_global: Option<bool>,
    #[serde(default)]
    pub label_override: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    #[serde(default = "default_badge_color")]
    pub color: String,
    #[serde(default = "default_badge_size_percent")]
    pub size_percent: i32,
    #[serde(default = "default_number_x_percent")]
    pub x_percent: i32,
    #[serde(default)]
    pub y_percent: Option<i32>,
    #[serde(default = "default_true")]
    pub bold: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_enabled: Option<bool>,
    #[serde(default = "default_stroke_color")]
    pub stroke_color: String,
    #[serde(default = "default_stroke_width")]
    pub stroke_width: i32,
    /// Optional per-clip panel geometry override, strictly separate from individual number typography.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub panel_override: Option<RankNumberPanelOverride>,
}

impl Default for RankNumberAppearance {
    fn default() -> Self {
        Self {
            inherit_global: None,
            label_override: None,
            font_family: None,
            color: default_badge_color(),
            size_percent: default_badge_size_percent(),
            x_percent: default_number_x_percent(),
            y_percent: None,
            bold: true,
            stroke_enabled: None,
            stroke_color: default_stroke_color(),
            stroke_width: default_stroke_width(),
            panel_override: None,
        }
    }
}

/// Optional text-object transform (scale, uniform scale, rotation) strictly for the Clip Label.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTextTransform {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_x_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_y_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uniform_scale: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation_deg: Option<i32>,
}

impl ClipTextTransform {
    pub fn validate(&self) -> AppResult<()> {
        for (name, val) in [
            ("title_style.transform.scale_percent", self.scale_percent),
            (
                "title_style.transform.scale_x_percent",
                self.scale_x_percent,
            ),
            (
                "title_style.transform.scale_y_percent",
                self.scale_y_percent,
            ),
        ] {
            if let Some(v) = val
                && !(25..=300).contains(&v)
            {
                return Err(AppError::Validation(format!(
                    "{name} must be between 25 and 300 (got {v})"
                )));
            }
        }
        if let Some(rot) = self.rotation_deg
            && !(-180..=180).contains(&rot)
        {
            return Err(AppError::Validation(format!(
                "title_style.transform.rotation_deg must be between -180 and 180 (got {rot})"
            )));
        }
        Ok(())
    }
}

/// Optional text blend mode & opacity (strictly CSS/FFmpeg-supported modes).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTextBlend {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<i32>,
}

impl ClipTextBlend {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref mode) = self.mode
            && !ALLOWED_TEXT_BLEND_MODES.contains(&mode.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.blend.mode '{mode}'"
            )));
        }
        if let Some(opacity) = self.opacity
            && !(0..=100).contains(&opacity)
        {
            return Err(AppError::Validation(format!(
                "title_style.blend.opacity must be between 0 and 100 (got {opacity})"
            )));
        }
        Ok(())
    }
}

/// Unified text bubble / background styling shared between Bubble tab and Effects -> Background.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTextBackground {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub corner_radius_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub padding_x_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub padding_y_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset_x_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset_y_px: Option<i32>,
}

impl ClipTextBackground {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref style) = self.style
            && !ALLOWED_TEXT_BACKGROUND_STYLES.contains(&style.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.background.style '{style}'"
            )));
        }
        if let Some(ref color) = self.color {
            validate_hex_color("title_style.background.color", color)?;
        }
        if let Some(opacity) = self.opacity
            && !(0..=100).contains(&opacity)
        {
            return Err(AppError::Validation(format!(
                "title_style.background.opacity must be between 0 and 100 (got {opacity})"
            )));
        }
        if let Some(radius) = self.corner_radius_px
            && !(0..=64).contains(&radius)
        {
            return Err(AppError::Validation(format!(
                "title_style.background.corner_radius_px must be between 0 and 64 (got {radius})"
            )));
        }
        for (name, val) in [
            ("title_style.background.padding_x_px", self.padding_x_px),
            ("title_style.background.padding_y_px", self.padding_y_px),
        ] {
            if let Some(v) = val
                && !(0..=80).contains(&v)
            {
                return Err(AppError::Validation(format!(
                    "{name} must be between 0 and 80 (got {v})"
                )));
            }
        }
        for (name, val) in [
            ("title_style.background.offset_x_px", self.offset_x_px),
            ("title_style.background.offset_y_px", self.offset_y_px),
        ] {
            if let Some(v) = val
                && !(-100..=100).contains(&v)
            {
                return Err(AppError::Validation(format!(
                    "{name} must be between -100 and 100 (got {v})"
                )));
            }
        }
        Ok(())
    }
}

/// Independent text glow effect.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTextGlow {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intensity: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub range_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset_x_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset_y_px: Option<i32>,
}

impl ClipTextGlow {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref preset) = self.preset
            && !ALLOWED_TEXT_GLOW_PRESETS.contains(&preset.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.glow.preset '{preset}'"
            )));
        }
        if let Some(ref color) = self.color {
            validate_hex_color("title_style.glow.color", color)?;
        }
        if let Some(intensity) = self.intensity
            && !(0..=100).contains(&intensity)
        {
            return Err(AppError::Validation(format!(
                "title_style.glow.intensity must be between 0 and 100 (got {intensity})"
            )));
        }
        if let Some(range) = self.range_px
            && !(0..=60).contains(&range)
        {
            return Err(AppError::Validation(format!(
                "title_style.glow.range_px must be between 0 and 60 (got {range})"
            )));
        }
        for (name, val) in [
            ("title_style.glow.offset_x_px", self.offset_x_px),
            ("title_style.glow.offset_y_px", self.offset_y_px),
        ] {
            if let Some(v) = val
                && !(-40..=40).contains(&v)
            {
                return Err(AppError::Validation(format!(
                    "{name} must be between -40 and 40 (got {v})"
                )));
            }
        }
        Ok(())
    }
}

/// Independent text drop shadow effect.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTextShadow {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blur_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distance_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angle_deg: Option<i32>,
}

impl ClipTextShadow {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref color) = self.color {
            validate_hex_color("title_style.shadow.color", color)?;
        }
        if let Some(opacity) = self.opacity
            && !(0..=100).contains(&opacity)
        {
            return Err(AppError::Validation(format!(
                "title_style.shadow.opacity must be between 0 and 100 (got {opacity})"
            )));
        }
        if let Some(blur) = self.blur_px
            && !(0..=40).contains(&blur)
        {
            return Err(AppError::Validation(format!(
                "title_style.shadow.blur_px must be between 0 and 40 (got {blur})"
            )));
        }
        if let Some(dist) = self.distance_px
            && !(0..=40).contains(&dist)
        {
            return Err(AppError::Validation(format!(
                "title_style.shadow.distance_px must be between 0 and 40 (got {dist})"
            )));
        }
        if let Some(angle) = self.angle_deg
            && !(-180..=180).contains(&angle)
        {
            return Err(AppError::Validation(format!(
                "title_style.shadow.angle_deg must be between -180 and 180 (got {angle})"
            )));
        }
        Ok(())
    }
}

/// SVG-backed curved text configuration shared with Preview and future SVG export.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTextCurve {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strength_deg: Option<i32>,
}

impl ClipTextCurve {
    pub fn validate(&self) -> AppResult<()> {
        if let Some(ref style) = self.style
            && !ALLOWED_TEXT_CURVE_STYLES.contains(&style.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.curve.style '{style}'"
            )));
        }
        if let Some(strength) = self.strength_deg
            && !(-120..=120).contains(&strength)
        {
            return Err(AppError::Validation(format!(
                "title_style.curve.strength_deg must be between -120 and 120 (got {strength})"
            )));
        }
        Ok(())
    }
}

/// Optional per-clip foreground video/image transform (scale, uniform scale, rotation).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipVideoTransform {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_x_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale_y_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uniform_scale: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation_deg: Option<i32>,
}

impl ClipVideoTransform {
    pub fn validate(&self) -> AppResult<()> {
        for (name, val) in [
            ("video_transform.scale_percent", self.scale_percent),
            ("video_transform.scale_x_percent", self.scale_x_percent),
            ("video_transform.scale_y_percent", self.scale_y_percent),
        ] {
            if let Some(v) = val
                && !(25..=300).contains(&v)
            {
                return Err(AppError::Validation(format!(
                    "{name} must be between 25 and 300 (got {v})"
                )));
            }
        }
        if let Some(rot) = self.rotation_deg
            && !(-180..=180).contains(&rot)
        {
            return Err(AppError::Validation(format!(
                "video_transform.rotation_deg must be between -180 and 180 (got {rot})"
            )));
        }
        Ok(())
    }
}

/// Independent per-slot clip label typography, effects & positioning (Video Title / Clip Label tab).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipTitleStyle {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_clip_title_font_family")]
    pub font_family: String,
    #[serde(default = "default_header_alignment")]
    pub alignment: String,
    #[serde(default = "default_title_color")]
    pub color: String,
    #[serde(default = "default_title_font_size")]
    pub font_size: i32,
    #[serde(default = "default_true")]
    pub bold: bool,
    #[serde(default)]
    pub italic: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub letter_spacing_px: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_height_percent: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_enabled: Option<bool>,
    #[serde(default = "default_stroke_color")]
    pub stroke_color: String,
    #[serde(default = "default_stroke_width")]
    pub stroke_width: i32,
    #[serde(default = "default_clip_title_x_percent")]
    pub x_percent: i32,
    #[serde(default = "default_clip_title_y_percent")]
    pub y_percent: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transform: Option<ClipTextTransform>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blend: Option<ClipTextBlend>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<ClipTextBackground>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glow: Option<ClipTextGlow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shadow: Option<ClipTextShadow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub curve: Option<ClipTextCurve>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rich_text: Option<RichTextDocument>,
}

impl Default for ClipTitleStyle {
    fn default() -> Self {
        Self {
            enabled: true,
            font_family: default_clip_title_font_family(),
            alignment: default_header_alignment(),
            color: default_title_color(),
            font_size: default_title_font_size(),
            bold: true,
            italic: false,
            underline: None,
            letter_spacing_px: None,
            line_height_percent: None,
            stroke_enabled: None,
            stroke_color: default_stroke_color(),
            stroke_width: default_stroke_width(),
            x_percent: default_clip_title_x_percent(),
            y_percent: default_clip_title_y_percent(),
            preset_id: None,
            transform: None,
            blend: None,
            background: None,
            glow: None,
            shadow: None,
            curve: None,
            rich_text: None,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delay_ms: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transition_duration_ms: Option<i32>,
}

impl Default for ClipAnimationTransition {
    fn default() -> Self {
        Self {
            enter_animation: default_none_preset(),
            transition_kind: default_none_preset(),
            duration_ms: None,
            delay_ms: None,
            transition_duration_ms: None,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video_transform: Option<ClipVideoTransform>,
    #[serde(default)]
    pub number_appearance: RankNumberAppearance,
    #[serde(default)]
    pub title_style: ClipTitleStyle,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_override: Option<ClipBackgroundOverride>,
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
            video_transform: None,
            number_appearance: RankNumberAppearance::default(),
            title_style: ClipTitleStyle::default(),
            background_override: None,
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

        if let Some(ref video_transform) = self.video_transform {
            video_transform.validate()?;
        }

        if let Some(ref label) = self.number_appearance.label_override
            && (label.chars().count() > 32 || label.chars().any(char::is_control))
        {
            return Err(AppError::Validation(
                "number_appearance.label_override must be 32 chars or fewer without control characters"
                    .to_string(),
            ));
        }
        if let Some(ref font_family) = self.number_appearance.font_family
            && !ALLOWED_HEADER_FONT_FAMILIES.contains(&font_family.as_str())
        {
            return Err(AppError::Validation(format!(
                "Unsupported number_appearance.font_family '{font_family}'"
            )));
        }
        validate_hex_color("number_appearance.color", &self.number_appearance.color)?;
        if !(25..=200).contains(&self.number_appearance.size_percent) {
            return Err(AppError::Validation(format!(
                "number_appearance.size_percent must be between 25 and 200 (got {})",
                self.number_appearance.size_percent
            )));
        }
        if !(0..=100).contains(&self.number_appearance.x_percent) {
            return Err(AppError::Validation(format!(
                "number_appearance.x_percent must be between 0 and 100 (got {})",
                self.number_appearance.x_percent
            )));
        }
        if let Some(y) = self.number_appearance.y_percent
            && !(0..=100).contains(&y)
        {
            return Err(AppError::Validation(format!(
                "number_appearance.y_percent must be between 0 and 100 (got {y})"
            )));
        }
        validate_hex_color(
            "number_appearance.stroke_color",
            &self.number_appearance.stroke_color,
        )?;
        if !(0..=12).contains(&self.number_appearance.stroke_width) {
            return Err(AppError::Validation(format!(
                "number_appearance.stroke_width must be between 0 and 12 (got {})",
                self.number_appearance.stroke_width
            )));
        }
        if let Some(ref panel_override) = self.number_appearance.panel_override {
            panel_override.validate()?;
        }
        if let Some(ref bg_override) = self.background_override {
            bg_override.validate()?;
        }

        if !ALLOWED_HEADER_FONT_FAMILIES.contains(&self.title_style.font_family.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.font_family '{}'",
                self.title_style.font_family
            )));
        }
        if !ALLOWED_HEADER_ALIGNMENTS.contains(&self.title_style.alignment.as_str()) {
            return Err(AppError::Validation(format!(
                "Unsupported title_style.alignment '{}' (expected left, center, or right)",
                self.title_style.alignment
            )));
        }
        validate_hex_color("title_style.color", &self.title_style.color)?;
        if !(12..=120).contains(&self.title_style.font_size) {
            return Err(AppError::Validation(format!(
                "title_style.font_size must be between 12 and 120 (got {})",
                self.title_style.font_size
            )));
        }
        validate_hex_color("title_style.stroke_color", &self.title_style.stroke_color)?;
        if !(0..=12).contains(&self.title_style.stroke_width) {
            return Err(AppError::Validation(format!(
                "title_style.stroke_width must be between 0 and 12 (got {})",
                self.title_style.stroke_width
            )));
        }
        if !(0..=100).contains(&self.title_style.x_percent) {
            return Err(AppError::Validation(format!(
                "title_style.x_percent must be between 0 and 100 (got {})",
                self.title_style.x_percent
            )));
        }
        if !(0..=100).contains(&self.title_style.y_percent) {
            return Err(AppError::Validation(format!(
                "title_style.y_percent must be between 0 and 100 (got {})",
                self.title_style.y_percent
            )));
        }
        if let Some(spacing) = self.title_style.letter_spacing_px
            && !(-4..=24).contains(&spacing)
        {
            return Err(AppError::Validation(format!(
                "title_style.letter_spacing_px must be between -4 and 24 (got {spacing})"
            )));
        }
        if let Some(lh) = self.title_style.line_height_percent
            && !(80..=220).contains(&lh)
        {
            return Err(AppError::Validation(format!(
                "title_style.line_height_percent must be between 80 and 220 (got {lh})"
            )));
        }
        if let Some(ref preset_id) = self.title_style.preset_id
            && (preset_id.chars().count() > 48 || preset_id.chars().any(char::is_control))
        {
            return Err(AppError::Validation(
                "title_style.preset_id must be 48 chars or fewer without control characters"
                    .to_string(),
            ));
        }
        if let Some(ref transform) = self.title_style.transform {
            transform.validate()?;
        }
        if let Some(ref blend) = self.title_style.blend {
            blend.validate()?;
        }
        if let Some(ref bg) = self.title_style.background {
            bg.validate()?;
        }
        if let Some(ref glow) = self.title_style.glow {
            glow.validate()?;
        }
        if let Some(ref shadow) = self.title_style.shadow {
            shadow.validate()?;
        }
        if let Some(ref curve) = self.title_style.curve {
            curve.validate()?;
        }
        if let Some(ref rich_text) = self.title_style.rich_text {
            rich_text.validate()?;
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
        if let Some(dur) = self.animation_transition.duration_ms
            && !(100..=2000).contains(&dur)
        {
            return Err(AppError::Validation(format!(
                "animation_transition.duration_ms must be between 100 and 2000 (got {dur})"
            )));
        }
        if let Some(delay) = self.animation_transition.delay_ms
            && !(0..=2000).contains(&delay)
        {
            return Err(AppError::Validation(format!(
                "animation_transition.delay_ms must be between 0 and 2000 (got {delay})"
            )));
        }
        if let Some(tdur) = self.animation_transition.transition_duration_ms
            && !(100..=2000).contains(&tdur)
        {
            return Err(AppError::Validation(format!(
                "animation_transition.transition_duration_ms must be between 100 and 2000 (got {tdur})"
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
    r##"{"schemaVersion":1,"position":{"top":0,"right":0,"left":0,"bottom":0},"number_appearance":{"label_override":null,"color":"#F59E0B","size_percent":100,"x_percent":6,"y_percent":null,"bold":true,"stroke_color":"#000000","stroke_width":2},"title_style":{"enabled":true,"font_family":"Inter","alignment":"center","color":"#FFFFFF","font_size":28,"bold":true,"italic":false,"stroke_color":"#000000","stroke_width":2,"x_percent":50,"y_percent":78},"animation_transition":{"enter_animation":"none","transition_kind":"none"},"voiceover_volume":1.0,"sfx_gain":0.8,"is_muted":false}"##.to_string()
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

fn default_header_schema_version() -> u32 {
    RANKING_HEADER_STYLE_SCHEMA_VERSION
}

fn default_project_settings_schema_version() -> u32 {
    PROJECT_SETTINGS_SCHEMA_VERSION
}

fn default_background_mode() -> String {
    "solid".to_string()
}

fn default_blur_intensity() -> i32 {
    55
}

fn default_background_fill_mode() -> String {
    "cover".to_string()
}

fn default_panel_x_percent() -> i32 {
    4
}

fn default_panel_y_percent() -> i32 {
    18
}

fn default_panel_width_percent() -> i32 {
    26
}

fn default_panel_height_percent() -> i32 {
    56
}

fn default_panel_horizontal_align() -> String {
    "left".to_string()
}

fn default_panel_vertical_align() -> String {
    "top".to_string()
}

fn default_panel_row_spacing_px() -> i32 {
    10
}

fn default_active_highlight_color() -> String {
    "#FACC15".to_string()
}

fn default_rich_text_schema_version() -> u32 {
    RICH_TEXT_DOCUMENT_SCHEMA_VERSION
}

fn default_true() -> bool {
    true
}

fn default_header_font_family() -> String {
    "Archivo Black".to_string()
}

fn default_clip_title_font_family() -> String {
    "Inter".to_string()
}

fn default_header_bg_color() -> String {
    "#000000".to_string()
}

fn default_header_bg_opacity() -> i32 {
    75
}

fn default_header_blur_px() -> i32 {
    8
}

fn default_header_x_percent() -> i32 {
    50
}

fn default_header_y_percent() -> i32 {
    0
}

fn default_header_width_percent() -> i32 {
    100
}

fn default_header_height_percent() -> i32 {
    10
}

fn default_header_alignment() -> String {
    "center".to_string()
}

fn default_badge_color() -> String {
    "#F59E0B".to_string()
}

fn default_badge_size_percent() -> i32 {
    100
}

fn default_number_x_percent() -> i32 {
    6
}

fn default_title_color() -> String {
    "#FFFFFF".to_string()
}

fn default_title_font_size() -> i32 {
    28
}

fn default_stroke_color() -> String {
    "#000000".to_string()
}

fn default_stroke_width() -> i32 {
    2
}

fn default_clip_title_x_percent() -> i32 {
    50
}

fn default_clip_title_y_percent() -> i32 {
    78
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
