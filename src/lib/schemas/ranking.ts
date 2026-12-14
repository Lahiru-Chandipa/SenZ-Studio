import { z } from "zod";
import {
  ImportedMediaItemSchema,
  MediaAssetSchema,
  MediaKindSchema,
  RejectedLocalMediaSchema,
} from "./media";

export const RANKING_CLIP_PROPERTIES_SCHEMA_VERSION = 1 as const;
export const RANKING_HEADER_STYLE_SCHEMA_VERSION = 1 as const;
export const PROJECT_SETTINGS_SCHEMA_VERSION = 1 as const;
export const RICH_TEXT_DOCUMENT_SCHEMA_VERSION = 1 as const;

export const HEADER_ALIGNMENT_OPTIONS = ["left", "center", "right"] as const;
export type HeaderAlignment = (typeof HEADER_ALIGNMENT_OPTIONS)[number];

export const VERTICAL_ALIGNMENT_OPTIONS = ["top", "center", "bottom"] as const;
export type VerticalAlignment = (typeof VERTICAL_ALIGNMENT_OPTIONS)[number];

export const BACKGROUND_MODE_OPTIONS = ["blurred", "solid", "original"] as const;
export type BackgroundMode = (typeof BACKGROUND_MODE_OPTIONS)[number];

export const BACKGROUND_FILL_MODE_OPTIONS = ["cover", "contain", "stretch"] as const;
export type BackgroundFillMode = (typeof BACKGROUND_FILL_MODE_OPTIONS)[number];

export const ACTIVE_HIGHLIGHT_MODE_OPTIONS = ["none", "color", "glow", "pill"] as const;
export type ActiveHighlightMode = (typeof ACTIVE_HIGHLIGHT_MODE_OPTIONS)[number];

export const TEXT_BLEND_MODE_OPTIONS = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
] as const;
export type TextBlendMode = (typeof TEXT_BLEND_MODE_OPTIONS)[number];

export const TEXT_BACKGROUND_STYLE_OPTIONS = ["box", "pill", "line"] as const;
export type TextBackgroundStyle = (typeof TEXT_BACKGROUND_STYLE_OPTIONS)[number];

export const TEXT_GLOW_PRESET_OPTIONS = ["soft", "neon", "halo"] as const;
export type TextGlowPreset = (typeof TEXT_GLOW_PRESET_OPTIONS)[number];

export const TEXT_CURVE_STYLE_OPTIONS = ["arc_up", "arc_down"] as const;
export type TextCurveStyle = (typeof TEXT_CURVE_STYLE_OPTIONS)[number];

export const HEADER_FONT_FAMILY_OPTIONS = [
  "Archivo Black",
  "Inter",
  "Impact",
  "Montserrat",
  "Georgia",
  "Menlo",
] as const;
export type HeaderFontFamily = (typeof HEADER_FONT_FAMILY_OPTIONS)[number];

export const ENTER_ANIMATION_PRESETS = [
  "none",
  "fade",
  "pop",
  "slide_up",
  "slide_left",
  "bounce",
] as const;

export const TRANSITION_KIND_PRESETS = [
  "none",
  "crossfade",
  "slide_left",
  "slide_right",
  "wipe",
  "dip_black",
] as const;

const HexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex value like #FFFFFF.");

export const RichTextRunStyleSchema = z.object({
  color: HexColorSchema.optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  font_size: z.number().int().min(12).max(120).optional(),
  font_family: z.enum(HEADER_FONT_FAMILY_OPTIONS).optional(),
});
export type RichTextRunStyle = z.infer<typeof RichTextRunStyleSchema>;

export const RichTextRunSchema = z.object({
  text: z.string().refine((val) => !val.includes("\n") && !val.includes("\r") && !val.includes("\0"), {
    message: "Rich text run cannot contain raw newline or null control characters.",
  }),
  style: RichTextRunStyleSchema.optional(),
});
export type RichTextRun = z.infer<typeof RichTextRunSchema>;

export const RichTextLineSchema = z.object({
  runs: z.array(RichTextRunSchema).max(64),
});
export type RichTextLine = z.infer<typeof RichTextLineSchema>;

