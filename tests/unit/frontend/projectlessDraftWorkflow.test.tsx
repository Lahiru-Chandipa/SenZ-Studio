import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

const TEST_PLAYBACK_GRANT_ID = "b".repeat(64);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, ...args: unknown[]) => {
    if (cmd === "resolve_media_playback_source") {
      const payload = (args[0] as { input?: { scope?: string } } | undefined)?.input;
      const scope = payload?.scope === "project" ? "project" : "temporary_draft";
      return Promise.resolve({
        status: "ready",
        url: `senzmedia://localhost/${TEST_PLAYBACK_GRANT_ID}`,
        grant_id: TEST_PLAYBACK_GRANT_ID,
        scope,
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
import type {
  MediaAsset,
  PickLocalMediaResult,
  ValidatedLocalMedia,
} from "../../../src/lib/schemas/media";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type RankingClip,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const LOCAL_VIDEO_A: ValidatedLocalMedia = {
  canonical_path: "/Users/test/Videos/video-a.mp4",
  display_name: "video-a.mp4",
  kind: "video",
  format: "mp4",
  extension: "mp4",
  file_size_bytes: 2_621_440,
  signature_verified: true,
  metadata: {
    kind: "video",
    format_name: "mov,mp4,m4a,3gp,3g2,mj2",
    file_size_bytes: 2_621_440,
    duration_us: 7_000_000,
    width: 1080,
    height: 1920,
    fps: { num: 30, den: 1 },
    video_codec: "h264",
    audio_codec: "aac",
    has_audio: true,
    audio_sample_rate: 48_000,
    audio_channels: 2,
    bit_rate: 2_995_000,
  },
};

const LOCAL_VIDEO_B: ValidatedLocalMedia = {
  canonical_path: "/Users/test/Videos/video-b.mp4",
  display_name: "video-b.mp4",
  kind: "video",
  format: "mp4",
  extension: "mp4",
  file_size_bytes: 1_800_000,
  signature_verified: true,
  metadata: {
    kind: "video",
    format_name: "mov,mp4,m4a,3gp,3g2,mj2",
    file_size_bytes: 1_800_000,
    duration_us: 5_000_000,
    width: 1080,
    height: 1920,
    fps: { num: 60, den: 1 },
    video_codec: "h264",
    audio_codec: "aac",
    has_audio: true,
    audio_sample_rate: 48_000,
    audio_channels: 2,
    bit_rate: 2_880_000,
  },
};

const PERSISTED_ASSET_A: MediaAsset = {
  id: "persisted-a",
  kind: "video",
  display_name: "video-a.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: LOCAL_VIDEO_A.canonical_path,
  file_size_bytes: LOCAL_VIDEO_A.file_size_bytes,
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

const PERSISTED_ASSET_B: MediaAsset = {
  ...PERSISTED_ASSET_A,
  id: "persisted-b",
  display_name: "video-b.mp4",
  file_path: LOCAL_VIDEO_B.canonical_path,
  file_size_bytes: LOCAL_VIDEO_B.file_size_bytes,
  content_hash: "b".repeat(64),
  duration_us: 5_000_000,
  fps_num: 60,
};

function makePersistedClip(
  overrides: Partial<RankingClip> & { id: string; rank_number: number },
): RankingClip {
  return {
    ranking_config_id: "rc-new",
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

function makeSavedProjectDetails(): ProjectDetails {
  const rank1Props = {
    ...DEFAULT_RANKING_CLIP_PROPERTIES,
    position: { top: 20, right: 0, left: 0, bottom: 0 },
  };
  return {
    summary: {
      id: "proj-new-1",
      name: "Top 2 Epic Clips",
      project_dir: "/tmp/senz-test/projects/top-2-epic-clips",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      last_opened_at: "2026-12-11T12:05:00Z",
      created_at: "2026-12-11T12:05:00Z",
      updated_at: "2026-12-11T12:05:00Z",
    },
    config: {
      id: "proj-new-1",
      name: "Top 2 Epic Clips",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#111317",
      settings_json: '{"schemaVersion":1}',
      created_at: "2026-12-11T12:05:00Z",
      updated_at: "2026-12-11T12:05:00Z",
    },
    ranking_config: {
      id: "rc-new",
      project_id: "proj-new-1",
      title_text: "Top 2 Epic Clips",
      title_style_json: '{"schemaVersion":1}',
      video_height_percent: 85,
      background_color: "#111317",
      enable_caption: true,
      custom_playback_order: true,
      playback_mode: "shuffle",
      updated_at: "2026-12-11T12:05:00Z",
    },
    ranking_clips: [
      makePersistedClip({
        id: "pclip-1",
        rank_number: 1,
        playback_order: 1,
        media_asset_id: PERSISTED_ASSET_A.id,
        start_us: 1_000_000,
        end_us: 4_000_000,
        volume: 0.6,
        title_text: "Winner Clip",
        properties_json: JSON.stringify(rank1Props),
      }),
      makePersistedClip({
        id: "pclip-2",
        rank_number: 2,
        playback_order: 0,
        media_asset_id: PERSISTED_ASSET_B.id,
        start_us: 0,
        end_us: 5_000_000,
        volume: 1.0,
        title_text: "Runner Up",
      }),
    ],
    media_assets: [PERSISTED_ASSET_B, PERSISTED_ASSET_A],
    schema_version: 3,
  };
}

describe("Project-less Video Ranking temporary draft workflow and Save as Draft creation", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReset();
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft();
  });

  it("opens usable project-less workspace without 'awaiting project', edits slots independently, adds/deletes slots, and saves complete draft as a new project", async () => {
    const user = userEvent.setup();

    // Initial mount check get_project_details returns null (no active project)
    mockInvoke
      .mockResolvedValueOnce(null)
      // Import Video A into Rank 1 (get_project_details -> null, pick_and_validate_local_media -> Video A)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        cancelled: false,
        accepted: [LOCAL_VIDEO_A],
        rejected: [],
      } satisfies PickLocalMediaResult)
      // Import Video B into Rank 2 (get_project_details -> null, pick_and_validate_local_media -> Video B)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        cancelled: false,
        accepted: [LOCAL_VIDEO_B],
        rejected: [],
      } satisfies PickLocalMediaResult)
      // Save as Draft -> create_project_from_ranking_draft
      .mockResolvedValueOnce(makeSavedProjectDetails());

    render(<VideoRankingPage />);

    // 1. Usable project-less workspace: no "awaiting project", Project Media is visible, Unsaved Draft badge shown
    expect(screen.queryByText(/awaiting project/i)).not.toBeInTheDocument();
    expect(screen.getByText("Unsaved Draft")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Project Media Assets" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Video Rank 1" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Video Rank 2" })).toBeInTheDocument();

    // 2. Edit global title, settings, and playback mode without an active project
    const titleInput = screen.getByRole("textbox", { name: "Video Ranking Title" });
    await user.type(titleInput, "Top 2 Epic Clips");

    const bgInput = screen.getByLabelText("Background");
    await user.clear(bgInput);
    await user.type(bgInput, "#111317");

    await user.click(screen.getByRole("button", { name: "Shuffle" }));

    // 3. Add a 3rd slot and delete it in temporary draft mode
    await user.click(screen.getByRole("button", { name: "Add More Video" }));
    const rank3Card = screen.getByRole("article", { name: "Video Rank 3" });
    expect(rank3Card).toBeInTheDocument();
    await user.click(within(rank3Card).getByRole("button", { name: "Delete Video Rank 3" }));
    expect(screen.queryByRole("article", { name: "Video Rank 3" })).not.toBeInTheDocument();

    // 4. Import Video A into Rank 1 and edit Rank 1 trim, volume, title, and position
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(
      within(rank1Card).getByRole("button", { name: "Browse local files for Video Rank 1" }),
    );
    await waitFor(() => {
      expect(within(rank1Card).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
        "video-a.mp4",
      );
    });

    const r1Start = within(rank1Card).getByLabelText("Video Rank 1 Start at seconds");
    await user.clear(r1Start);
    await user.type(r1Start, "1.0");
    fireEvent.blur(r1Start);

    const r1End = within(rank1Card).getByLabelText("Video Rank 1 End at seconds");
    await user.clear(r1End);
    await user.type(r1End, "4.0");
    fireEvent.blur(r1End);

    const r1Volume = within(rank1Card).getByLabelText("Video Rank 1 volume");
    fireEvent.change(r1Volume, { target: { value: "60" } });
    fireEvent.blur(r1Volume);

    const r1Top = within(rank1Card).getByLabelText("Video Rank 1 Top position");
    fireEvent.change(r1Top, { target: { value: "20" } });
    fireEvent.blur(r1Top);

    await user.click(within(rank1Card).getByRole("tab", { name: "Video Title" }));
    expect(within(rank1Card).getByTestId("rank-1-clip-label-editor").textContent).toBe(
      "Rank clip 01",
    );
    await user.click(
      within(rank1Card).getByRole("button", { name: "Increase Video Rank 1 title font size" }),
    );

    // 5. Expand Rank 2, import Video B, and verify Rank 2 keeps independent defaults (0.0s, 5.0s, 100%)
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });
    await user.click(within(rank2Card).getByRole("button", { name: "Video Rank 2" }));
    await user.click(
      within(rank2Card).getByRole("button", { name: "Browse local files for Video Rank 2" }),
    );
    await waitFor(() => {
      expect(within(rank2Card).getByLabelText("Video Rank 2 clip monitor")).toHaveTextContent(
        "video-b.mp4",
      );
    });
    expect(within(rank2Card).getByLabelText("Video Rank 2 Start at seconds")).toHaveValue(0);
    expect(within(rank2Card).getByLabelText("Video Rank 2 End at seconds")).toHaveValue(5);
    expect(within(rank2Card).getByLabelText("Video Rank 2 volume")).toHaveValue("100");

    // 6. Clicking Shuffle earlier already reversed the 2-clip playback order (#2 then #1);
    // verify keyboard-accessible reordering via Sync All -> ArrowUp puts #2 first cleanly!
    await user.click(screen.getByRole("button", { name: "Sync All" }));
    const rank2OrderItem = screen.getByTestId("playback-order-item-temp-slot-2");
    rank2OrderItem.focus();
    fireEvent.keyDown(rank2OrderItem, { key: "ArrowUp" });

    // 7. Click Save as Draft -> opens project creation form pre-filled with draft title
    await user.click(screen.getByRole("button", { name: "Save as Draft" }));
    const saveFormRegion = screen.getByRole("region", { name: "Save Draft as New Project" });
    expect(within(saveFormRegion).getByLabelText("Project Name")).toHaveValue("Top 2 Epic Clips");

    await user.click(within(saveFormRegion).getByRole("button", { name: "Create & Save Draft" }));

    // Verify complete temporary draft was submitted in one atomic IPC call
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        "create_project_from_ranking_draft",
        expect.objectContaining({
          input: expect.objectContaining({
            project: expect.objectContaining({ name: "Top 2 Epic Clips" }),
            ranking: expect.objectContaining({
              ranking_title: "Top 2 Epic Clips",
              background_color: "#111317",
              playback_mode: "shuffle",
            }),
            media_sources: expect.arrayContaining([
              expect.objectContaining({ file_path: LOCAL_VIDEO_A.canonical_path }),
              expect.objectContaining({ file_path: LOCAL_VIDEO_B.canonical_path }),
            ]),
            ranking_clips: expect.arrayContaining([
              expect.objectContaining({
                rank_number: 1,
                playback_order: 1,
                start_us: 1_000_000,
                end_us: 4_000_000,
                volume: 0.6,
                properties: expect.objectContaining({
                  position: expect.objectContaining({ top: 20 }),
                  title_style: expect.objectContaining({ font_size: 30 }),
                }),
              }),
              expect.objectContaining({
                rank_number: 2,
                playback_order: 0,
                start_us: 0,
                end_us: 5_000_000,
                volume: 1.0,
              }),
            ]),
          }),
        }),
      );
    });

    // 8. Switched to newly created active project, temporary draft cleared, success notice shown!
    expect(await screen.findByText('Saved draft as project "Top 2 Epic Clips".')).toBeInTheDocument();
    expect(useProjectStore.getState().activeProject?.config.id).toBe("proj-new-1");
    expect(useDraftRankingStore.getState().mediaAssets).toHaveLength(0);
    expect(useDraftRankingStore.getState().title).toBe("");
  });

  it("preserves the entire temporary draft and displays the actual error when project creation fails", async () => {
    const user = userEvent.setup();

    mockInvoke
      .mockResolvedValueOnce(null) // initial get_project_details
      .mockResolvedValueOnce(null) // importLocalMedia sync check
      .mockResolvedValueOnce({
        cancelled: false,
        accepted: [LOCAL_VIDEO_A],
        rejected: [],
      } satisfies PickLocalMediaResult)
      .mockRejectedValueOnce({
        code: "VALIDATION_ERROR",
        message: "A project folder named 'existing-name' already exists.",
        retryable: false,
      });

    render(<VideoRankingPage />);

    await user.type(screen.getByRole("textbox", { name: "Video Ranking Title" }), "Existing Name");
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(
      within(rank1Card).getByRole("button", { name: "Browse local files for Video Rank 1" }),
    );
    await waitFor(() => {
      expect(within(rank1Card).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
        "video-a.mp4",
      );
    });

    await user.click(screen.getByRole("button", { name: "Save as Draft" }));
    const saveFormRegion = screen.getByRole("region", { name: "Save Draft as New Project" });
    await user.click(within(saveFormRegion).getByRole("button", { name: "Create & Save Draft" }));

    // Error alert is displayed clearly AND the entire temporary draft remains 100% intact!
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("A project folder named 'existing-name' already exists.");
    expect(useProjectStore.getState().activeProject).toBeNull();
    expect(useDraftRankingStore.getState().title).toBe("Existing Name");
    expect(useDraftRankingStore.getState().mediaAssets).toHaveLength(1);
    expect(useDraftRankingStore.getState().clips[0]?.media_asset_id).toBeTruthy();
    expect(within(rank1Card).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
      "video-a.mp4",
    );
  });

  it("saves into an already active project without creating a new project, and isolates state on close and reopen", async () => {
    const user = userEvent.setup();
    const savedProject = makeSavedProjectDetails();
    useProjectStore.setState({ activeProject: savedProject });

    const updatedProject: ProjectDetails = {
      ...savedProject,
      ranking_config: {
        ...savedProject.ranking_config,
        title_text: "Updated Existing Draft",
        updated_at: "2026-12-11T12:15:00Z",
      },
    };

    mockInvoke
      .mockResolvedValueOnce(updatedProject) // save_project_draft
      .mockResolvedValueOnce(null) // close_project
      .mockResolvedValueOnce(updatedProject); // open_project

    render(<VideoRankingPage />);

    const titleInput = screen.getByRole("textbox", { name: "Video Ranking Title" });
    titleInput.focus();
    fireEvent.keyDown(titleInput, { key: "a", metaKey: true });
    fireEvent.keyDown(titleInput, { key: "Backspace" });
    await user.type(titleInput, "Updated Existing Draft");

    // Clicking Save as Draft on an active project calls save_project_draft (NEVER create_project_from_ranking_draft)
    await user.click(screen.getByRole("button", { name: "Save as Draft" }));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith(
        "save_project_draft",
        expect.objectContaining({
          input: expect.objectContaining({ ranking_title: "Updated Existing Draft" }),
        }),
      );
    });
    expect(mockInvoke).not.toHaveBeenCalledWith(
      "create_project_from_ranking_draft",
      expect.anything(),
    );

    // Close active project -> returns cleanly to fresh empty temporary draft without leaking saved project clips
    await user.click(screen.getByRole("button", { name: "Close active project" }));
    await waitFor(() => {
      expect(useProjectStore.getState().activeProject).toBeNull();
    });
    expect(screen.getByText("Unsaved Draft")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent("");
    expect(
      within(screen.getByRole("article", { name: "Video Rank 1" })).getByText("No clip loaded"),
    ).toBeInTheDocument();

    // Reopen saved project -> restores title, Project Media, ranking slots, and independent clip settings
    await useProjectStore.getState().openProject("proj-new-1");
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent(
        "Updated Existing Draft",
      );
      const r1 = screen.getByRole("article", { name: "Video Rank 1" });
      expect(within(r1).getByLabelText("Video Rank 1 clip monitor")).toHaveTextContent(
        "video-a.mp4",
      );
      expect(within(r1).getByLabelText("Video Rank 1 Start at seconds")).toHaveValue(1);
      expect(within(r1).getByLabelText("Video Rank 1 End at seconds")).toHaveValue(4);
      expect(within(r1).getByLabelText("Video Rank 1 volume")).toHaveValue("60");
    });
  });
});
