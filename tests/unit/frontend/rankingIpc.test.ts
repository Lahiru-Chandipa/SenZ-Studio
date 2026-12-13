import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => mockIsTauri(),
}));

import { IpcError } from "../../../src/lib/ipc/client";
import {
  addRankingClip,
  assignMediaToRankingClip,
  deleteRankingClip,
  importAndAssignMediaToRankingClip,
  listRankingClips,
  reorderRankingClips,
  updateRankingClip,
} from "../../../src/lib/ipc/ranking";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  parseRankingClipProperties,
  type RankingClip,
} from "../../../src/lib/schemas/ranking";

const SAMPLE_CLIP_1: RankingClip = {
  id: "clip-1",
  ranking_config_id: "rc-1",
  rank_number: 1,
  playback_order: 0,
  media_asset_id: "asset-1",
  start_us: 100_000,
  end_us: 2_500_000,
  volume: 0.85,
  title_text: "Storm Clip",
  properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
  created_at: "2026-12-11T12:00:00Z",
  updated_at: "2026-12-11T12:05:00Z",
};

const SAMPLE_CLIP_2: RankingClip = {
  id: "clip-2",
  ranking_config_id: "rc-1",
  rank_number: 2,
  playback_order: 1,
  media_asset_id: null,
  start_us: 0,
  end_us: 0,
  volume: 1.0,
  title_text: "",
  properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
  created_at: "2026-12-11T12:00:00Z",
  updated_at: "2026-12-11T12:00:00Z",
};

describe("Ranking slot typed IPC wrappers and Zod contracts", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReset();
    mockIsTauri.mockReturnValue(true);
  });

  it("validates and invokes list, add, assign, update, reorder, delete, and import-and-assign commands", async () => {
    mockInvoke
      .mockResolvedValueOnce([SAMPLE_CLIP_1, SAMPLE_CLIP_2]) // list_ranking_clips
      .mockResolvedValueOnce([SAMPLE_CLIP_1, SAMPLE_CLIP_2]) // add_ranking_clip
      .mockResolvedValueOnce(SAMPLE_CLIP_1) // assign_media_to_ranking_clip (assign)
      .mockResolvedValueOnce({ ...SAMPLE_CLIP_1, media_asset_id: null, start_us: 0, end_us: 0 }) // unassign
      .mockResolvedValueOnce(SAMPLE_CLIP_1) // update_ranking_clip
      .mockResolvedValueOnce([SAMPLE_CLIP_2, SAMPLE_CLIP_1]) // reorder_ranking_clips
      .mockResolvedValueOnce([SAMPLE_CLIP_1]) // delete_ranking_clip
      .mockResolvedValueOnce({
        cancelled: false,
        imported: [],
        rejected: [],
        updated_clip: SAMPLE_CLIP_1,
      }); // import_and_assign_media_to_ranking_clip

    const listed = await listRankingClips();
    expect(listed).toHaveLength(2);
    expect(mockInvoke).toHaveBeenNthCalledWith(1, "list_ranking_clips", {});

    const added = await addRankingClip();
    expect(added).toHaveLength(2);
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "add_ranking_clip", {});

    const assigned = await assignMediaToRankingClip({
      clip_id: "clip-1",
      media_asset_id: "asset-1",
    });
    expect(assigned.media_asset_id).toBe("asset-1");
    expect(mockInvoke).toHaveBeenNthCalledWith(3, "assign_media_to_ranking_clip", {
      input: { clip_id: "clip-1", media_asset_id: "asset-1" },
    });

    const cleared = await assignMediaToRankingClip({
      clip_id: "clip-1",
      media_asset_id: null,
    });
    expect(cleared.media_asset_id).toBeNull();

    const updated = await updateRankingClip({
      clip_id: "clip-1",
      start_us: 100_000,
      end_us: 2_500_000,
      volume: 0.85,
      title_text: "Storm Clip",
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        position: { top: 10, right: -5, left: 0, bottom: 0 },
      },
    });
    expect(updated.start_us).toBe(100_000);
    expect(updated.end_us).toBe(2_500_000);

    const reordered = await reorderRankingClips({
      ordered_clip_ids: ["clip-2", "clip-1"],
      update_rank_numbers: true,
    });
    expect(reordered[0]?.id).toBe("clip-2");
    expect(mockInvoke).toHaveBeenNthCalledWith(6, "reorder_ranking_clips", {
      input: { ordered_clip_ids: ["clip-2", "clip-1"], update_rank_numbers: true },
    });

    const afterDelete = await deleteRankingClip("clip-2");
    expect(afterDelete).toHaveLength(1);
    expect(mockInvoke).toHaveBeenNthCalledWith(7, "delete_ranking_clip", {
      clipId: "clip-2",
    });

    const importAssign = await importAndAssignMediaToRankingClip({
      clip_id: "clip-1",
      allowed_kinds: ["video", "image"],
    });
    expect(importAssign.cancelled).toBe(false);
    expect(importAssign.updated_clip?.id).toBe("clip-1");
    expect(mockInvoke).toHaveBeenNthCalledWith(8, "import_and_assign_media_to_ranking_clip", {
      input: {
        clip_id: "clip-1",
        allowed_kinds: ["video", "image"],
      },
    });
  });

  it("rejects invalid client inputs before invoking native Tauri IPC", async () => {
    await expect(
      assignMediaToRankingClip({ clip_id: "   ", media_asset_id: "asset-1" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      updateRankingClip({ clip_id: "clip-1", start_us: -10 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      updateRankingClip({ clip_id: "clip-1", start_us: 500_000, end_us: 100_000 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      updateRankingClip({ clip_id: "clip-1", volume: 1.05 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      updateRankingClip({ clip_id: "clip-1", volume: 2.0 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      reorderRankingClips({ ordered_clip_ids: [] }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(deleteRankingClip("   ")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("normalizes structured Rust AppErrorPayload errors and rejects non-Tauri runtime", async () => {
    mockInvoke.mockRejectedValueOnce({
      code: "NOT_FOUND",
      message: "Media asset 'asset-other' was not found in the active project.",
      retryable: false,
    });

    await expect(
      assignMediaToRankingClip({ clip_id: "clip-1", media_asset_id: "asset-other" }),
    ).rejects.toEqual(
      new IpcError(
        "NOT_FOUND",
        "Media asset 'asset-other' was not found in the active project.",
        false,
      ),
    );

    mockIsTauri.mockReturnValue(false);
    await expect(listRankingClips()).rejects.toMatchObject({
      code: "DESKTOP_RUNTIME_UNAVAILABLE",
    });
  });

  it("parses valid properties_json and falls back safely on legacy or malformed JSON", () => {
    const validJson = JSON.stringify({
      schemaVersion: 1,
      position: { top: 12, right: -4, left: 0, bottom: 8 },
      number_appearance: { label_override: "#1", color: "#EF4444", size_percent: 120 },
      title_style: { color: "#FFFFFF", font_size: 32 },
      animation_transition: { enter_animation: "pop", transition_kind: "crossfade" },
      voiceover_volume: 0.9,
      sfx_gain: 0.6,
    });

    const parsed = parseRankingClipProperties(validJson);
    expect(parsed.position.top).toBe(12);
    expect(parsed.number_appearance.label_override).toBe("#1");
    expect(parsed.animation_transition.enter_animation).toBe("pop");

    expect(parseRankingClipProperties("{}")).toEqual(DEFAULT_RANKING_CLIP_PROPERTIES);
    expect(parseRankingClipProperties("not-json")).toEqual(DEFAULT_RANKING_CLIP_PROPERTIES);
  });
});
