import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => mockIsTauri(),
}));

import { ClipMonitorPlayer } from "../../../src/features/video-ranking/ClipMonitorPlayer";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import { DEFAULT_RANKING_CLIP_PROPERTIES, type RankingClip } from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const GRANT_1 = "1".repeat(64);
const GRANT_2 = "2".repeat(64);
const GRANT_3 = "3".repeat(64);

const VIDEO_ASSET_1: MediaAsset = {
  id: "asset-slot-1",
  kind: "video",
  display_name: "rank-one.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/rank-one.mp4",
  file_size_bytes: 4_000_000,
  content_hash: "a".repeat(64),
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
  imported_at: "2026-12-13T00:00:00Z",
};

const VIDEO_ASSET_2: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-slot-2",
  display_name: "rank-two.mov",
  file_path: "/Users/test/Videos/rank-two.mov",
  content_hash: "b".repeat(64),
  duration_us: 14_000_000,
};

const VIDEO_ASSET_3: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-slot-3",
  display_name: "rank-three.mp4",
  file_path: "/Users/test/Videos/rank-three.mp4",
  content_hash: "c".repeat(64),
  duration_us: 8_000_000,
};

const IMAGE_ASSET: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-img-1",
  kind: "image",
  display_name: "card.png",
  file_path: "/Users/test/Images/card.png",
  content_hash: "d".repeat(64),
  duration_us: null,
  has_audio: false,
  codec_name: "png",
};

function makeReadySource(
  grantId: string,
  overrides: Partial<MediaPlaybackSource> = {},
): MediaPlaybackSource {
  return {
    status: "ready",
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    scope: "project",
    kind: "video",
    format: "mp4",
    mime_type: "video/mp4",
    file_size_bytes: 4_000_000,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
    ...overrides,
  };
}

function makeClip(
  id: string,
  rankNumber: number,
  assetId: string | null,
  startUs: number,
  endUs: number,
): RankingClip {
  return {
    id,
    ranking_config_id: "rc-part3",
    rank_number: rankNumber,
    playback_order: rankNumber - 1,
    media_asset_id: assetId,
    start_us: startUs,
    end_us: endUs,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
  };
}