export const RichTextDocumentSchema = z.object({
  schemaVersion: z.literal(RICH_TEXT_DOCUMENT_SCHEMA_VERSION).default(1),
  lines: z.array(RichTextLineSchema).min(1).max(12),
});
export type RichTextDocument = z.infer<typeof RichTextDocumentSchema>;

export const ClipTextTransformSchema = z.object({
  scale_percent: z.number().int().min(25).max(300).optional(),
  scale_x_percent: z.number().int().min(25).max(300).optional(),
  scale_y_percent: z.number().int().min(25).max(300).optional(),
  uniform_scale: z.boolean().optional(),
  rotation_deg: z.number().int().min(-180).max(180).optional(),
});
export type ClipTextTransform = z.infer<typeof ClipTextTransformSchema>;

export const ClipTextBlendSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(TEXT_BLEND_MODE_OPTIONS).optional(),
  opacity: z.number().int().min(0).max(100).optional(),
});
export type ClipTextBlend = z.infer<typeof ClipTextBlendSchema>;

export const ClipTextBackgroundSchema = z.object({
  enabled: z.boolean().default(false),
  style: z.enum(TEXT_BACKGROUND_STYLE_OPTIONS).optional(),
  color: HexColorSchema.optional(),
  opacity: z.number().int().min(0).max(100).optional(),
  corner_radius_px: z.number().int().min(0).max(64).optional(),
  padding_x_px: z.number().int().min(0).max(80).optional(),
  padding_y_px: z.number().int().min(0).max(80).optional(),
  offset_x_px: z.number().int().min(-100).max(100).optional(),
  offset_y_px: z.number().int().min(-100).max(100).optional(),
});
export type ClipTextBackground = z.infer<typeof ClipTextBackgroundSchema>;

export const ClipTextGlowSchema = z.object({
  enabled: z.boolean().default(false),
  preset: z.enum(TEXT_GLOW_PRESET_OPTIONS).optional(),
  color: HexColorSchema.optional(),
  intensity: z.number().int().min(0).max(100).optional(),
  range_px: z.number().int().min(0).max(60).optional(),
  offset_x_px: z.number().int().min(-40).max(40).optional(),
  offset_y_px: z.number().int().min(-40).max(40).optional(),
});
export type ClipTextGlow = z.infer<typeof ClipTextGlowSchema>;

export const ClipTextShadowSchema = z.object({
  enabled: z.boolean().default(false),
  color: HexColorSchema.optional(),
  opacity: z.number().int().min(0).max(100).optional(),
  blur_px: z.number().int().min(0).max(40).optional(),
  distance_px: z.number().int().min(0).max(40).optional(),
  angle_deg: z.number().int().min(-180).max(180).optional(),
});
export type ClipTextShadow = z.infer<typeof ClipTextShadowSchema>;

export const ClipTextCurveSchema = z.object({
  enabled: z.boolean().default(false),
  style: z.enum(TEXT_CURVE_STYLE_OPTIONS).optional(),
  strength_deg: z.number().int().min(-120).max(120).optional(),
});
export type ClipTextCurve = z.infer<typeof ClipTextCurveSchema>;

export const RankingHeaderStyleSchema = z.object({
  schemaVersion: z.literal(RANKING_HEADER_STYLE_SCHEMA_VERSION).default(1),
  enabled: z.boolean().default(true),
  font_family: z.enum(HEADER_FONT_FAMILY_OPTIONS).default("Archivo Black"),
  background_color: HexColorSchema.default("#000000"),
  background_opacity: z.number().int().min(0).max(100).default(75),
  blur_px: z.number().int().min(0).max(32).default(8),
  x_percent: z.number().int().min(0).max(100).default(50),
  y_percent: z.number().int().min(0).max(100).default(0),
  width_percent: z.number().int().min(20).max(100).default(100),
  height_percent: z.number().int().min(5).max(40).default(10),
  corner_radius_px: z.number().int().min(0).max(32).default(0),
  alignment: z.enum(HEADER_ALIGNMENT_OPTIONS).default("center"),
  font_size: z.number().int().min(14).max(96).default(28),
  bold: z.boolean().default(true),
  italic: z.boolean().default(false),
  underline: z.boolean().optional(),
  letter_spacing_px: z.number().int().min(-4).max(24).optional(),
  line_height_percent: z.number().int().min(80).max(220).optional(),
  text_color: HexColorSchema.default("#FFFFFF"),
  stroke_enabled: z.boolean().optional(),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
  preset_id: z.string().max(48).nullable().optional(),
  transform: ClipTextTransformSchema.nullable().optional(),
  blend: ClipTextBlendSchema.nullable().optional(),
  background: ClipTextBackgroundSchema.nullable().optional(),
  glow: ClipTextGlowSchema.nullable().optional(),
  shadow: ClipTextShadowSchema.nullable().optional(),
  curve: ClipTextCurveSchema.nullable().optional(),
  rich_text: RichTextDocumentSchema.nullable().optional(),
});
export type RankingHeaderStyle = z.infer<typeof RankingHeaderStyleSchema>;

