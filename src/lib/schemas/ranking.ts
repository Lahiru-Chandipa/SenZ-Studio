import { z } from "zod";
import {
  ImportedMediaItemSchema,
  MediaAssetSchema,
  MediaKindSchema,
  RejectedLocalMediaSchema,
} from "./media";

export const RANKING_CLIP_PROPERTIES_SCHEMA_VERSION = 1 as const;
export const RANKING_HEADER_STYLE_SCHEMA_VERSION = 1 as const;

export const HEADER_ALIGNMENT_OPTIONS = ["left", "center", "right"] as const;
export type HeaderAlignment = (typeof HEADER_ALIGNMENT_OPTIONS)[number];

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

export const RankingHeaderStyleSchema = z.object({
  schemaVersion: z.literal(RANKING_HEADER_STYLE_SCHEMA_VERSION).default(1),
  enabled: z.boolean().default(true),
  background_color: HexColorSchema.default("#000000"),
  background_opacity: z.number().int().min(0).max(100).default(75),
  blur_px: z.number().int().min(0).max(32).default(8),
  width_percent: z.number().int().min(20).max(100).default(92),
  alignment: z.enum(HEADER_ALIGNMENT_OPTIONS).default("center"),
  font_size: z.number().int().min(14).max(96).default(28),
  bold: z.boolean().default(true),
  italic: z.boolean().default(false),
  text_color: HexColorSchema.default("#FFFFFF"),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
});
export type RankingHeaderStyle = z.infer<typeof RankingHeaderStyleSchema>;

export const DEFAULT_RANKING_HEADER_STYLE: RankingHeaderStyle =
  RankingHeaderStyleSchema.parse({});

export const ClipPositionOffsetsSchema = z.object({
  top: z.number().int().min(-100).max(100).default(0),
  right: z.number().int().min(-100).max(100).default(0),
  left: z.number().int().min(-100).max(100).default(0),
  bottom: z.number().int().min(-100).max(100).default(0),
});
export type ClipPositionOffsets = z.infer<typeof ClipPositionOffsetsSchema>;

export const RankNumberAppearanceSchema = z.object({
  label_override: z.string().max(32).nullable().default(null),
  color: HexColorSchema.default("#F59E0B"),
  size_percent: z.number().int().min(25).max(200).default(100),
  x_percent: z.number().int().min(0).max(100).default(6),
  y_percent: z.number().int().min(0).max(100).nullable().default(null),
  bold: z.boolean().default(true),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
});
export type RankNumberAppearance = z.infer<typeof RankNumberAppearanceSchema>;

export const ClipTitleStyleSchema = z.object({
  color: HexColorSchema.default("#FFFFFF"),
  font_size: z.number().int().min(12).max(120).default(28),
  bold: z.boolean().default(true),
  stroke_color: HexColorSchema.default("#000000"),
  stroke_width: z.number().int().min(0).max(12).default(2),
  x_percent: z.number().int().min(0).max(100).default(50),
  y_percent: z.number().int().min(0).max(100).default(78),
});
export type ClipTitleStyle = z.infer<typeof ClipTitleStyleSchema>;

export const ClipAnimationTransitionSchema = z.object({
  enter_animation: z.enum(ENTER_ANIMATION_PRESETS).default("none"),
  transition_kind: z.enum(TRANSITION_KIND_PRESETS).default("none"),
});
export type ClipAnimationTransition = z.infer<typeof ClipAnimationTransitionSchema>;

export const RankingClipPropertiesSchema = z.object({
  schemaVersion: z.literal(RANKING_CLIP_PROPERTIES_SCHEMA_VERSION).default(1),
  position: ClipPositionOffsetsSchema.default({ top: 0, right: 0, left: 0, bottom: 0 }),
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
    color: "#FFFFFF",
    font_size: 28,
    bold: true,
    stroke_color: "#000000",
    stroke_width: 2,
    x_percent: 50,
    y_percent: 78,
  }),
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
