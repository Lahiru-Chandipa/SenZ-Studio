import { z } from "zod";
import { MediaFormatSchema, MediaKindSchema } from "./media";

/**
 * Matches only opaque Rust-issued `senzmedia://localhost/<64-lowercase-hex>` URLs.
 * Prevents raw filesystem paths or arbitrary schemes from ever crossing the playback boundary.
 */
export const OPAQUE_PLAYBACK_URL_RE = /^senzmedia:\/\/localhost\/[0-9a-f]{64}$/;
export const OPAQUE_GRANT_ID_RE = /^[0-9a-f]{64}$/;

export const PlaybackScopeKindSchema = z.enum(["temporary_draft", "project"]);
export type PlaybackScopeKind = z.infer<typeof PlaybackScopeKindSchema>;

export const PlaybackSourceStatusSchema = z.enum([
  "ready",
  "missing",
  "replaced",
  "unsupported_preview",
]);
export type PlaybackSourceStatus = z.infer<typeof PlaybackSourceStatusSchema>;

export const NativePreviewSupportSchema = z.enum(["supported", "partial", "unsupported"]);
export type NativePreviewSupport = z.infer<typeof NativePreviewSupportSchema>;

export const ResolveProjectPlaybackInputSchema = z.object({
  scope: z.literal("project"),
  asset_id: z.string().trim().min(1, "Media asset ID cannot be empty."),
});
export type ResolveProjectPlaybackInput = z.infer<typeof ResolveProjectPlaybackInputSchema>;

export const ResolveTemporaryDraftPlaybackInputSchema = z.object({
  scope: z.literal("temporary_draft"),
  canonical_path: z.string().trim().min(1, "Temporary media path cannot be empty."),
});
export type ResolveTemporaryDraftPlaybackInput = z.infer<
  typeof ResolveTemporaryDraftPlaybackInputSchema
>;

export const ResolveMediaPlaybackInputSchema = z.discriminatedUnion("scope", [
  ResolveProjectPlaybackInputSchema,
  ResolveTemporaryDraftPlaybackInputSchema,
]);
export type ResolveMediaPlaybackInput = z.infer<typeof ResolveMediaPlaybackInputSchema>;

export const MediaPlaybackSourceSchema = z
  .object({
    status: PlaybackSourceStatusSchema,
    url: z
      .string()
      .regex(
        OPAQUE_PLAYBACK_URL_RE,
        "Playback URL must be an opaque Rust-issued senzmedia://localhost/<grant_id> URL.",
      )
      .nullable(),
    grant_id: z
      .string()
      .regex(OPAQUE_GRANT_ID_RE, "Grant ID must be a 64-character lowercase hex token.")
      .nullable(),
    scope: PlaybackScopeKindSchema,
    kind: MediaKindSchema,
    format: MediaFormatSchema,
    mime_type: z.string().min(1),
    file_size_bytes: z.number().int().nonnegative(),
    native_preview_support: NativePreviewSupportSchema,
    unsupported_reason: z.string().nullable(),
    error_code: z.string().nullable(),
    error_message: z.string().nullable(),
  })
  .refine((data) => (data.status === "ready" ? data.url !== null && data.grant_id !== null : true), {
    message: "Ready playback sources must include an opaque URL and grant_id.",
    path: ["url"],
  });
export type MediaPlaybackSource = z.infer<typeof MediaPlaybackSourceSchema>;
