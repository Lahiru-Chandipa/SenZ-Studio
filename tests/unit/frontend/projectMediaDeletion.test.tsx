import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => mockIsTauri(),
}));

import { ProjectMediaStrip } from "../../../src/features/video-ranking/ProjectMediaStrip";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import { DEFAULT_RANKING_CLIP_PROPERTIES, type RankingClip } from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const ASSET_1: MediaAsset = {
  id: "asset-del-1",
  kind: "video",
  display_name: "clip-alpha.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/clip-alpha.mp4",
  file_size_bytes: 5_000_000,
  content_hash: "a".repeat(64),
  duration_us: 8_000_000,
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
  imported_at: "2026-12-13T00:00:00Z",
};

const ASSET_2: MediaAsset = {
  ...ASSET_1,
  id: "asset-del-2",
  display_name: "clip-beta.mov",
  file_path: "/Users/test/Videos/clip-beta.mov",
  content_hash: "b".repeat(64),
  duration_us: 12_000_000,
};

function makeClip(
  id: string,
  rankNumber: number,
  assetId: string | null,
  endUs: number,
): RankingClip {
  return {
    id,
    ranking_config_id: "rc-del",
    rank_number: rankNumber,
    playback_order: rankNumber - 1,
    media_asset_id: assetId,
    start_us: assetId ? 1_000_000 : 0,
    end_us: endUs,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
  };
}

function makeProject(assets: MediaAsset[], clips: RankingClip[]): ProjectDetails {
  return {
    summary: {
      id: "proj-del",
      name: "Media Deletion QA",
      project_dir: "/tmp/senz/projects/media-del",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      last_opened_at: "2026-12-13T00:00:00Z",
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    },
    config: {
      id: "proj-del",
      name: "Media Deletion QA",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify({ schemaVersion: 1 }),
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    },
    ranking_config: {
      id: "rc-del",
      project_id: "proj-del",
      title_text: "Top Clips",
      title_style_json: JSON.stringify({ schemaVersion: 1 }),
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: true,
      playback_mode: "manual",
      updated_at: "2026-12-13T00:00:00Z",
    },
    ranking_clips: clips,
    media_assets: assets,
    schema_version: 3,
  };
}

