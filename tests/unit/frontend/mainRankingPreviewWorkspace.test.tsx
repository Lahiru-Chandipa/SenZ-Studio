import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type RankingClip,
  type RankingClipProperties,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const mockInvoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => true,
}));

const GRANT_1 = "1".repeat(64);
const GRANT_2 = "2".repeat(64);
const GRANT_3 = "3".repeat(64);
const GRANT_IMG = "4".repeat(64);

function makeAsset(overrides: Partial<MediaAsset> & { id: string }): MediaAsset {
  return {
    kind: "video",
    display_name: `${overrides.id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/tmp/fixtures/${overrides.id}.mp4`,
    file_size_bytes: 2_097_152,
    content_hash: `hash-${overrides.id}`,
    duration_us: 10_000_000,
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
    imported_at: "2026-04-12T10:00:00Z",
    ...overrides,
  };
}

function makeClip(
  overrides: Partial<RankingClip> & { id: string; rank_number: number; playback_order: number },
  propsOverride?: Partial<RankingClipProperties>,
): RankingClip {
  const properties: RankingClipProperties = {
    ...DEFAULT_RANKING_CLIP_PROPERTIES,
    ...propsOverride,
  };
  return {
    ranking_config_id: "rc-1",
    media_asset_id: null,
    start_us: 0,
    end_us: 0,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(properties),
    created_at: "2026-04-12T10:00:00Z",
    updated_at: "2026-04-12T10:00:00Z",
    ...overrides,
  };
}

function makeProject(
  id: string,
  name: string,
  assets: MediaAsset[],
  clips: RankingClip[],
  overrides?: {
    width?: number;
    height?: number;
    titleText?: string;
    backgroundColor?: string;
    videoHeightPercent?: number;
    customPlaybackOrder?: boolean;
    playbackMode?: "manual" | "shuffle";
  },
): ProjectDetails {
  const width = overrides?.width ?? 1080;
  const height = overrides?.height ?? 1920;
  const bg = overrides?.backgroundColor ?? "#12131A";
  const now = "2026-04-12T10:00:00Z";
  return {
    summary: {
      id,
      name,
      project_dir: `/tmp/projects/${id}`,
      width,
      height,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      last_opened_at: now,
      created_at: now,
      updated_at: now,
    },
    config: {
      id,
      name,
      width,
      height,
      fps: { num: 30, den: 1 },
      background_color: bg,
      settings_json: "{}",
      created_at: now,
      updated_at: now,
    },
    ranking_config: {
      id: `rc-${id}`,
      project_id: id,
      title_text: overrides?.titleText ?? "Top Weather Clips",
      title_style_json: '{"schemaVersion":1}',
      video_height_percent: overrides?.videoHeightPercent ?? 80,
      background_color: bg,
      enable_caption: false,
      custom_playback_order: overrides?.customPlaybackOrder ?? false,
      playback_mode: overrides?.playbackMode ?? "manual",
      updated_at: now,
    },
    ranking_clips: clips,
    media_assets: assets,
    schema_version: 3,
  };
}

function makeReadySource(
  grantId: string,
  scope: "project" | "temporary_draft" = "project",
  kind: "video" | "image" | "audio" = "video",
  format: "mp4" | "png" | "mp3" = "mp4",
  mimeType = "video/mp4",
): MediaPlaybackSource {
  return {
    status: "ready",
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    scope,
    kind,
    format,
    mime_type: mimeType,
    file_size_bytes: 2_097_152,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
  };
}