export const DEFAULT_RANKING_HEADER_STYLE: RankingHeaderStyle =
  RankingHeaderStyleSchema.parse({});

/**
 * Global canvas background settings persisted in `project_config.settings_json`.
 * The canonical global solid color lives strictly in `project_config.background_color`
 * (and synced `ranking_configs.background_color`) to guarantee a single source of truth.
 */
export const CanvasBackgroundSettingsSchema = z.object({
  mode: z.enum(BACKGROUND_MODE_OPTIONS).default("solid"),
  blur_intensity: z.number().int().min(0).max(100).default(55),
  fill_mode: z.enum(BACKGROUND_FILL_MODE_OPTIONS).default("cover"),
});
export type CanvasBackgroundSettings = z.infer<typeof CanvasBackgroundSettingsSchema>;

export const RankingNumberPanelLayoutSchema = z.object({
  x_percent: z.number().int().min(0).max(100).default(4),
  y_percent: z.number().int().min(0).max(100).default(18),
  width_percent: z.number().int().min(8).max(100).default(26),
  height_percent: z.number().int().min(8).max(100).default(56),
  horizontal_align: z.enum(HEADER_ALIGNMENT_OPTIONS).default("left"),
  vertical_align: z.enum(VERTICAL_ALIGNMENT_OPTIONS).default("top"),
  row_spacing_px: z.number().int().min(0).max(48).default(10),
  proportional_scale: z.boolean().default(false),
});
export type RankingNumberPanelLayout = z.infer<typeof RankingNumberPanelLayoutSchema>;

export const RankingNumberGlobalSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  font_family: z.enum(HEADER_FONT_FAMILY_OPTIONS).default("Archivo Black"),
  size_percent: z.number().int().min(25).max(200).default(100),
  color: HexColorSchema.default("#F59E0B"),
  bold: z.boolean().default(true),
  stroke_enabled: z.boolean().default(true),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
  panel: RankingNumberPanelLayoutSchema.default({
    x_percent: 4,
    y_percent: 18,
    width_percent: 26,
    height_percent: 56,
    horizontal_align: "left",
    vertical_align: "top",
    row_spacing_px: 10,
    proportional_scale: false,
  }),
  active_highlight_mode: z.enum(ACTIVE_HIGHLIGHT_MODE_OPTIONS).default("none"),
  active_highlight_color: HexColorSchema.default("#FACC15"),
});
export type RankingNumberGlobalSettings = z.infer<typeof RankingNumberGlobalSettingsSchema>;

