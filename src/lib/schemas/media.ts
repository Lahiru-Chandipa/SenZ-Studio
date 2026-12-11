import { z } from "zod";
import { RationalFpsSchema, formatFpsLabel } from "./time";

export const MediaKindSchema = z.enum(["video", "image", "audio"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

export const MediaFormatSchema = z.enum([
  "mp4",
  "mov",
  "mkv",
  "webm",
  "png",
  "jpeg",
  "webp",
  "mp3",
  "wav",
  "aac",
  "m4a",
  "flac",
]);
export type MediaFormat = z.infer<typeof MediaFormatSchema>;

export const ProbedMediaMetadataSchema = z.object({
  kind: MediaKindSchema,
  format_name: z.string().min(1),
  file_size_bytes: z.number().int().positive(),
  duration_us: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  fps: RationalFpsSchema.nullable(),
  video_codec: z.string().nullable(),
  audio_codec: z.string().nullable(),
  has_audio: z.boolean(),
  audio_sample_rate: z.number().int().positive().nullable(),
  audio_channels: z.number().int().positive().nullable(),
  bit_rate: z.number().int().positive().nullable(),
});
export type ProbedMediaMetadata = z.infer<typeof ProbedMediaMetadataSchema>;

export const ValidatedLocalMediaSchema = z.object({
  canonical_path: z.string().min(1),
  display_name: z.string().min(1),
  kind: MediaKindSchema,
  format: MediaFormatSchema,
  extension: z.string().min(1),
  file_size_bytes: z.number().int().positive(),
  signature_verified: z.boolean(),
  metadata: ProbedMediaMetadataSchema.nullable(),
});
export type ValidatedLocalMedia = z.infer<typeof ValidatedLocalMediaSchema>;

export const RejectedLocalMediaSchema = z.object({
  display_name: z.string().min(1),
  code: z.string().min(1),
  message: z.string().min(1),
});
export type RejectedLocalMedia = z.infer<typeof RejectedLocalMediaSchema>;

export const LocalMediaBatchResultSchema = z.object({
  accepted: z.array(ValidatedLocalMediaSchema),
  rejected: z.array(RejectedLocalMediaSchema),
});
export type LocalMediaBatchResult = z.infer<typeof LocalMediaBatchResultSchema>;

export const PickLocalMediaResultSchema = z.object({
  cancelled: z.boolean(),
  accepted: z.array(ValidatedLocalMediaSchema),
  rejected: z.array(RejectedLocalMediaSchema),
});
export type PickLocalMediaResult = z.infer<typeof PickLocalMediaResultSchema>;

export const PickLocalMediaInputSchema = z.object({
  multiple: z.boolean().optional(),
  allowed_kinds: z.array(MediaKindSchema).min(1).optional(),
});
export type PickLocalMediaInput = z.infer<typeof PickLocalMediaInputSchema>;

export const MediaAssetSchema = z.object({
  id: z.string().min(1),
  kind: MediaKindSchema,
  display_name: z.string().min(1),
  storage_mode: z.enum(["external", "project_local", "url_downloaded"]),
  source_type: z.enum(["local_file", "url"]),
  source_url: z.string().nullable(),
  source_provider: z.string().nullable(),
  file_path: z.string().min(1),
  file_size_bytes: z.number().int().nonnegative(),
  content_hash: z.string().min(1),
  duration_us: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  fps_num: z.number().int().positive().nullable(),
  fps_den: z.number().int().positive().nullable(),
  has_audio: z.boolean(),
  codec_name: z.string().nullable(),
  thumbnail_path: z.string().nullable(),
  waveform_path: z.string().nullable(),
  proxy_path: z.string().nullable(),
  is_missing: z.boolean(),
  imported_at: z.string(),
});
export type MediaAsset = z.infer<typeof MediaAssetSchema>;

export const ImportedMediaItemSchema = z.object({
  asset: MediaAssetSchema,
  deduplicated: z.boolean(),
  import_job_id: z.string().min(1),
});
export type ImportedMediaItem = z.infer<typeof ImportedMediaItemSchema>;

export const LocalMediaImportOutcomeSchema = z.object({
  cancelled: z.boolean(),
  imported: z.array(ImportedMediaItemSchema),
  rejected: z.array(RejectedLocalMediaSchema),
});
export type LocalMediaImportOutcome = z.infer<typeof LocalMediaImportOutcomeSchema>;

export const ImportLocalMediaInputSchema = z.object({
  multiple: z.boolean().optional(),
  allowed_kinds: z.array(MediaKindSchema).min(1).optional(),
  paths: z.array(z.string().min(1)).min(1).optional(),
});
export type ImportLocalMediaInput = z.infer<typeof ImportLocalMediaInputSchema>;

const FORMAT_LABELS: Record<MediaFormat, string> = {
  mp4: "MP4",
  mov: "MOV",
  mkv: "MKV",
  webm: "WebM",
  png: "PNG",
  jpeg: "JPEG",
  webp: "WebP",
  mp3: "MP3",
  wav: "WAV",
  aac: "AAC",
  m4a: "M4A",
  flac: "FLAC",
};

const KIND_LABELS: Record<MediaKind, string> = {
  video: "Video",
  image: "Image",
  audio: "Audio",
};

export function formatMediaFormatLabel(format: MediaFormat): string {
  return FORMAT_LABELS[format];
}

export function formatMediaKindLabel(kind: MediaKind): string {
  return KIND_LABELS[kind];
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kib = bytes / 1024;
  if (kib < 1024) {
    return `${kib.toFixed(1)} KB`;
  }
  const mib = kib / 1024;
  if (mib < 1024) {
    return `${mib.toFixed(1)} MB`;
  }
  return `${(mib / 1024).toFixed(2)} GB`;
}

/** Formats integer microseconds into compact seconds (e.g. `7.0s`) for clip controls. */
export function formatDurationSecondsUs(durationUs: number): string {
  const safeUs = Math.max(0, durationUs);
  const tenths = Math.round(safeUs / 100_000);
  const wholeSecs = Math.floor(tenths / 10);
  const remTenths = tenths % 10;
  return `${wholeSecs}.${remTenths}s`;
}

/** Formats integer microseconds into MM:SS display for the compact clip monitor. */
export function formatTimecodeUs(durationUs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationUs / 1_000_000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/** Builds a concise, human-readable summary of probed stream metadata. */
export function formatProbedMetadataSummary(media: ValidatedLocalMedia): string {
  const parts: string[] = [
    formatMediaKindLabel(media.kind),
    formatMediaFormatLabel(media.format),
  ];

  const meta = media.metadata;
  if (meta) {
    if (meta.width !== null && meta.height !== null) {
      parts.push(`${meta.width}×${meta.height}`);
    }
    if (meta.duration_us !== null) {
      parts.push(formatDurationSecondsUs(meta.duration_us));
    }
    if (meta.fps !== null) {
      parts.push(formatFpsLabel(meta.fps));
    }
    if (meta.kind === "video" && meta.video_codec) {
      parts.push(meta.video_codec.toUpperCase());
    }
    if (meta.kind === "audio" && meta.audio_codec) {
      parts.push(meta.audio_codec.toUpperCase());
    }
    if (meta.kind === "audio" && meta.audio_sample_rate !== null) {
      parts.push(`${(meta.audio_sample_rate / 1000).toFixed(1).replace(/\.0$/, "")} kHz`);
    }
    if (meta.kind === "audio" && meta.audio_channels !== null) {
      parts.push(`${meta.audio_channels}ch`);
    }
  }

  parts.push(formatFileSize(media.file_size_bytes));
  return parts.join(" · ");
}

/** Builds a concise, human-readable summary for a persisted `MediaAsset` row from `project.db`. */
export function formatMediaAssetSummary(asset: MediaAsset): string {
  const parts: string[] = [formatMediaKindLabel(asset.kind)];

  if (asset.width !== null && asset.height !== null) {
    parts.push(`${asset.width}×${asset.height}`);
  }
  if (asset.duration_us !== null) {
    parts.push(formatDurationSecondsUs(asset.duration_us));
  }
  if (asset.fps_num !== null && asset.fps_den !== null) {
    parts.push(formatFpsLabel({ num: asset.fps_num, den: asset.fps_den }));
  }
  if (asset.codec_name) {
    parts.push(asset.codec_name.toUpperCase());
  }
  parts.push(formatFileSize(asset.file_size_bytes));
  return parts.join(" · ");
}