function makeProject(clips: RankingClip[], assets: MediaAsset[]): ProjectDetails {
  return {
    summary: {
      id: "proj-part3",
      name: "Part 3 QA",
      project_dir: "/tmp/senz/projects/part3-qa",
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
      id: "proj-part3",
      name: "Part 3 QA",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify({ schemaVersion: 1 }),
      created_at: "2026-12-13T00:00:00Z",
      updated_at: "2026-12-13T00:00:00Z",
    },
    ranking_config: {
      id: "rc-part3",
      project_id: "proj-part3",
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

function mockDefaultPlaybackInvoke() {
  mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
    if (cmd === "resolve_media_playback_source") {
      if (args?.input?.asset_id === VIDEO_ASSET_1.id) {
        return Promise.resolve(makeReadySource(GRANT_1));
      }
      if (args?.input?.asset_id === VIDEO_ASSET_2.id) {
        return Promise.resolve(
          makeReadySource(GRANT_2, { format: "mov", mime_type: "video/quicktime" }),
        );
      }
      if (args?.input?.asset_id === VIDEO_ASSET_3.id) {
        return Promise.resolve(makeReadySource(GRANT_3));
      }
      if (args?.input?.asset_id === IMAGE_ASSET.id) {
        return Promise.resolve(
          makeReadySource(GRANT_3, { kind: "image", format: "png", mime_type: "image/png" }),
        );
      }
    }
    return Promise.resolve(null);
  });
}

describe("Milestone 4 Stage 2 Part 3: Single-Click Playback After Switching Ranking Slots", () => {
  const playSpy = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const pauseSpy = vi.fn();
  const loadSpy = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    playSpy.mockImplementation(() => Promise.resolve());
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    usePlaybackStore.getState().resetPlayback();

    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: playSpy,
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value: pauseSpy,
    });
    Object.defineProperty(HTMLMediaElement.prototype, "load", {
      configurable: true,
      value: loadSpy,
    });
  });

  it("1 & 2 & 3. clicking Play on an unselected slot selects it, waits for canplay (not loadedmetadata alone), applies exact trimStartUs, and starts playback on a single click", async () => {
    const user = userEvent.setup();
    const project = makeProject(
      [
        makeClip("clip-1", 1, VIDEO_ASSET_1.id, 0, 10_000_000),
        makeClip("clip-2", 2, VIDEO_ASSET_2.id, 2_500_000, 10_000_000),
      ],
      [VIDEO_ASSET_1, VIDEO_ASSET_2],
    );
    useProjectStore.setState({ activeProject: project });
    mockDefaultPlaybackInvoke();

    render(<VideoRankingPage />);

    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });

    // Rank 1 is initially selected; expand Rank 2 (selects Rank 2, must NOT autoplay),
    // then click Rank 1's monitor to select Rank 1 while BOTH cards stay expanded.
    await user.click(within(rank2Card).getByRole("button", { name: /^Video Rank 2/i }));
    const rank2InitialVideo = (await within(rank2Card).findByLabelText(
      "Video Rank 2 video player",
    )) as HTMLVideoElement;
    fireEvent.loadedMetadata(rank2InitialVideo);
    fireEvent.canPlay(rank2InitialVideo);
    expect(playSpy).not.toHaveBeenCalled();

    await user.click(within(rank1Card).getByLabelText("Video Rank 1 clip monitor"));
    await within(rank1Card).findByLabelText("Video Rank 1 video player");
    expect(usePlaybackStore.getState().selectedClipId).toBe("clip-1");
    expect(playSpy).not.toHaveBeenCalled();

    // Single click on Rank 2's Play button while Rank 2 is UNSELECTED
    await user.click(within(rank2Card).getByRole("button", { name: "Play Video Rank 2" }));

    expect(usePlaybackStore.getState().selectedClipId).toBe("clip-2");
    expect(usePlaybackStore.getState().pendingPlayRequest).toMatchObject({
      clipId: "clip-2",
      assetId: VIDEO_ASSET_2.id,
    });

    const rank2Video = (await within(rank2Card).findByLabelText(
      "Video Rank 2 video player",
    )) as HTMLVideoElement;
    expect(rank2Video.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_2}`);
    expect(rank2Video.getAttribute("preload")).toBe("auto");

    // Firing loadedmetadata alone (readyState < HAVE_FUTURE_DATA) MUST NOT invoke play()
    Object.defineProperty(rank2Video, "duration", { configurable: true, value: 14 });
    Object.defineProperty(rank2Video, "readyState", { configurable: true, value: 1 });
    fireEvent.loadedMetadata(rank2Video);
    expect(playSpy).not.toHaveBeenCalled();
    expect(rank2Video.currentTime).toBeCloseTo(2.5, 5);

    // Once playable data arrives (canplay), playback starts automatically at exact trimStartUs (2.5s)
    Object.defineProperty(rank2Video, "readyState", { configurable: true, value: 3 });
    fireEvent.canPlay(rank2Video);

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
    expect(rank2Video.currentTime).toBeCloseTo(2.5, 5);
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(usePlaybackStore.getState().activePlaybackClipId).toBe("clip-2");
    expect(within(rank2Card).getByTestId("clip-monitor-timecode-2")).toHaveTextContent(
      "0:03 / 0:14",
    );
  });

  it("2a. fulfills pending Play when loadedmetadata arrives with readyState >= HAVE_FUTURE_DATA", async () => {
    const user = userEvent.setup();
    mockInvoke.mockResolvedValueOnce(makeReadySource(GRANT_2));

    const { rerender } = render(
      <ClipMonitorPlayer
        rankNumber={2}
        clipId="clip-ready-state"
        isSelected={false}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_2}
        startUs={3_000_000}
        endUs={11_000_000}
        volumePercent={100}
        onSelectSlot={() => usePlaybackStore.getState().selectClip("clip-ready-state")}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Play Video Rank 2" }));
    expect(usePlaybackStore.getState().pendingPlayRequest?.clipId).toBe("clip-ready-state");

    rerender(
      <ClipMonitorPlayer
        rankNumber={2}
        clipId="clip-ready-state"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_2}
        startUs={3_000_000}
        endUs={11_000_000}
        volumePercent={100}
      />,
    );

    const videoEl = (await screen.findByLabelText("Video Rank 2 video player")) as HTMLVideoElement;
    Object.defineProperty(videoEl, "duration", { configurable: true, value: 14 });
    Object.defineProperty(videoEl, "readyState", {
      configurable: true,
      value: HTMLMediaElement.HAVE_FUTURE_DATA,
    });
    fireEvent.loadedMetadata(videoEl);

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
    expect(videoEl.currentTime).toBeCloseTo(3.0, 5);
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(usePlaybackStore.getState().activePlaybackClipId).toBe("clip-ready-state");
  });

  it("2b. supports synchronous readyState >= HAVE_FUTURE_DATA and still-image onLoad readiness", async () => {
    const user = userEvent.setup();
    mockInvoke.mockResolvedValueOnce(
      makeReadySource(GRANT_3, { kind: "image", format: "png", mime_type: "image/png" }),
    );

    const { rerender } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-img"
        isSelected={false}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={IMAGE_ASSET}
        startUs={1_000_000}
        endUs={3_000_000}
        volumePercent={100}
        onSelectSlot={() => usePlaybackStore.getState().selectClip("clip-img")}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
    expect(usePlaybackStore.getState().pendingPlayRequest?.clipId).toBe("clip-img");

    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-img"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={IMAGE_ASSET}
        startUs={1_000_000}
        endUs={3_000_000}
        volumePercent={100}
      />,
    );

    const imgEl = await screen.findByAltText("card.png");
    // Not playing yet until image finishes loading
    expect(usePlaybackStore.getState().activePlaybackClipId).toBeNull();

    fireEvent.load(imgEl);
    await waitFor(() => {
      expect(usePlaybackStore.getState().activePlaybackClipId).toBe("clip-img");
    });
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:01 / 0:03");
  });

  it("4 & 5. switching slots invalidates prior pending Play requests and stale source resolutions cannot start playback", async () => {
    const user = userEvent.setup();
    let resolveRank2!: (source: MediaPlaybackSource) => void;
    const rank2Promise = new Promise<MediaPlaybackSource>((resolve) => {
      resolveRank2 = resolve;
    });

    const project = makeProject(
      [
        makeClip("clip-1", 1, VIDEO_ASSET_1.id, 0, 10_000_000),
        makeClip("clip-2", 2, VIDEO_ASSET_2.id, 2_000_000, 10_000_000),
      ],
      [VIDEO_ASSET_1, VIDEO_ASSET_2],
    );
    useProjectStore.setState({ activeProject: project });

    let rank2ResolveCount = 0;
    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (cmd === "resolve_media_playback_source") {
        if (args?.input?.asset_id === VIDEO_ASSET_1.id) {
          return Promise.resolve(makeReadySource(GRANT_1));
        }
        if (args?.input?.asset_id === VIDEO_ASSET_2.id) {
          rank2ResolveCount += 1;
          // First resolution is slow (will settle AFTER user switches back to Rank 1)
          return rank2ResolveCount === 2 ? rank2Promise : Promise.resolve(makeReadySource(GRANT_2));
        }
      }
      return Promise.resolve(null);
    });

    render(<VideoRankingPage />);
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });

    // Expand Rank 2, then select Rank 1 so both cards remain expanded
    await user.click(within(rank2Card).getByRole("button", { name: /^Video Rank 2/i }));
    await within(rank2Card).findByLabelText("Video Rank 2 video player");
    await user.click(within(rank1Card).getByLabelText("Video Rank 1 clip monitor"));
    await within(rank1Card).findByLabelText("Video Rank 1 video player");

    // Click Play on unselected Rank 2 -> enters loading while rank2Promise is pending
    await user.click(within(rank2Card).getByRole("button", { name: "Play Video Rank 2" }));
    expect(usePlaybackStore.getState().pendingPlayRequest?.clipId).toBe("clip-2");

    // Before Rank 2 resolves, user clicks Rank 1 monitor (plain selection -> cancels pending Play, never autoplays)
    await user.click(within(rank1Card).getByLabelText("Video Rank 1 clip monitor"));
    expect(usePlaybackStore.getState().selectedClipId).toBe("clip-1");
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();

    // Now the stale Rank 2 source promise resolves late -> must NOT mount or start playback
    resolveRank2(makeReadySource(GRANT_2));
    await waitFor(() => {
      expect(within(rank1Card).getByLabelText("Video Rank 1 video player")).toBeInTheDocument();
    });
    expect(within(rank2Card).queryByLabelText("Video Rank 2 video player")).not.toBeInTheDocument();
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("6. pressing Pause while source resolution or readiness is pending cancels pending Play cleanly", async () => {
    const user = userEvent.setup();
    let resolveSource!: (source: MediaPlaybackSource) => void;
    const pendingSource = new Promise<MediaPlaybackSource>((resolve) => {
      resolveSource = resolve;
    });
    mockInvoke.mockReturnValueOnce(pendingSource);

    usePlaybackStore.getState().requestPlayForClip("clip-pause-test", VIDEO_ASSET_1.id);

    render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-pause-test"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_1}
        startUs={1_000_000}
        endUs={8_000_000}
        volumePercent={100}
      />,
    );

    // While pending, transport button exposes Pause to let the user cancel immediately
    const pauseButton = screen.getByRole("button", { name: "Pause Video Rank 1" });
    expect(pauseButton).not.toBeDisabled();
    await user.click(pauseButton);

    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(screen.getByRole("button", { name: "Play Video Rank 1" })).toBeInTheDocument();

    // Source resolves and media becomes playable afterward -> must NOT start playback
    resolveSource(makeReadySource(GRANT_1));
    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    fireEvent.loadedMetadata(videoEl);
    fireEvent.canPlay(videoEl);

    expect(playSpy).not.toHaveBeenCalled();
  });

  it("7. replacing the assigned asset invalidates old pending playback requests", async () => {
    let resolveOld!: (source: MediaPlaybackSource) => void;
    const oldPromise = new Promise<MediaPlaybackSource>((resolve) => {
      resolveOld = resolve;
    });
    mockInvoke.mockReturnValueOnce(oldPromise).mockResolvedValueOnce(makeReadySource(GRANT_2));

    usePlaybackStore.getState().requestPlayForClip("clip-replace", VIDEO_ASSET_1.id);

    const { rerender } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-replace"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_1}
        startUs={0}
        endUs={10_000_000}
        volumePercent={100}
      />,
    );

    expect(usePlaybackStore.getState().pendingPlayRequest?.assetId).toBe(VIDEO_ASSET_1.id);

    // Replace assigned asset with VIDEO_ASSET_2 before VIDEO_ASSET_1 resolves
    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-replace"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_2}
        startUs={0}
        endUs={14_000_000}
        volumePercent={100}
      />,
    );

    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();

    // Settle old promise and make new video ready -> neither may autoplay
    resolveOld(makeReadySource(GRANT_1));
    const newVideo = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    expect(newVideo.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_2}`);
    fireEvent.loadedMetadata(newVideo);
    fireEvent.canPlay(newVideo);

    expect(playSpy).not.toHaveBeenCalled();
  });

  it("8. unmounting while source resolution or play() is in flight prevents stale playback and clears pending state", async () => {
    let resolvePlay!: () => void;
    playSpy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolvePlay = resolve;
        }),
    );
    mockInvoke.mockResolvedValueOnce(makeReadySource(GRANT_1));

    usePlaybackStore.getState().requestPlayForClip("clip-unmount", VIDEO_ASSET_1.id);

    const { unmount } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-unmount"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_1}
        startUs={0}
        endUs={10_000_000}
        volumePercent={100}
      />,
    );

    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    fireEvent.loadedMetadata(videoEl);
    fireEvent.canPlay(videoEl);

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });

    pauseSpy.mockClear();
    unmount();
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();

    // Resolve play() AFTER unmount -> stale resolution pauses element and leaves activePlaybackClipId null
    resolvePlay();
    await waitFor(() => {
      expect(usePlaybackStore.getState().activePlaybackClipId).toBeNull();
    });
    expect(pauseSpy).toHaveBeenCalled();
  });

  it("9. handles resolution/playback errors cleanly while ignoring AbortError from cancelled playback attempts", async () => {
    const user = userEvent.setup();

    // 9a. Resolution error (unsupported MKV) clears pending Play and displays honest fallback
    mockInvoke.mockResolvedValueOnce({
      status: "unsupported_preview",
      url: null,
      grant_id: null,
      scope: "project",
      kind: "video",
      format: "mkv",
      mime_type: "video/x-matroska",
      file_size_bytes: 2_000_000,
      native_preview_support: "unsupported",
      unsupported_reason: "MKV preview unsupported.",
      error_code: "PREVIEW_FORMAT_UNSUPPORTED",
      error_message: "MKV preview unsupported.",
    });

    usePlaybackStore.getState().requestPlayForClip("clip-err", VIDEO_ASSET_1.id);

    const { rerender } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-err"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_1}
        startUs={0}
        endUs={10_000_000}
        volumePercent={100}
      />,
    );

    expect(await screen.findByText("Preview Unsupported")).toBeInTheDocument();
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(playSpy).not.toHaveBeenCalled();

    // 9b. AbortError from cancelled play() MUST NOT show a false "Playback Blocked" error
    mockInvoke.mockResolvedValueOnce(makeReadySource(GRANT_2));
    const abortErr = new DOMException("The play() request was interrupted.", "AbortError");
    playSpy.mockRejectedValueOnce(abortErr);

    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-err"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-part3"
        assignedAsset={VIDEO_ASSET_2}
        startUs={0}
        endUs={14_000_000}
        volumePercent={100}
      />,
    );

    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    Object.defineProperty(videoEl, "paused", { configurable: true, value: true });
    fireEvent.loadedMetadata(videoEl);
    fireEvent.canPlay(videoEl);

    await user.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText("Playback Blocked")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // 9c. Genuine non-AbortError rejection DOES surface "Playback Blocked" cleanly
    playSpy.mockRejectedValueOnce(new DOMException("Blocked by policy", "NotAllowedError"));
    await user.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Unable to start playback/i);
  });

  it("10. enforces single global pendingPlayRequest and creates zero duplicate play triggers across rapid slot switches", async () => {
    const user = userEvent.setup();
    const project = makeProject(
      [
        makeClip("clip-1", 1, VIDEO_ASSET_1.id, 0, 10_000_000),
        makeClip("clip-2", 2, VIDEO_ASSET_2.id, 1_000_000, 10_000_000),
        makeClip("clip-3", 3, VIDEO_ASSET_3.id, 2_000_000, 8_000_000),
      ],
      [VIDEO_ASSET_1, VIDEO_ASSET_2, VIDEO_ASSET_3],
    );
    useProjectStore.setState({ activeProject: project });
    mockDefaultPlaybackInvoke();

    render(<VideoRankingPage />);
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });
    const rank3Card = screen.getByRole("article", { name: "Video Rank 3" });

    // Expand all 3 slots, then select Rank 1
    await user.click(within(rank2Card).getByRole("button", { name: /^Video Rank 2/i }));
    await user.click(within(rank3Card).getByRole("button", { name: /^Video Rank 3/i }));
    await user.click(within(rank1Card).getByLabelText("Video Rank 1 clip monitor"));
    await within(rank1Card).findByLabelText("Video Rank 1 video player");

    // Rapidly click Play on Rank 2, then immediately click Play on Rank 3 before Rank 2 plays
    await user.click(within(rank2Card).getByRole("button", { name: "Play Video Rank 2" }));
    const req2 = usePlaybackStore.getState().pendingPlayRequest?.requestId;
    await user.click(within(rank3Card).getByRole("button", { name: "Play Video Rank 3" }));
    const req3 = usePlaybackStore.getState().pendingPlayRequest?.requestId;

    expect(req2).toBeDefined();
    expect(req3).toBeDefined();
    expect(req3!).toBeGreaterThan(req2!);
    expect(usePlaybackStore.getState().pendingPlayRequest?.clipId).toBe("clip-3");

    const rank3Video = (await within(rank3Card).findByLabelText(
      "Video Rank 3 video player",
    )) as HTMLVideoElement;
    fireEvent.loadedMetadata(rank3Video);
    fireEvent.canPlay(rank3Video);

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
    expect(rank3Video.currentTime).toBeCloseTo(2.0, 5);
    expect(usePlaybackStore.getState().pendingPlayRequest).toBeNull();
    expect(usePlaybackStore.getState().activePlaybackClipId).toBe("clip-3");
    expect(within(rank2Card).queryByLabelText("Video Rank 2 video player")).not.toBeInTheDocument();
  });
});