describe("Milestone 4 Stage 3 Phase 2C — Integrated VideoRankingPage Main Ranking Preview", () => {
  let playSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;
  let loadSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockInvoke.mockReset();
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    usePlaybackStore.getState().resetPlayback();

    playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    loadSpy = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });

  afterEach(() => {
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    loadSpy.mockRestore();
    vi.useRealTimers();
  });

  it("1 & 2 & 14. renders Main Ranking Preview in empty temporary draft workspace and updates live title/settings", async () => {
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "get_project_details") return Promise.resolve(null);
      return Promise.resolve(null);
    });

    render(<VideoRankingPage />);

    const previewAside = screen.getByLabelText("Preview panel");
    expect(within(previewAside).getByText("Preview Empty")).toBeInTheDocument();
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:00",
    );
    expect(within(previewAside).getByRole("button", { name: "Play preview" })).toBeDisabled();
    expect(within(previewAside).getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1080:1920",
    );

    // Typing a global ranking title in temporary draft reflects live in the preview stage
    const titleEditor = screen.getByRole("textbox", { name: "Video Ranking Title" });
    titleEditor.focus();
    fireEvent.paste(titleEditor, {
      clipboardData: { getData: () => "Top 3 Draft Clips" },
    });
    expect(within(previewAside).getByTestId("preview-ranking-title").textContent).toBe(
      "Top 3 Draft Clips",
    );
  });

  it("3 & 6 & 7 & 8 & 9. plays multi-video sequence, enforces Main Preview <-> Clip Monitor mutual exclusion, preserves playback on passive slot select, and seeks across segments", async () => {
    const vid1 = makeAsset({ id: "asset-1", display_name: "storm1.mp4", duration_us: 10_000_000 });
    const vid2 = makeAsset({ id: "asset-2", display_name: "storm2.mp4", duration_us: 10_000_000 });
    const clips = [
      makeClip({
        id: "clip-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: vid1.id,
        start_us: 1_000_000,
        end_us: 4_000_000, // 3.0s
        volume: 0.85,
        title_text: "Storm One",
      }),
      makeClip({
        id: "clip-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: vid2.id,
        start_us: 2_000_000,
        end_us: 6_000_000, // 4.0s
        volume: 0.5,
        title_text: "Storm Two",
      }),
    ];

    useProjectStore.setState({
      activeProject: makeProject("proj-1", "Weather Ranking", [vid1, vid2], clips),
    });

    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (cmd === "resolve_media_playback_source") {
        if (args?.input?.asset_id === "asset-1") return Promise.resolve(makeReadySource(GRANT_1));
        if (args?.input?.asset_id === "asset-2") return Promise.resolve(makeReadySource(GRANT_2));
      }
      return Promise.resolve(null);
    });

    render(<VideoRankingPage />);

    const previewAside = screen.getByLabelText("Preview panel");
    const mainVideo1 = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:07",
    );

    // Wait for Clip Monitor 1 to also resolve
    const clipMonitor1 = (await screen.findByLabelText(
      "Video Rank 1 video player",
    )) as HTMLVideoElement;
    fireEvent.canPlay(clipMonitor1);

    // 8a. Start Clip Monitor playback -> then click Main Preview Play -> Clip Monitor MUST pause
    fireEvent.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
    await waitFor(() => expect(usePlaybackStore.getState().activePlaybackClipId).toBe("clip-1"));

    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(mainVideo1);
    await waitFor(() => {
      expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");
      expect(usePlaybackStore.getState().activePlaybackClipId).toBeNull();
    });

    // 9. Passively expanding/selecting Video Rank 2 MUST NOT interrupt Main Ranking Preview!
    fireEvent.click(
      within(screen.getByLabelText("Video Rank 2")).getByRole("button", {
        name: /^Video Rank 2/i,
      }),
    );
    expect(usePlaybackStore.getState().selectedClipId).toBe("clip-2");
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");
    expect(within(previewAside).getByRole("button", { name: "Pause preview" })).toBeInTheDocument();

    // 3. Advance from Clip 1 End-at (4.0s) into Clip 2 automatically
    mainVideo1.currentTime = 4.0;
    fireEvent.timeUpdate(mainVideo1);

    const mainVideo2 = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 2",
    )) as HTMLVideoElement;
    expect(within(previewAside).getByTestId("preview-ladder-rank-1")).toBeInTheDocument();
    expect(within(previewAside).getByTestId("preview-ladder-rank-2")).toBeInTheDocument();
    expect(within(previewAside).getByTestId("preview-active-clip-title").textContent).toBe(
      "Storm Two",
    );
    fireEvent.canPlay(mainVideo2);
    await waitFor(() => expect(mainVideo2.currentTime).toBeCloseTo(2.0, 3));

    // 8b. Clicking Play on Clip Monitor (Video Rank 2) immediately pauses Main Ranking Preview
    const clipMonitor2 = (await screen.findByLabelText(
      "Video Rank 2 video player",
    )) as HTMLVideoElement;
    fireEvent.canPlay(clipMonitor2);
    fireEvent.click(screen.getByRole("button", { name: "Play Video Rank 2" }));
    await waitFor(() => {
      expect(usePlaybackStore.getState().activePlaybackSurface).toBe("clip-monitor");
      expect(within(previewAside).getByRole("button", { name: "Play preview" })).toBeInTheDocument();
    });

    // 6 & 7. Seek across segment boundary back into Clip 1 (1.5s global -> 2.5s local) and resume/restart
    const seekInput = within(previewAside).getByLabelText("Seek preview");
    fireEvent.change(seekInput, { target: { value: "1500000" } });
    const mainVideo1Again = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    fireEvent.loadedMetadata(mainVideo1Again);
    expect(mainVideo1Again.currentTime).toBeCloseTo(2.5, 3);

    // Home key restarts to 0:00
    fireEvent.keyDown(seekInput, { key: "Home" });
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:07",
    );
  });

  it("4 & 5. handles video followed by still image (3.0s default) and consecutive slots sharing the same asset", async () => {
    const sharedVid = makeAsset({ id: "asset-shared", duration_us: 12_000_000 });
    const stillImg = makeAsset({
      id: "asset-img",
      kind: "image",
      display_name: "cover.png",
      duration_us: null,
      has_audio: false,
    });
    const clips = [
      makeClip({
        id: "clip-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: sharedVid.id,
        start_us: 0,
        end_us: 2_000_000,
      }),
      makeClip({
        id: "clip-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: sharedVid.id,
        start_us: 5_000_000,
        end_us: 7_000_000,
      }),
      makeClip({
        id: "clip-3",
        rank_number: 3,
        playback_order: 2,
        media_asset_id: stillImg.id,
        start_us: 0,
        end_us: 0, // 3.0s default
      }),
    ];

    useProjectStore.setState({
      activeProject: makeProject("proj-1", "Mixed Sequence", [sharedVid, stillImg], clips),
    });

    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (cmd === "resolve_media_playback_source") {
        if (args?.input?.asset_id === "asset-shared") {
          return Promise.resolve(makeReadySource(GRANT_1));
        }
        if (args?.input?.asset_id === "asset-img") {
          return Promise.resolve(makeReadySource(GRANT_IMG, "project", "image", "png", "image/png"));
        }
      }
      return Promise.resolve(null);
    });

    render(<VideoRankingPage />);

    const previewAside = screen.getByLabelText("Preview panel");
    // Total = 2s + 2s + 3s = 7s
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:07",
    );

    const mainVideo = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;

    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(mainVideo);
    await waitFor(() => expect(playSpy).toHaveBeenCalled());

    // Transition Clip 1 -> Clip 2 (same asset, warm decoder, no load())
    loadSpy.mockClear();
    mainVideo.currentTime = 2.0;
    fireEvent.timeUpdate(mainVideo);

    await waitFor(() => {
      expect(
        within(previewAside).getByLabelText("Main preview video player for Video Rank 2"),
      ).toBeInTheDocument();
      expect(mainVideo.currentTime).toBeCloseTo(5.0, 3);
    });
    expect(loadSpy).not.toHaveBeenCalled();

    // Transition Clip 2 (video) -> Clip 3 (still image)
    mainVideo.currentTime = 7.0;
    fireEvent.timeUpdate(mainVideo);

    const previewImg = await within(previewAside).findByLabelText(
      "Main preview image for Video Rank 3",
    );
    expect(previewImg).toHaveAttribute("src", `senzmedia://localhost/${GRANT_IMG}`);
    expect(within(previewAside).getByTestId("preview-ladder-rank-1")).toBeInTheDocument();
    expect(within(previewAside).getByTestId("preview-ladder-rank-2")).toBeInTheDocument();
    expect(within(previewAside).getByTestId("preview-ladder-rank-3")).toBeInTheDocument();
  });

  it("10 & 11 & 12. handles deleting currently playing asset, deleting future sequence asset, asset replacement, and re-importing after Delete All", async () => {
    const vid1 = makeAsset({ id: "asset-1", display_name: "clip1.mp4", duration_us: 6_000_000 });
    const vid2 = makeAsset({ id: "asset-2", display_name: "clip2.mp4", duration_us: 4_000_000 });
    const vid3 = makeAsset({ id: "asset-3", display_name: "clip3.mp4", duration_us: 5_000_000 });

    const clip1 = makeClip({
      id: "clip-1",
      rank_number: 1,
      playback_order: 0,
      media_asset_id: vid1.id,
      start_us: 0,
      end_us: 6_000_000,
    });
    const clip2 = makeClip({
      id: "clip-2",
      rank_number: 2,
      playback_order: 1,
      media_asset_id: vid2.id,
      start_us: 0,
      end_us: 4_000_000,
    });

    useProjectStore.setState({
      activeProject: makeProject("proj-1", "Deletion Lifecycle", [vid1, vid2, vid3], [clip1, clip2]),
    });

    mockInvoke.mockImplementation(
      (cmd: string, args?: { input?: { asset_id?: string; clip_id?: string; media_asset_id?: string | null } }) => {
        if (cmd === "resolve_media_playback_source") {
          if (args?.input?.asset_id === "asset-1") return Promise.resolve(makeReadySource(GRANT_1));
          if (args?.input?.asset_id === "asset-2") return Promise.resolve(makeReadySource(GRANT_2));
          if (args?.input?.asset_id === "asset-3") return Promise.resolve(makeReadySource(GRANT_3));
        }
        if (cmd === "remove_project_media_asset" && args?.input?.asset_id === "asset-2") {
          return Promise.resolve({
            removed_asset_ids: ["asset-2"],
            affected_clip_ids: ["clip-2"],
            media_assets: [vid1, vid3],
            ranking_clips: [
              clip1,
              { ...clip2, media_asset_id: null, start_us: 0, end_us: 0 },
            ],
          });
        }
        if (cmd === "assign_media_to_ranking_clip" && args?.input?.clip_id === "clip-1") {
          return Promise.resolve({
            ...clip1,
            media_asset_id: "asset-3",
            start_us: 0,
            end_us: 5_000_000,
          });
        }
        if (cmd === "remove_all_project_media_assets") {
          return Promise.resolve({
            removed_asset_ids: ["asset-1", "asset-3"],
            affected_clip_ids: ["clip-1"],
            media_assets: [],
            ranking_clips: [
              { ...clip1, media_asset_id: null, start_us: 0, end_us: 0 },
              { ...clip2, media_asset_id: null, start_us: 0, end_us: 0 },
            ],
          });
        }
        return Promise.resolve(null);
      },
    );

    render(<VideoRankingPage />);

    const previewAside = screen.getByLabelText("Preview panel");
    const mainVideo = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;

    // Start playing Rank 1 (total 10s = 6s + 4s)
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:10",
    );
    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(mainVideo);
    await waitFor(() => expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview"));

    // 11. Delete FUTURE sequence asset (asset-2 assigned to Rank 2) while Rank 1 is playing!
    pauseSpy.mockClear();
    await act(async () => {
      await useProjectStore.getState().removeProjectMediaAsset("asset-2", true);
    });
    await waitFor(() => {
      expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
      expect(pauseSpy).toHaveBeenCalled();
      expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
        "0:00 / 0:06",
      );
    });

    // 12. Resume playing Rank 1, then REPLACE Rank 1's asset with asset-3 -> stops stale playback and loads asset-3
    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    await waitFor(() => expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview"));

    await act(async () => {
      await useProjectStore.getState().assignMediaToSlot("clip-1", "asset-3");
    });

    const replacedVideo = await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    );
    expect(replacedVideo).toHaveAttribute("src", `senzmedia://localhost/${GRANT_3}`);
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:05",
    );

    // 10. Play again, then Delete All (removing currently playing asset-3) -> Preview Empty + clean stop
    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(replacedVideo);
    await waitFor(() => expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview"));

    await act(async () => {
      await useProjectStore.getState().removeAllProjectMediaAssets(true);
    });

    expect(within(previewAside).getByText("Preview Empty")).toBeInTheDocument();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");

    // Re-importing and assigning a fresh asset after Delete All works cleanly with fresh grant!
    const freshVid = makeAsset({ id: "asset-reimported", duration_us: 3_000_000 });
    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (cmd === "resolve_media_playback_source" && args?.input?.asset_id === "asset-reimported") {
        return Promise.resolve(makeReadySource(GRANT_2));
      }
      return Promise.resolve(null);
    });

    act(() => {
      useProjectStore.setState((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              media_assets: [freshVid],
              ranking_clips: [
                { ...clip1, media_asset_id: freshVid.id, start_us: 0, end_us: 3_000_000 },
                { ...clip2, media_asset_id: null, start_us: 0, end_us: 0 },
              ],
            }
          : null,
      }));
    });

    const reimportedVideo = await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    );
    expect(reimportedVideo).toHaveAttribute("src", `senzmedia://localhost/${GRANT_2}`);
    expect(within(previewAside).getByTestId("main-preview-timecode").textContent).toBe(
      "0:00 / 0:03",
    );
  });

  it("13 & 15 & 16. handles project switching, project closing, missing/unsupported media, and unmount cleanup", async () => {
    const missingVid = makeAsset({ id: "asset-missing", is_missing: true, duration_us: 5_000_000 });
    const mkvVid = makeAsset({ id: "asset-mkv", display_name: "raw.mkv", duration_us: 4_000_000 });
    const mp4Vid = makeAsset({ id: "asset-mp4", display_name: "ok.mp4", duration_us: 3_000_000 });

    const projA = makeProject(
      "proj-a",
      "Project A",
      [missingVid, mkvVid, mp4Vid],
      [
        makeClip({
          id: "a-1",
          rank_number: 1,
          playback_order: 0,
          media_asset_id: missingVid.id,
          end_us: 5_000_000,
        }),
        makeClip({
          id: "a-2",
          rank_number: 2,
          playback_order: 1,
          media_asset_id: mkvVid.id,
          end_us: 4_000_000,
        }),
        makeClip({
          id: "a-3",
          rank_number: 3,
          playback_order: 2,
          media_asset_id: mp4Vid.id,
          end_us: 3_000_000,
        }),
      ],
    );

    const projBVid = makeAsset({ id: "b-vid", display_name: "landscape.mp4", duration_us: 8_000_000 });
    const projB = makeProject(
      "proj-b",
      "Project B (16:9)",
      [projBVid],
      [
        makeClip({
          id: "b-1",
          rank_number: 1,
          playback_order: 0,
          media_asset_id: projBVid.id,
          end_us: 8_000_000,
        }),
      ],
      { width: 1920, height: 1080 },
    );

    useProjectStore.setState({ activeProject: projA });

    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string }; projectId?: string }) => {
      if (cmd === "resolve_media_playback_source") {
        if (args?.input?.asset_id === "asset-mkv") {
          return Promise.resolve({
            status: "unsupported_preview",
            url: null,
            grant_id: null,
            scope: "project",
            kind: "video",
            format: "mkv",
            mime_type: "video/x-matroska",
            file_size_bytes: 1_000_000,
            native_preview_support: "unsupported",
            unsupported_reason: "MKV is not natively supported in WKWebView.",
            error_code: "PREVIEW_FORMAT_UNSUPPORTED",
            error_message: "MKV is not natively supported in WKWebView.",
          } satisfies MediaPlaybackSource);
        }
        if (args?.input?.asset_id === "asset-mp4") return Promise.resolve(makeReadySource(GRANT_1));
        if (args?.input?.asset_id === "b-vid") return Promise.resolve(makeReadySource(GRANT_2));
      }
      if (cmd === "open_project" && args?.projectId === "proj-b") {
        return Promise.resolve(projB);
      }
      if (cmd === "close_project") {
        return Promise.resolve(null);
      }
      return Promise.resolve(null);
    });

    const { unmount } = render(<VideoRankingPage />);

    const previewAside = screen.getByLabelText("Preview panel");

    // 15. Missing slot 1 is excluded statically; slot 2 (MKV) shows Preview Unsupported while paused,
    // and clicking Play skips MKV cleanly to playable Rank 3 (ok.mp4)!
    expect(await within(previewAside).findByText("Preview Unsupported")).toBeInTheDocument();
    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));

    const playableRank3 = await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 3",
    );
    expect(playableRank3).toHaveAttribute("src", `senzmedia://localhost/${GRANT_1}`);
    expect(within(previewAside).getByTestId("preview-skipped-notice").textContent).toContain(
      "Skipped Video Rank 2 (Preview Unsupported)",
    );

    // 13a. Switching project while playing stops old playback, updates aspect ratio to 16:9, and loads Project B
    await act(async () => {
      await useProjectStore.getState().openProject("proj-b");
    });

    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
    expect(within(previewAside).getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1920:1080",
    );
    const projBVideo = await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    );
    expect(projBVideo).toHaveAttribute("src", `senzmedia://localhost/${GRANT_2}`);

    // Start playing Project B, then click Close Active Project -> resets cleanly to empty draft Preview Empty
    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(projBVideo);
    await waitFor(() => expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview"));

    fireEvent.click(screen.getByRole("button", { name: "Close active project" }));
    await waitFor(() => {
      expect(within(previewAside).getByText("Preview Empty")).toBeInTheDocument();
      expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
    });

    // 16. Verify unmount cleanup on an active session releases decoder cleanly
    act(() => {
      useProjectStore.setState({ activeProject: projB });
    });
    await within(previewAside).findByLabelText("Main preview video player for Video Rank 1");
    loadSpy.mockClear();
    unmount();
    expect(loadSpy).toHaveBeenCalled();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
  });
});
