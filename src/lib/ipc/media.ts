import { z } from "zod";
import {
  ImportLocalMediaInputSchema,
  LocalMediaBatchResultSchema,
  LocalMediaImportOutcomeSchema,
  MediaAssetSchema,
  PickLocalMediaInputSchema,
  PickLocalMediaResultSchema,
  ValidatedLocalMediaSchema,
  type ImportLocalMediaInput,
  type LocalMediaBatchResult,
  type LocalMediaImportOutcome,
  type MediaAsset,
  type MediaKind,
  type PickLocalMediaInput,
  type PickLocalMediaResult,
  type ValidatedLocalMedia,
} from "../schemas/media";
import {
  RemoveAllProjectMediaInputSchema,
  RemoveProjectMediaAssetInputSchema,
  RemoveProjectMediaOutcomeSchema,
  type RemoveAllProjectMediaInput,
  type RemoveProjectMediaAssetInput,
  type RemoveProjectMediaOutcome,
} from "../schemas/ranking";
import { IpcError, invokeValidated } from "./client";

/**
 * Opens the native macOS file picker via Rust (`tauri-plugin-dialog`) and
 * validates every selected file's existence, readability, size, extension,
 * and magic-byte container signature off the UI thread.
 */
export async function pickAndValidateLocalMedia(
  input?: PickLocalMediaInput,
): Promise<PickLocalMediaResult> {
  if (input === undefined) {
    return invokeValidated("pick_and_validate_local_media", {}, PickLocalMediaResultSchema);
  }

  const parsed = PickLocalMediaInputSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid local media picker options.",
      false,
    );
  }

  return invokeValidated(
    "pick_and_validate_local_media",
    { input: parsed.data },
    PickLocalMediaResultSchema,
  );
}

/**
 * Validates one or more explicit local file paths in Rust (extension + magic-byte signature).
 */
export async function validateLocalMediaPaths(
  paths: readonly string[],
  allowedKinds?: readonly MediaKind[],
): Promise<LocalMediaBatchResult> {
  if (paths.length === 0) {
    throw new IpcError("VALIDATION_ERROR", "At least one file path is required.", false);
  }

  const payload: { paths: string[]; allowed_kinds?: MediaKind[] } = {
    paths: [...paths],
    ...(allowedKinds && allowedKinds.length > 0 ? { allowed_kinds: [...allowedKinds] } : {}),
  };

  return invokeValidated(
    "validate_local_media_paths",
    { input: payload },
    LocalMediaBatchResultSchema,
  );
}

/**
 * Validates and probes a single local media path via local `ffprobe`.
 */
export async function probeLocalMedia(path: string): Promise<ValidatedLocalMedia> {
  const trimmed = path.trim();
  if (!trimmed) {
    throw new IpcError("VALIDATION_ERROR", "Media file path cannot be empty.", false);
  }

  return invokeValidated("probe_local_media", { path: trimmed }, ValidatedLocalMediaSchema);
}

/**
 * Selects via native macOS Finder dialog, validates, probes with `ffprobe`,
 * hashes with full streaming SHA-256, deduplicates, and persists local media into the active project.
 */
export async function importLocalMediaFiles(
  input?: ImportLocalMediaInput,
): Promise<LocalMediaImportOutcome> {
  if (input === undefined) {
    return invokeValidated("import_local_media_files", {}, LocalMediaImportOutcomeSchema);
  }

  const parsed = ImportLocalMediaInputSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid local media import options.",
      false,
    );
  }

  return invokeValidated(
    "import_local_media_files",
    { input: parsed.data },
    LocalMediaImportOutcomeSchema,
  );
}

/**
 * Lists all persisted media assets for the active project after checking on-disk availability.
 */
export async function listProjectMedia(): Promise<MediaAsset[]> {
  return invokeValidated("list_project_media", {}, z.array(MediaAssetSchema));
}

/**
 * Safely relinks a missing or moved external media asset via native Finder selection and
 * full SHA-256 verification. Returns `null` if the user cancels the native file picker.
 */
export async function relinkMediaAsset(assetId: string): Promise<MediaAsset | null> {
  const trimmedId = assetId.trim();
  if (!trimmedId) {
    throw new IpcError("VALIDATION_ERROR", "Media asset ID cannot be empty.", false);
  }

  return invokeValidated(
    "relink_media_asset",
    { input: { asset_id: trimmedId } },
    MediaAssetSchema.nullable(),
  );
}

/**
 * Safely removes a single Project Media asset metadata record from `project.db` (optionally
 * unassigning affected ranking slots atomically) and revokes its playback grant.
 * Never deletes the user's original external media file on disk.
 */
export async function removeProjectMediaAsset(
  input: RemoveProjectMediaAssetInput,
): Promise<RemoveProjectMediaOutcome> {
  const parsed = RemoveProjectMediaAssetInputSchema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid remove media asset request.",
      false,
    );
  }

  return invokeValidated(
    "remove_project_media_asset",
    { input: parsed.data },
    RemoveProjectMediaOutcomeSchema,
  );
}

/**
 * Safely removes all Project Media asset metadata records from `project.db` in one atomic
 * transaction and revokes their playback grants while keeping the active project open.
 * Never deletes the user's original external media files on disk.
 */
export async function removeAllProjectMediaAssets(
  input?: RemoveAllProjectMediaInput,
): Promise<RemoveProjectMediaOutcome> {
  const parsed = RemoveAllProjectMediaInputSchema.safeParse(input ?? {});
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError(
      "VALIDATION_ERROR",
      firstIssue?.message ?? "Invalid remove all media assets request.",
      false,
    );
  }

  return invokeValidated(
    "remove_all_project_media_assets",
    { input: parsed.data },
    RemoveProjectMediaOutcomeSchema,
  );
}
