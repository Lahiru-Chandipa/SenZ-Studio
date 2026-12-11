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
 * Selects (via native macOS dialog when `paths` is omitted), validates, probes with `ffprobe`,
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
 * Safely relinks a missing or moved external media asset by verifying full SHA-256 match.
 * Returns `null` if the user cancels the native file picker.
 */
export async function relinkMediaAsset(
  assetId: string,
  candidatePath?: string,
): Promise<MediaAsset | null> {
  const trimmedId = assetId.trim();
  if (!trimmedId) {
    throw new IpcError("VALIDATION_ERROR", "Media asset ID cannot be empty.", false);
  }

  const payload: { asset_id: string; candidate_path?: string } = {
    asset_id: trimmedId,
    ...(candidatePath !== undefined ? { candidate_path: candidatePath } : {}),
  };

  return invokeValidated(
    "relink_media_asset",
    { input: payload },
    MediaAssetSchema.nullable(),
  );
}
