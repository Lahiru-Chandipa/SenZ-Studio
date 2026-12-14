import { z } from "zod";
import { MediaAssetSchema } from "./media";
import {
  ProjectSettingsSchema,
  RankingClipPropertiesSchema,
  RankingClipSchema,
  RankingHeaderStyleSchema,
} from "./ranking";
import {
  RationalFpsSchema,
  formatAspectLabel,
  formatFpsLabel,
  type RationalFps,
} from "./time";

export { RationalFpsSchema, formatAspectLabel, formatFpsLabel, type RationalFps };

export const AppErrorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.string().optional(),
  retryable: z.boolean(),
});

export type AppErrorPayload = z.infer<typeof AppErrorPayloadSchema>;

export const ProjectRegistryEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  project_dir: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: RationalFpsSchema,
  duration_us: z.number().int().nonnegative(),
  preview_thumb_path: z.string().nullable(),
  last_opened_at: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type ProjectRegistryEntry = z.infer<typeof ProjectRegistryEntrySchema>;

export const ProjectConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: RationalFpsSchema,
  background_color: z.string(),
  settings_json: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

export const RankingConfigSchema = z.object({
  id: z.string().min(1),
  project_id: z.string().min(1),
  title_text: z.string(),
  title_style_json: z.string(),
  video_height_percent: z.number().int().min(10).max(100),
  background_color: z.string(),
  enable_caption: z.boolean(),
  custom_playback_order: z.boolean(),
  playback_mode: z.enum(["manual", "shuffle"]),
  updated_at: z.string(),
});

export type RankingConfig = z.infer<typeof RankingConfigSchema>;

export const ProjectDetailsSchema = z.object({
  summary: ProjectRegistryEntrySchema,
  config: ProjectConfigSchema,
  ranking_config: RankingConfigSchema,
  ranking_clips: z.array(RankingClipSchema).default([]),
  media_assets: z.array(MediaAssetSchema).default([]),
  schema_version: z.number().int().positive(),
});

export type ProjectDetails = z.infer<typeof ProjectDetailsSchema>;

export const CreateProjectInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Project name cannot be empty.")
    .max(100, "Project name must be 100 characters or fewer."),
  folder_slug: z
    .string()
    .trim()
    .min(1, "Folder slug cannot be empty when specified.")
    .max(64, "Folder slug must be 64 characters or fewer.")
    .regex(/^[a-zA-Z0-9_-]+$/, "Folder slug may only contain letters, numbers, hyphens, and underscores.")
    .optional(),
  width: z.number().int().min(160).max(7680).optional(),
  height: z.number().int().min(160).max(7680).optional(),
  fps_num: z.number().int().positive().optional(),
  fps_den: z.number().int().positive().optional(),
  background_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Background color must be a 6-digit hex value like #2B2A2A.")
    .optional(),
});

export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const SaveProjectDraftInputSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  ranking_title: z.string().max(200).optional(),
  title_style: RankingHeaderStyleSchema.optional(),
  project_settings: ProjectSettingsSchema.optional(),
  video_height_percent: z.number().int().min(10).max(100).optional(),
  background_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Background color must be a 6-digit hex value like #2B2A2A.")
    .optional(),
  enable_caption: z.boolean().optional(),
  custom_playback_order: z.boolean().optional(),
  playback_mode: z.enum(["manual", "shuffle"]).optional(),
});

export type SaveProjectDraftInput = z.infer<typeof SaveProjectDraftInputSchema>;

export const DraftMediaSourceInputSchema = z.object({
  temp_id: z.string().trim().min(1),
  file_path: z.string().trim().min(1),
});
export type DraftMediaSourceInput = z.infer<typeof DraftMediaSourceInputSchema>;

export const DraftRankingClipInputSchema = z
  .object({
    rank_number: z.number().int().positive(),
    playback_order: z.number().int().nonnegative(),
    temp_media_id: z.string().trim().min(1).nullable(),
    start_us: z.number().int().nonnegative(),
    end_us: z.number().int().nonnegative(),
    volume: z.number().finite().min(0).max(1),
    title_text: z.string().max(200),
    properties: RankingClipPropertiesSchema,
  })
  .refine((clip) => clip.end_us >= clip.start_us, {
    message: "Clip end_us must be >= start_us.",
    path: ["end_us"],
  });
export type DraftRankingClipInput = z.infer<typeof DraftRankingClipInputSchema>;

export const CreateProjectFromDraftInputSchema = z.object({
  project: CreateProjectInputSchema,
  ranking: SaveProjectDraftInputSchema,
  media_sources: z.array(DraftMediaSourceInputSchema),
  ranking_clips: z.array(DraftRankingClipInputSchema),
});
export type CreateProjectFromDraftInput = z.infer<typeof CreateProjectFromDraftInputSchema>;

export interface CanvasPreset {
  id: "vertical" | "horizontal" | "square";
  label: string;
  aspect: string;
  width: number;
  height: number;
}

export const PROJECT_CANVAS_PRESETS: readonly CanvasPreset[] = [
  { id: "vertical", label: "Vertical (Shorts / Reels)", aspect: "9:16", width: 1080, height: 1920 },
  { id: "horizontal", label: "Horizontal (YouTube)", aspect: "16:9", width: 1920, height: 1080 },
  { id: "square", label: "Square (Feed)", aspect: "1:1", width: 1080, height: 1080 },
];
