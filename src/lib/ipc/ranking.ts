import { z } from "zod";
import {
  AssignMediaToRankingClipInputSchema,
  ImportAndAssignSlotInputSchema,
  ImportAndAssignSlotOutcomeSchema,
  RankingClipSchema,
  ReorderRankingClipsInputSchema,
  UpdateRankingClipInputSchema,
  type AssignMediaToRankingClipInput,
  type ImportAndAssignSlotInput,
  type ImportAndAssignSlotOutcome,
  type RankingClip,
  type ReorderRankingClipsInput,
  type UpdateRankingClipInput,
} from "../schemas/ranking";
import { IpcError, invokeValidated } from "./client";

const RankingClipListSchema = z.array(RankingClipSchema);

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown, fallbackMessage: string): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new IpcError("VALIDATION_ERROR", firstIssue?.message ?? fallbackMessage, false);
  }
  return parsed.data;
}

/**
 * Lists all ranking slots for the active project ordered by `rank_number ASC`.
 */
export async function listRankingClips(): Promise<RankingClip[]> {
  return invokeValidated("list_ranking_clips", {}, RankingClipListSchema);
}

/**
 * Appends a new empty ranking slot to the active project and returns the full updated list.
 */
export async function addRankingClip(): Promise<RankingClip[]> {
  return invokeValidated("add_ranking_clip", {}, RankingClipListSchema);
}

/**
 * Assigns an existing Project Media asset to a ranking slot, replaces the slot's media,
 * or clears the slot (`media_asset_id: null`) without deleting the underlying asset.
 */
export async function assignMediaToRankingClip(
  input: AssignMediaToRankingClipInput,
): Promise<RankingClip> {
  const validated = parseOrThrow(
    AssignMediaToRankingClipInputSchema,
    input,
    "Invalid ranking slot assignment input.",
  );
  return invokeValidated("assign_media_to_ranking_clip", { input: validated }, RankingClipSchema);
}

/**
 * Imports a local file into the active project (via native dialog when `candidate_path` is omitted)
 * and assigns the imported or deduplicated asset to the target ranking slot.
 */
export async function importAndAssignMediaToRankingClip(
  input: ImportAndAssignSlotInput,
): Promise<ImportAndAssignSlotOutcome> {
  const validated = parseOrThrow(
    ImportAndAssignSlotInputSchema,
    input,
    "Invalid ranking slot import input.",
  );
  return invokeValidated(
    "import_and_assign_media_to_ranking_clip",
    { input: validated },
    ImportAndAssignSlotOutcomeSchema,
  );
}

/**
 * Updates an individual ranking slot's independent editing settings (`start_us`, `end_us`,
 * `volume`, `title_text`, `properties`) inside an atomic SQLite transaction.
 */
export async function updateRankingClip(input: UpdateRankingClipInput): Promise<RankingClip> {
  const validated = parseOrThrow(
    UpdateRankingClipInputSchema,
    input,
    "Invalid ranking clip update input.",
  );
  return invokeValidated("update_ranking_clip", { input: validated }, RankingClipSchema);
}

/**
 * Atomically reorders ranking slots (updating `playback_order`, and optionally renumbering
 * `rank_number` when `update_rank_numbers` is true).
 */
export async function reorderRankingClips(
  input: ReorderRankingClipsInput,
): Promise<RankingClip[]> {
  const validated = parseOrThrow(
    ReorderRankingClipsInputSchema,
    input,
    "Invalid ranking clip reorder input.",
  );
  return invokeValidated("reorder_ranking_clips", { input: validated }, RankingClipListSchema);
}

/**
 * Safely deletes a ranking slot (keeping at least 1 slot in the project), compacts remaining
 * rank numbers and playback order, and leaves underlying `media_assets` intact.
 */
export async function deleteRankingClip(clipId: string): Promise<RankingClip[]> {
  const trimmed = clipId.trim();
  if (!trimmed) {
    throw new IpcError("VALIDATION_ERROR", "Ranking slot ID cannot be empty.", false);
  }
  return invokeValidated("delete_ranking_clip", { clipId: trimmed }, RankingClipListSchema);
}
