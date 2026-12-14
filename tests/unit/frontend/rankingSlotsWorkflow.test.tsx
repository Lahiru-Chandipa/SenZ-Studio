import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

const TEST_PLAYBACK_GRANT_ID = "a".repeat(64);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, ...args: unknown[]) => {
    if (cmd === "resolve_media_playback_source") {
      return Promise.resolve({
        status: "ready",
        url: `senzmedia://localhost/${TEST_PLAYBACK_GRANT_ID}`,
        grant_id: TEST_PLAYBACK_GRANT_ID,
        scope: "project",
        kind: "video",
        format: "mp4",
        mime_type: "video/mp4",
        file_size_bytes: 2_621_440,
        native_preview_support: "supported",
        unsupported_reason: null,
        error_code: null,
        error_message: null,
      });
    }
    return mockInvoke(cmd, ...args);
  },
  isTauri: () => mockIsTauri(),
}));

import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type ImportAndAssignSlotOutcome,
  type RankingClip,
} from "../../../src/lib/schemas/ranking";
import { useProjectStore } from "../../../src/stores/projectStore";

const VIDEO_ASSET_1: MediaAsset = {
  id: "asset-storm-1",
  kind: "video",
  display_name: "storm-clip.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/storm-clip.mp4",
  file_size_bytes: 2_621_440,
  content_hash: "a".repeat(64),
  duration_us: 7_000_000,
  width: 1080,
  height: 1920,
  fps_num: 30,
  fps_den: 1,
  has_audio: true,
  codec_name: "h264",
  thumbnail_path: null,
  waveform_path: null,
  proxy_path: null,
  is_missing: false,
  imported_at: "2026-12-11T12:00:00Z",
};

const VIDEO_ASSET_2: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-lightning-2",
  display_name: "lightning-clip.mp4",
  file_path: "/Users/test/Videos/lightning-clip.mp4",
  content_hash: "b".repeat(64),
  duration_us: 5_000_000,
};

function makeClip(overrides: Partial<RankingClip> & { id: string; rank_number: number }): RankingClip {
  return {
    ranking_config_id: "rc-1",
    playback_order: overrides.rank_number - 1,
    media_asset_id: null,
    start_us: 0,
    end_us: 0,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-11T12:00:00Z",
    updated_at: "2026-12-11T12:00:00Z",
    ...overrides,
  };
}

function makeProjectDetails(overrides?: Partial<ProjectDetails>): ProjectDetails {
  return {
    summary: {
      id: "proj-rank-1",
      name: "Extreme Weather",
      project_dir: "/tmp/senz-test/projects/extreme-weather",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      last_opened_at: "2026-12-11T12:00:00Z",
      created_at: "2026-12-11T11:00:00Z",
      updated_at: "2026-12-11T12:00:00Z",
    },
    config: {
      id: "proj-rank-1",
      name: "Extreme Weather",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: '{"schemaVersion":1}',
      created_at: "2026-12-11T11:00:00Z",
      updated_at: "2026-12-11T12:00:00Z",
    },
    ranking_config: {
      id: "rc-1",
      project_id: "proj-rank-1",
      title_text: "Top 3 Storms",
      title_style_json: '{"schemaVersion":1}',
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: true,
      playback_mode: "manual",
      updated_at: "2026-12-11T12:00:00Z",
    },
    ranking_clips: [
      makeClip({ id: "clip-1", rank_number: 1, playback_order: 0 }),
      makeClip({ id: "clip-2", rank_number: 2, playback_order: 1 }),
    ],
    media_assets: [],
    schema_version: 3,
    ...overrides,
  };
}