describe("Task 3: Project Media Individual Delete & Delete All", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    usePlaybackStore.getState().resetPlayback();
  });

  it("confirms affected ranking slots, removes an individual persisted project asset safely, and clears active/pending playback", async () => {
    const user = userEvent.setup();
    const initialClips = [
      makeClip("clip-1", 1, ASSET_1.id, 6_000_000),
      makeClip("clip-2", 2, ASSET_2.id, 9_000_000),
    ];
    const project = makeProject([ASSET_1, ASSET_2], initialClips);
    useProjectStore.setState({ activeProject: project });
    usePlaybackStore.getState().requestPlayForClip("clip-1", ASSET_1.id);
    usePlaybackStore.getState().setActivePlaybackClip("clip-1");

    const updatedClip1 = makeClip("clip-1", 1, null, 0);
    mockInvoke.mockResolvedValueOnce({
      removed_asset_ids: [ASSET_1.id],
      affected_clip_ids: ["clip-1"],
      media_assets: [ASSET_2],
      ranking_clips: [updatedClip1, initialClips[1]!],
    });

    const { rerender } = render(
      <ProjectMediaStrip
        projectName={project.config.name}
        isTemporarySession={false}
        assets={project.media_assets}
        rankingClips={project.ranking_clips}
      />,
    );

    // Expand Project Media strip
    await user.click(screen.getByRole("button", { name: "Toggle Project Media" }));

    // Click Delete on ASSET_1 -> accessible confirmation dialog lists affected Video Rank 1 & safety note
    await user.click(
      screen.getByRole("button", { name: `Remove ${ASSET_1.display_name} from Project Media` }),
    );
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Video Rank 1");
    expect(dialog).toHaveTextContent(/NOT be deleted/i);

    // Cancel first -> makes zero IPC calls
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();

    // Open again and Confirm -> invokes remove_project_media_asset and updates store + playback
    await user.click(
      screen.getByRole("button", { name: `Remove ${ASSET_1.display_name} from Project Media` }),
    );
    const confirmDialog = screen.getByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "Remove Asset" }));

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("remove_project_media_asset", {
        input: { asset_id: ASSET_1.id, unassign_ranking_slots: true },
      });
    });

    const afterState = useProjectStore.getState();
    expect(afterState.activeProject?.media_assets).toEqual([ASSET_2]);
    expect(afterState.activeProject?.ranking_clips[0]?.media_asset_id).toBeNull();
    expect(afterState.activeProject?.ranking_clips[0]?.end_us).toBe(0);
    expect(usePlaybackStore.getState().activePlaybackClipId).toBeNull();
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();

    // Now test Delete All on the remaining asset
    mockInvoke.mockResolvedValueOnce({
      removed_asset_ids: [ASSET_2.id],
      affected_clip_ids: ["clip-2"],
      media_assets: [],
      ranking_clips: [updatedClip1, makeClip("clip-2", 2, null, 0)],
    });

    rerender(
      <ProjectMediaStrip
        projectName={project.config.name}
        isTemporarySession={false}
        assets={afterState.activeProject!.media_assets}
        rankingClips={afterState.activeProject!.ranking_clips}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete all Project Media assets" }));
    const deleteAllDialog = screen.getByRole("alertdialog");
    expect(deleteAllDialog).toHaveTextContent("Video Rank 2");
    expect(deleteAllDialog).toHaveTextContent(/NOT be deleted/i);
    await user.click(within(deleteAllDialog).getByRole("button", { name: "Delete All Assets" }));

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("remove_all_project_media_assets", {
        input: { unassign_ranking_slots: true },
      });
    });

    expect(useProjectStore.getState().activeProject?.media_assets).toEqual([]);
    expect(useProjectStore.getState().activeProject?.ranking_clips[1]?.media_asset_id).toBeNull();
  });

  it("supports individual removal and Delete All in temporary draft mode, revoking temporary grants safely", async () => {
    const user = userEvent.setup();
    const draftClip1 = makeClip("temp-slot-1", 1, ASSET_1.id, 5_000_000);
    const draftClip2 = makeClip("temp-slot-2", 2, ASSET_2.id, 7_000_000);
    useDraftRankingStore.setState({
      mediaAssets: [ASSET_1, ASSET_2],
      clips: [draftClip1, draftClip2],
    });
    usePlaybackStore.getState().requestPlayForClip("temp-slot-1", ASSET_1.id);
    mockInvoke.mockResolvedValue(true);

    const { rerender } = render(
      <ProjectMediaStrip
        projectName={null}
        isTemporarySession={true}
        assets={useDraftRankingStore.getState().mediaAssets}
        rankingClips={useDraftRankingStore.getState().clips}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Toggle Project Media" }));
    await user.click(
      screen.getByRole("button", { name: `Remove ${ASSET_1.display_name} from Project Media` }),
    );
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove Asset" }));

    expect(useDraftRankingStore.getState().mediaAssets).toEqual([ASSET_2]);
    expect(useDraftRankingStore.getState().clips[0]?.media_asset_id).toBeNull();
    expect(useDraftRankingStore.getState().clips[0]?.start_us).toBe(0);
    expect(useDraftRankingStore.getState().clips[0]?.end_us).toBe(0);
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(mockInvoke).toHaveBeenCalledWith("revoke_temporary_playback_grant_for_path", {
      canonicalPath: ASSET_1.file_path,
    });

    // Delete All in temporary draft mode
    mockInvoke.mockResolvedValueOnce(1);
    rerender(
      <ProjectMediaStrip
        projectName={null}
        isTemporarySession={true}
        assets={useDraftRankingStore.getState().mediaAssets}
        rankingClips={useDraftRankingStore.getState().clips}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete all Project Media assets" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete All Assets" }),
    );

    expect(useDraftRankingStore.getState().mediaAssets).toEqual([]);
    expect(useDraftRankingStore.getState().clips[1]?.media_asset_id).toBeNull();
    expect(mockInvoke).toHaveBeenCalledWith("revoke_temporary_playback_grants");
  });
});
