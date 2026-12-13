import { z } from "zod";
import {
  MediaPlaybackSourceSchema,
  ResolveMediaPlaybackInputSchema,
  type MediaPlaybackSource,
  type ResolveMediaPlaybackInput,
} from "../schemas/playback";
import { IpcError, invokeValidated } from "./client";

/**
 * Resolves a secure, Rust-issued opaque playback descriptor (`senzmedia://localhost/<grant_id>`)
 * for either an active project's persisted `MediaAsset` or a previously validated
 * temporary draft file.
 */
export async function resolveMediaPlaybackSource(
  input: ResolveMediaPlaybackInput,
): Promise<MediaPlaybackSource> {
  const parsed = ResolveMediaPlaybackInputSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid playback resolution request.",
      false,
    );
  }

  return invokeValidated(
    "resolve_media_playback_source",
    { input: parsed.data },
    MediaPlaybackSourceSchema,
  );
}

/**
 * Convenience helper resolving a persisted `MediaAsset` inside the active project.
 */
export async function resolveProjectMediaPlaybackSource(
  assetId: string,
): Promise<MediaPlaybackSource> {
  return resolveMediaPlaybackSource({
    scope: "project",
    asset_id: assetId,
  });
}

/**
 * Convenience helper resolving a previously validated local file in temporary draft mode.
 */
export async function resolveTemporaryDraftPlaybackSource(
  canonicalPath: string,
): Promise<MediaPlaybackSource> {
  return resolveMediaPlaybackSource({
    scope: "temporary_draft",
    canonical_path: canonicalPath,
  });
}

/**
 * Revokes all temporary project-less draft playback grants in Rust memory.
 */
export async function revokeTemporaryPlaybackGrants(): Promise<number> {
  return invokeValidated("revoke_temporary_playback_grants", undefined, z.number().int().nonnegative());
}

/**
 * Revokes a single temporary project-less draft playback grant for a specific canonical path.
 */
export async function revokeTemporaryPlaybackGrantForPath(canonicalPath: string): Promise<boolean> {
  const trimmed = canonicalPath.trim();
  if (!trimmed) {
    return false;
  }
  return invokeValidated(
    "revoke_temporary_playback_grant_for_path",
    { canonicalPath: trimmed },
    z.boolean(),
  );
}