describe("Stage 4B Video Ranking Slot UI & Collapsible Project Media Workflow", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReset();
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
  });

  it("imports a video directly into Rank 1, assigns the same Project Media asset to Rank 2, and edits Rank 1 independently without affecting Rank 2", async () => {
    const user = userEvent.setup();
    const initialProject = makeProjectDetails();
    useProjectStore.setState({ activeProject: initialProject });

    const clip1Assigned = makeClip({
      id: "clip-1",
      rank_number: 1,
      media_asset_id: VIDEO_ASSET_1.id,
      start_us: 0,
      end_us: 7_000_000,
      updated_at: "2026-12-11T12:01:00Z",
    });
    const clip2Assigned = makeClip({
      id: "clip-2",
      rank_number: 2,
      media_asset_id: VIDEO_ASSET_1.id,
      start_us: 0,
      end_us: 7_000_000,
      updated_at: "2026-12-11T12:02:00Z",
    });
    const clip1TrimUpdated = makeClip({
      id: "clip-1",
      rank_number: 1,
      media_asset_id: VIDEO_ASSET_1.id,
      start_us: 1_500_000,
      end_us: 4_500_000,
      volume: 1.0,
      updated_at: "2026-12-11T12:03:00Z",
    });
    const clip1VolumeUpdated = makeClip({
      ...clip1TrimUpdated,
      volume: 0.4,
      updated_at: "2026-12-11T12:04:00Z",
    });

    mockInvoke
      // 1. Direct Browse Files import into Rank 1
      .mockResolvedValueOnce({
        cancelled: false,
        imported: [{ asset: VIDEO_ASSET_1, deduplicated: false, import_job_id: "job-1" }],
        rejected: [],
        updated_clip: clip1Assigned,
      } satisfies ImportAndAssignSlotOutcome)
      // 2. Choose from Project Media for Rank 2 (same asset, zero Finder re-browse)
      .mockResolvedValueOnce(clip2Assigned)
      // 3. Edit Rank 1 Start & End times
      .mockResolvedValueOnce({
        ...clip1Assigned,
        start_us: 1_500_000,
        updated_at: "2026-12-11T12:02:30Z",
      })
      .mockResolvedValueOnce(clip1TrimUpdated)
      // 4. Edit Rank 1 Volume
      .mockResolvedValueOnce(clip1VolumeUpdated);

    render(<VideoRankingPage />);

    // Compact Project Media starts collapsed
    const mediaToggle = screen.getByRole("button", { name: "Toggle Project Media" });
    expect(mediaToggle).toHaveAttribute("aria-expanded", "false");

    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    expect(within(rank1Card).getByText("No clip loaded")).toBeInTheDocument();

    // 1. Direct Browse Files import into Rank 1 replaces "No clip loaded" with actual media
    await user.click(
      within(rank1Card).getByRole("button", { name: "Browse local files for Video Rank 1" }),
    );
    expect(mockInvoke).toHaveBeenNthCalledWith(1, "import_and_assign_media_to_ranking_clip", {
      input: { clip_id: "clip-1", allowed_kinds: ["video", "image", "audio"] },
    });

    await waitFor(() => {
      expect(within(rank1Card).queryByText("No clip loaded")).not.toBeInTheDocument();
    });
    const rank1Monitor = within(rank1Card).getByLabelText("Video Rank 1 clip monitor");
    expect(rank1Monitor).toHaveTextContent("storm-clip.mp4");
    expect(rank1Monitor).toHaveTextContent("0:00 / 0:07");

    // 2. Expand Video Rank 2 and choose the SAME already-imported asset via "Choose from Project Media"
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });
    await user.click(within(rank2Card).getByRole("button", { name: "Video Rank 2" }));
    await user.click(
      within(rank2Card).getByRole("button", {
        name: "Choose from Project Media for Video Rank 2",
      }),
    );
    const picker = within(rank2Card).getByRole("region", {
      name: "Project Media picker for Video Rank 2",
    });
    await user.click(
      within(picker).getByRole("button", { name: "Assign storm-clip.mp4 to Video Rank 2" }),
    );

    expect(mockInvoke).toHaveBeenNthCalledWith(2, "assign_media_to_ranking_clip", {
      input: { clip_id: "clip-2", media_asset_id: "asset-storm-1" },
    });
    await waitFor(() => {
      expect(within(rank2Card).getByLabelText("Video Rank 2 clip monitor")).toHaveTextContent(
        "storm-clip.mp4",
      );
    });

    // Expand Project Media and confirm 1 shared asset shows "Used in 2 slots"
    await user.click(mediaToggle);
    const mediaSection = screen.getByRole("region", { name: "Project Media Assets" });
    expect(within(mediaSection).getByText(/Used in/i)).toHaveTextContent("Used in 2 slots");

    // 3. Edit Rank 1 Start at (1.5s), End at (4.5s), and Volume (40%)
    const r1Start = within(rank1Card).getByLabelText("Video Rank 1 Start at seconds");
    await user.clear(r1Start);
    await user.type(r1Start, "1.5");
    fireEvent.blur(r1Start);

    const r1End = within(rank1Card).getByLabelText("Video Rank 1 End at seconds");
    await user.clear(r1End);
    await user.type(r1End, "4.5");
    fireEvent.blur(r1End);

    const r1Volume = within(rank1Card).getByLabelText("Video Rank 1 volume");
    fireEvent.change(r1Volume, { target: { value: "40" } });
    fireEvent.blur(r1Volume);

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenLastCalledWith("update_ranking_clip", {
        input: expect.objectContaining({
          clip_id: "clip-1",
          start_us: 1_500_000,
          end_us: 4_500_000,
          volume: 0.4,
        }),
      });
    });

    // 4. Verify Rank 2 trim & volume remain completely UNCHANGED (0.0s, 7.0s, 100%)
    expect(within(rank2Card).getByLabelText("Video Rank 2 Start at seconds")).toHaveValue(0);
    expect(within(rank2Card).getByLabelText("Video Rank 2 End at seconds")).toHaveValue(7);
    expect(within(rank2Card).getByLabelText("Video Rank 2 volume")).toHaveValue("100");
  });

  it("replaces and removes media from a slot without deleting the underlying Project Media asset", async () => {
    const user = userEvent.setup();
    useProjectStore.setState({
      activeProject: makeProjectDetails({
        media_assets: [VIDEO_ASSET_1, VIDEO_ASSET_2],
        ranking_clips: [
          makeClip({
            id: "clip-1",
            rank_number: 1,
            media_asset_id: VIDEO_ASSET_1.id,
            end_us: 7_000_000,
          }),
          makeClip({
            id: "clip-2",
            rank_number: 2,
            media_asset_id: VIDEO_ASSET_1.id,
            end_us: 7_000_000,
          }),
        ],
      }),
    });

    const clip1Replaced = makeClip({
      id: "clip-1",
      rank_number: 1,
      media_asset_id: VIDEO_ASSET_2.id,
      end_us: 5_000_000,
      updated_at: "2026-12-11T12:05:00Z",
    });
    const clip1Cleared = makeClip({
      id: "clip-1",
      rank_number: 1,
      media_asset_id: null,
      start_us: 0,
      end_us: 0,
      updated_at: "2026-12-11T12:06:00Z",
    });

    mockInvoke.mockResolvedValueOnce(clip1Replaced).mockResolvedValueOnce(clip1Cleared);

    render(<VideoRankingPage />);

    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });

    // Replace Rank 1 media with lightning-clip.mp4
    await user.click(within(rank1Card).getByRole("button", { name: "Replace media for Video Rank 1" }));
    await user.click(
      within(rank1Card).getByRole("button", {
        name: "Assign lightning-clip.mp4 to Video Rank 1",
      }),
    );

    expect(mockInvoke).toHaveBeenNthCalledWith(1, "assign_media_to_ranking_clip", {
      input: { clip_id: "clip-1", media_asset_id: "asset-lightning-2" },
    });
    await waitFor(() => {
      expect(within(rank1Card).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
        "lightning-clip.mp4",
      );
    });

    // Underlying Project Media still has BOTH assets intact
    expect(useProjectStore.getState().activeProject?.media_assets).toHaveLength(2);

    // Remove media from Rank 1 -> returns to "No clip loaded", underlying assets still intact
    await user.click(
      within(rank1Card).getByRole("button", { name: "Remove media from Video Rank 1" }),
    );
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "assign_media_to_ranking_clip", {
      input: { clip_id: "clip-1", media_asset_id: null },
    });
    await waitFor(() => {
      expect(within(rank1Card).getByText("No clip loaded")).toBeInTheDocument();
    });
    expect(useProjectStore.getState().activeProject?.media_assets).toHaveLength(2);
    // Rank 2 still keeps storm-clip.mp4
    expect(useProjectStore.getState().activeProject?.ranking_clips[1]?.media_asset_id).toBe(
      "asset-storm-1",
    );
  });

  it("adds, reorders, and deletes ranking slots while enforcing minimum 1 slot and preserving media", async () => {
    const user = userEvent.setup();
    const initialClips = [
      makeClip({ id: "clip-1", rank_number: 1, playback_order: 0, media_asset_id: VIDEO_ASSET_1.id, end_us: 7_000_000 }),
      makeClip({ id: "clip-2", rank_number: 2, playback_order: 1 }),
    ];
    useProjectStore.setState({
      activeProject: makeProjectDetails({
        media_assets: [VIDEO_ASSET_1],
        ranking_clips: initialClips,
      }),
    });

    const threeClips = [
      ...initialClips,
      makeClip({ id: "clip-3", rank_number: 3, playback_order: 2 }),
    ];
    const reorderedClips = [
      makeClip({ id: "clip-2", rank_number: 1, playback_order: 0 }),
      makeClip({ id: "clip-1", rank_number: 2, playback_order: 1, media_asset_id: VIDEO_ASSET_1.id, end_us: 7_000_000 }),
      makeClip({ id: "clip-3", rank_number: 3, playback_order: 2 }),
    ];
    const twoClipsAfterDelete = [reorderedClips[0]!, reorderedClips[1]!];
    const oneClipRemaining = [reorderedClips[1]!];

    mockInvoke
      .mockResolvedValueOnce(threeClips)
      .mockResolvedValueOnce(reorderedClips)
      .mockResolvedValueOnce(twoClipsAfterDelete)
      .mockResolvedValueOnce(oneClipRemaining);

    render(<VideoRankingPage />);

    // 1. Add More Video appends Video Rank 3
    await user.click(screen.getByRole("button", { name: /Add More Video/i }));
    expect(mockInvoke).toHaveBeenNthCalledWith(1, "add_ranking_clip", {});
    expect(await screen.findByRole("article", { name: "Video Rank 3" })).toBeInTheDocument();

    // 2. Move Video Rank 2 up -> invokes reorder_ranking_clips with update_rank_numbers: true
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });
    await user.click(within(rank2Card).getByRole("button", { name: "Move Video Rank 2 up" }));
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "reorder_ranking_clips", {
      input: { ordered_clip_ids: ["clip-2", "clip-1", "clip-3"], update_rank_numbers: true },
    });

    // 3. Delete Video Rank 3 -> invokes delete_ranking_clip and keeps Project Media intact
    const rank3Card = screen.getByRole("article", { name: "Video Rank 3" });
    await user.click(within(rank3Card).getByRole("button", { name: "Delete Video Rank 3" }));
    expect(mockInvoke).toHaveBeenNthCalledWith(3, "delete_ranking_clip", { clipId: "clip-3" });
    await waitFor(() => {
      expect(screen.queryByRole("article", { name: "Video Rank 3" })).not.toBeInTheDocument();
    });

    // 4. Delete Video Rank 1 -> 1 remaining slot has its Delete button disabled
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(within(rank1Card).getByRole("button", { name: "Delete Video Rank 1" }));
    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(1);
    });
    const soleDeleteBtn = screen.getByRole("button", { name: /^Delete Video Rank/i });
    expect(soleDeleteBtn).toBeDisabled();
    expect(useProjectStore.getState().activeProject?.media_assets).toHaveLength(1);
  });

  it("flushes pending per-slot edits on Save as Draft and restores all slot settings after close and reopen", async () => {
    const user = userEvent.setup();
    const initial = makeProjectDetails({
      media_assets: [VIDEO_ASSET_1],
      ranking_clips: [
        makeClip({
          id: "clip-1",
          rank_number: 1,
          media_asset_id: VIDEO_ASSET_1.id,
          end_us: 7_000_000,
        }),
        makeClip({ id: "clip-2", rank_number: 2 }),
      ],
    });
    useProjectStore.setState({ activeProject: initial });

    const savedProps = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      position: { top: 25, right: 0, left: 0, bottom: 0 },
      number_appearance: { label_override: "TOP 1", color: "#EF4444", size_percent: 140 },
      title_style: { color: "#FFFFFF", font_size: 28 },
    };
    const persistedClip1 = makeClip({
      id: "clip-1",
      rank_number: 1,
      media_asset_id: VIDEO_ASSET_1.id,
      start_us: 500_000,
      end_us: 6_000_000,
      volume: 0.8,
      title_text: "Tornado Direct Hit",
      properties_json: JSON.stringify(savedProps),
      updated_at: "2026-12-11T12:10:00Z",
    });
    const savedProject = makeProjectDetails({
      media_assets: [VIDEO_ASSET_1],
      ranking_clips: [persistedClip1, makeClip({ id: "clip-2", rank_number: 2 })],
      ranking_config: {
        ...initial.ranking_config,
        updated_at: "2026-12-11T12:11:00Z",
      },
    });

    mockInvoke
      .mockResolvedValueOnce(persistedClip1) // flush update_ranking_clip
      .mockResolvedValueOnce(savedProject) // save_project_draft
      .mockResolvedValueOnce(null) // close_project
      .mockResolvedValueOnce(savedProject); // open_project

    render(<VideoRankingPage />);

    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });

    // Edit Size & Position Top slider (do NOT blur yet — verify Save as Draft flushes it!)
    const topSlider = within(rank1Card).getByLabelText("Video Rank 1 Top position");
    fireEvent.change(topSlider, { target: { value: "25" } });

    // Edit Video Title tab (verify editable clip label default and font size stepper flush on Save)
    await user.click(within(rank1Card).getByRole("tab", { name: "Video Title" }));
    expect(within(rank1Card).getByTestId("rank-1-clip-label-editor").textContent).toBe(
      "Rank clip 01",
    );
    const fontSizeInput = within(rank1Card).getByRole("spinbutton", {
      name: "Video Rank 1 title font size",
    });
    await user.clear(fontSizeInput);
    await user.type(fontSizeInput, "36");

    // Click Save as Draft -> flushes pending slot update, then saves project draft
    await user.click(screen.getByRole("button", { name: "Save as Draft" }));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        "update_ranking_clip",
        expect.objectContaining({
          input: expect.objectContaining({
            clip_id: "clip-1",
            properties: expect.objectContaining({
              position: expect.objectContaining({ top: 25 }),
              title_style: expect.objectContaining({ font_size: 36 }),
            }),
          }),
        }),
      );
      expect(mockInvoke).toHaveBeenCalledWith("save_project_draft", expect.anything());
    });

    // Close and reopen project -> all assignments & per-slot settings restore cleanly
    await user.click(screen.getByRole("button", { name: "Close active project" }));
    await waitFor(() => {
      expect(useProjectStore.getState().activeProject).toBeNull();
    });

    await useProjectStore.getState().openProject("proj-rank-1");
    await waitFor(() => {
      const restoredRank1 = screen.getByRole("article", { name: "Video Rank 1" });
      expect(within(restoredRank1).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
        "storm-clip.mp4",
      );
      expect(within(restoredRank1).getByLabelText("Video Rank 1 Start at seconds")).toHaveValue(0.5);
      expect(within(restoredRank1).getByLabelText("Video Rank 1 End at seconds")).toHaveValue(6);
      expect(within(restoredRank1).getByLabelText("Video Rank 1 volume")).toHaveValue("80");
      expect(within(restoredRank1).getByLabelText("Video Rank 1 Top position")).toHaveValue("25");
    });

    // Verify restored Video Title & Number Appearance tabs
    const restoredRank1 = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(within(restoredRank1).getByRole("tab", { name: "Video Title" }));
    expect(within(restoredRank1).getByTestId("rank-1-clip-label-editor").textContent).toBe(
      "Tornado Direct Hit",
    );
    await user.click(within(restoredRank1).getByRole("tab", { name: "Number Appearance" }));
    expect(within(restoredRank1).getByTestId("rank-1-immutable-identity").textContent).toBe("1.");
    expect(within(restoredRank1).queryByLabelText("Rank Label")).not.toBeInTheDocument();
    expect(within(restoredRank1).getByLabelText("Video Rank 1 badge size")).toHaveValue("140");
  });

  it("handles missing assigned media and failed slot assignments clearly without pretending success", async () => {
    const user = userEvent.setup();
    const missingAsset: MediaAsset = {
      ...VIDEO_ASSET_1,
      id: "asset-missing-1",
      display_name: "relocated-storm.mp4",
      is_missing: true,
    };

    useProjectStore.setState({
      activeProject: makeProjectDetails({
        media_assets: [missingAsset, VIDEO_ASSET_2],
        ranking_clips: [
          makeClip({
            id: "clip-1",
            rank_number: 1,
            media_asset_id: missingAsset.id,
            end_us: 7_000_000,
          }),
          makeClip({ id: "clip-2", rank_number: 2 }),
        ],
      }),
    });

    mockInvoke.mockRejectedValueOnce({
      code: "NOT_FOUND",
      message: "Media asset 'asset-lightning-2' was not found in the active project.",
      retryable: false,
    });

    render(<VideoRankingPage />);

    // Missing media auto-expands Project Media strip AND flags Rank 1 monitor + slot status with Relink
    expect(screen.getByRole("button", { name: "Toggle Project Media" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    expect(within(rank1Card).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
      "Missing File",
    );
    expect(
      within(rank1Card).getByRole("button", { name: "Relink missing media for Video Rank 1" }),
    ).toBeInTheDocument();

    // Attempt assignment on Rank 2 that fails in Rust -> surfaces clear error alert and keeps "No clip loaded"
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });
    await user.click(within(rank2Card).getByRole("button", { name: "Video Rank 2" }));
    await user.click(
      within(rank2Card).getByRole("button", {
        name: "Choose from Project Media for Video Rank 2",
      }),
    );
    await user.click(
      within(rank2Card).getByRole("button", {
        name: "Assign lightning-clip.mp4 to Video Rank 2",
      }),
    );

    const slotAlert = await within(rank2Card).findByRole("alert");
    expect(slotAlert).toHaveTextContent(
      "Media asset 'asset-lightning-2' was not found in the active project.",
    );
    expect(slotAlert).toHaveTextContent("Code: NOT_FOUND");
    expect(within(rank2Card).getByText("No clip loaded")).toBeInTheDocument();
  });
});