export const ProjectSettingsSchema = z.object({
  schemaVersion: z.literal(PROJECT_SETTINGS_SCHEMA_VERSION).default(1),
  canvas_background: CanvasBackgroundSettingsSchema.default({
    mode: "solid",
    blur_intensity: 55,
    fill_mode: "cover",
  }),
  ranking_numbers: RankingNumberGlobalSettingsSchema.default({
    enabled: true,
    font_family: "Archivo Black",
    size_percent: 100,
    color: "#F59E0B",
    bold: true,
    stroke_enabled: true,
    stroke_color: "#000000",
    stroke_width: 2,
    panel: {
      x_percent: 4,
      y_percent: 18,
      width_percent: 26,
      height_percent: 56,
      horizontal_align: "left",
      vertical_align: "top",
      row_spacing_px: 10,
      proportional_scale: false,
    },
    active_highlight_mode: "none",
    active_highlight_color: "#FACC15",
  }),
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = ProjectSettingsSchema.parse({});

export const ClipBackgroundOverrideSchema = z.object({
  inherit_global: z.boolean().default(true),
  mode: z.enum(BACKGROUND_MODE_OPTIONS).optional(),
  blur_intensity: z.number().int().min(0).max(100).optional(),
  solid_color: HexColorSchema.optional(),
  fill_mode: z.enum(BACKGROUND_FILL_MODE_OPTIONS).optional(),
});
export type ClipBackgroundOverride = z.infer<typeof ClipBackgroundOverrideSchema>;

export const RankNumberPanelOverrideSchema = z.object({
  x_percent: z.number().int().min(0).max(100).optional(),
  y_percent: z.number().int().min(0).max(100).optional(),
  width_percent: z.number().int().min(8).max(100).optional(),
  height_percent: z.number().int().min(8).max(100).optional(),
});
export type RankNumberPanelOverride = z.infer<typeof RankNumberPanelOverrideSchema>;

export const ClipPositionOffsetsSchema = z.object({
  top: z.number().int().min(-100).max(100).default(0),
  right: z.number().int().min(-100).max(100).default(0),
  left: z.number().int().min(-100).max(100).default(0),
  bottom: z.number().int().min(-100).max(100).default(0),
});
export type ClipPositionOffsets = z.infer<typeof ClipPositionOffsetsSchema>;

export const RankNumberAppearanceSchema = z.object({
  inherit_global: z.boolean().optional(),
  label_override: z.string().max(32).nullable().default(null),
  font_family: z.enum(HEADER_FONT_FAMILY_OPTIONS).optional(),
  color: HexColorSchema.default("#F59E0B"),
  size_percent: z.number().int().min(25).max(200).default(100),
  x_percent: z.number().int().min(0).max(100).default(6),
  y_percent: z.number().int().min(0).max(100).nullable().default(null),
  bold: z.boolean().default(true),
  stroke_enabled: z.boolean().optional(),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
  panel_override: RankNumberPanelOverrideSchema.nullable().optional(),
});
export type RankNumberAppearance = z.infer<typeof RankNumberAppearanceSchema>;

export const ClipVideoTransformSchema = z.object({
  scale_percent: z.number().int().min(25).max(300).optional(),
  scale_x_percent: z.number().int().min(25).max(300).optional(),
  scale_y_percent: z.number().int().min(25).max(300).optional(),
  uniform_scale: z.boolean().optional(),
  rotation_deg: z.number().int().min(-180).max(180).optional(),
});
export type ClipVideoTransform = z.infer<typeof ClipVideoTransformSchema>;

export const ClipTitleStyleSchema = z.object({
  enabled: z.boolean().default(true),
  font_family: z.enum(HEADER_FONT_FAMILY_OPTIONS).default("Inter"),
  alignment: z.enum(HEADER_ALIGNMENT_OPTIONS).default("center"),
  color: HexColorSchema.default("#FFFFFF"),
  font_size: z.number().int().min(12).max(120).default(28),
  bold: z.boolean().default(true),
  italic: z.boolean().default(false),
  underline: z.boolean().optional(),
  letter_spacing_px: z.number().int().min(-4).max(24).optional(),
  line_height_percent: z.number().int().min(80).max(220).optional(),
  stroke_enabled: z.boolean().optional(),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
  x_percent: z.number().int().min(0).max(100).default(50),
  y_percent: z.number().int().min(0).max(100).default(78),
  preset_id: z.string().max(48).nullable().optional(),
  transform: ClipTextTransformSchema.nullable().optional(),
  blend: ClipTextBlendSchema.nullable().optional(),
  background: ClipTextBackgroundSchema.nullable().optional(),
  glow: ClipTextGlowSchema.nullable().optional(),
  shadow: ClipTextShadowSchema.nullable().optional(),
  curve: ClipTextCurveSchema.nullable().optional(),
  rich_text: RichTextDocumentSchema.nullable().optional(),
});
export type ClipTitleStyle = z.infer<typeof ClipTitleStyleSchema>;

export const ClipAnimationTransitionSchema = z.object({
  enter_animation: z.enum(ENTER_ANIMATION_PRESETS).default("none"),
  transition_kind: z.enum(TRANSITION_KIND_PRESETS).default("none"),
  duration_ms: z.number().int().min(100).max(2000).optional(),
  delay_ms: z.number().int().min(0).max(2000).optional(),
  transition_duration_ms: z.number().int().min(100).max(2000).optional(),
});
export type ClipAnimationTransition = z.infer<typeof ClipAnimationTransitionSchema>;

export const RankingClipPropertiesSchema = z.object({
  schemaVersion: z.literal(RANKING_CLIP_PROPERTIES_SCHEMA_VERSION).default(1),
  position: ClipPositionOffsetsSchema.default({ top: 0, right: 0, left: 0, bottom: 0 }),
  video_transform: ClipVideoTransformSchema.nullable().optional(),
  number_appearance: RankNumberAppearanceSchema.default({
    label_override: null,
    color: "#F59E0B",
    size_percent: 100,
    x_percent: 6,
    y_percent: null,
    bold: true,
    stroke_color: "#000000",
    stroke_width: 2,
  }),
  title_style: ClipTitleStyleSchema.default({
    enabled: true,
    font_family: "Inter",
    alignment: "center",
    color: "#FFFFFF",
    font_size: 28,
    bold: true,
    italic: false,
    stroke_color: "#000000",
    stroke_width: 2,
    x_percent: 50,
    y_percent: 78,
  }),
  background_override: ClipBackgroundOverrideSchema.nullable().optional(),
  animation_transition: ClipAnimationTransitionSchema.default({
    enter_animation: "none",
    transition_kind: "none",
  }),
  voiceover_volume: z.number().finite().min(0).max(2).default(1.0),
  sfx_gain: z.number().finite().min(0).max(2).default(0.8),
  is_muted: z.boolean().default(false),
});
export type RankingClipProperties = z.infer<typeof RankingClipPropertiesSchema>;

export const DEFAULT_RANKING_CLIP_PROPERTIES: RankingClipProperties =
  RankingClipPropertiesSchema.parse({});

export const RankingClipSchema = z.object({
  id: z.string().min(1),
  ranking_config_id: z.string().min(1),
  rank_number: z.number().int().positive(),
  playback_order: z.number().int().nonnegative(),
  media_asset_id: z.string().min(1).nullable(),
  start_us: z.number().int().nonnegative(),
  end_us: z.number().int().nonnegative(),
  volume: z.number().finite().min(0).max(1),
  title_text: z.string(),
  properties_json: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type RankingClip = z.infer<typeof RankingClipSchema>;

export const AssignMediaToRankingClipInputSchema = z.object({
  clip_id: z.string().trim().min(1, "Ranking slot ID cannot be empty."),
  media_asset_id: z.string().trim().min(1, "Media asset ID cannot be empty.").nullable(),
});
export type AssignMediaToRankingClipInput = z.infer<
  typeof AssignMediaToRankingClipInputSchema
>;

export const ImportAndAssignSlotInputSchema = z.object({
  clip_id: z.string().trim().min(1, "Ranking slot ID cannot be empty."),
  allowed_kinds: z.array(MediaKindSchema).min(1).optional(),
});
export type ImportAndAssignSlotInput = z.infer<typeof ImportAndAssignSlotInputSchema>;

export const ImportAndAssignSlotOutcomeSchema = z.object({
  cancelled: z.boolean(),
  imported: z.array(ImportedMediaItemSchema),
  rejected: z.array(RejectedLocalMediaSchema),
  updated_clip: RankingClipSchema.nullable(),
});
export type ImportAndAssignSlotOutcome = z.infer<typeof ImportAndAssignSlotOutcomeSchema>;

export const UpdateRankingClipInputSchema = z
  .object({
    clip_id: z.string().trim().min(1, "Ranking slot ID cannot be empty."),
    start_us: z.number().int().nonnegative("start_us must be >= 0.").optional(),
    end_us: z.number().int().nonnegative("end_us must be >= 0.").optional(),
    volume: z
      .number()
      .finite()
      .min(0, "Volume must be between 0.0 and 1.0.")
      .max(1, "Volume must be between 0.0 and 1.0.")
      .optional(),
    title_text: z.string().max(200, "Clip title must be 200 characters or fewer.").optional(),
    properties: RankingClipPropertiesSchema.optional(),
  })
  .refine(
    (data) =>
      data.start_us === undefined ||
      data.end_us === undefined ||
      data.end_us >= data.start_us,
    {
      message: "end_us must be greater than or equal to start_us.",
      path: ["end_us"],
    },
  );
export type UpdateRankingClipInput = z.infer<typeof UpdateRankingClipInputSchema>;

export const ReorderRankingClipsInputSchema = z.object({
  ordered_clip_ids: z
    .array(z.string().trim().min(1, "Ranking slot ID cannot be empty."))
    .min(1, "ordered_clip_ids must contain at least one ranking slot ID."),
  update_rank_numbers: z.boolean().optional(),
});
export type ReorderRankingClipsInput = z.infer<typeof ReorderRankingClipsInputSchema>;

export const RemoveProjectMediaAssetInputSchema = z.object({
  asset_id: z.string().trim().min(1, "Media asset ID cannot be empty."),
  unassign_ranking_slots: z.boolean().default(false),
});
export type RemoveProjectMediaAssetInput = z.infer<typeof RemoveProjectMediaAssetInputSchema>;

export const RemoveAllProjectMediaInputSchema = z.object({
  unassign_ranking_slots: z.boolean().default(false),
});
export type RemoveAllProjectMediaInput = z.infer<typeof RemoveAllProjectMediaInputSchema>;

export const RemoveProjectMediaOutcomeSchema = z.object({
  removed_asset_ids: z.array(z.string().min(1)),
  affected_clip_ids: z.array(z.string().min(1)),
  media_assets: z.array(MediaAssetSchema),
  ranking_clips: z.array(RankingClipSchema),
});
export type RemoveProjectMediaOutcome = z.infer<typeof RemoveProjectMediaOutcomeSchema>;

/**
 * Parses and validates a project's `project_config.settings_json`, falling back cleanly
 * to `DEFAULT_PROJECT_SETTINGS` when encountering legacy `{"schemaVersion":1}` or `{}` JSON.
 */
export function parseProjectSettings(rawJson: string): ProjectSettings {
  try {
    const parsedJson: unknown = JSON.parse(rawJson);
    const result = ProjectSettingsSchema.safeParse(parsedJson);
    if (result.success) {
      return result.data;
    }
    return DEFAULT_PROJECT_SETTINGS;
  } catch {
    return DEFAULT_PROJECT_SETTINGS;
  }
}

/**
 * Parses and validates a project's `ranking_configs.title_style_json`, falling back cleanly
 * to `DEFAULT_RANKING_HEADER_STYLE` when encountering legacy `{"schemaVersion":1}` or empty JSON.
 */
export function parseRankingHeaderStyle(rawJson: string): RankingHeaderStyle {
  try {
    const parsedJson: unknown = JSON.parse(rawJson);
    const result = RankingHeaderStyleSchema.safeParse(parsedJson);
    if (result.success) {
      return result.data;
    }
    return DEFAULT_RANKING_HEADER_STYLE;
  } catch {
    return DEFAULT_RANKING_HEADER_STYLE;
  }
}

/**
 * Parses and validates a slot's `properties_json` string, falling back cleanly
 * to `DEFAULT_RANKING_CLIP_PROPERTIES` when encountering legacy/empty JSON.
 */
export function parseRankingClipProperties(rawJson: string): RankingClipProperties {
  try {
    const parsedJson: unknown = JSON.parse(rawJson);
    const result = RankingClipPropertiesSchema.safeParse(parsedJson);
    if (result.success) {
      return result.data;
    }
    return DEFAULT_RANKING_CLIP_PROPERTIES;
  } catch {
    return DEFAULT_RANKING_CLIP_PROPERTIES;
  }
}
