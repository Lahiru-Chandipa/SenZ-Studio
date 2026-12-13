import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RankingPreviewStage } from "../../../src/features/video-ranking/RankingPreviewStage";
import {
  useRankingPreviewPlayer,
  type UseRankingPreviewPlayerOptions,
} from "../../../src/features/video-ranking/useRankingPreviewPlayer";
import { formatTimecodeUs, type MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type RankingClip,
  type RankingClipProperties,
} from "../../../src/lib/schemas/ranking";
import { usePlaybackStore } from "../../../src/stores/playbackStore";

const mockInvoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => true,
}));

const GRANT_A = "a".repeat(64);
const GRANT_B = "b".repeat(64);
const GRANT_IMG = "c".repeat(64);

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

function makeReadySource(
  grantId: string,
  kind: "video" | "image" | "audio" = "video",
  format: "mp4" | "png" | "mp3" = "mp4",
  mimeType = "video/mp4",
): MediaPlaybackSource {
  return {
    status: "ready",
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    scope: "project",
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

interface TestHarnessProps extends UseRankingPreviewPlayerOptions {
  width?: number;
  height?: number;
  fpsLabel?: string;
  backgroundColor?: string;
  videoHeightPercent?: number;
  rankingTitle?: string;
}

function PreviewPlayerHarness({
  width = 1080,
  height = 1920,
  fpsLabel = "30 fps",
  backgroundColor = "#12131A",
  videoHeightPercent = 80,
  rankingTitle = "Top Extreme Moments",
  ...playerOptions
}: TestHarnessProps) {
  const player = useRankingPreviewPlayer(playerOptions);

  return (
    <RankingPreviewStage
      width={width}
      height={height}
      fpsLabel={fpsLabel}
      backgroundColor={backgroundColor}
      videoHeightPercent={videoHeightPercent}
      rankingTitle={rankingTitle}
      sequence={player.sequence}
      activeSegment={player.activeSegment}
      isPlaying={player.isPlaying}
      isBuffering={player.isBuffering}
      resolutionStatus={player.resolutionStatus}
      sourceUrl={player.sourceUrl}
      runtimeError={player.runtimeError}
      resolutionErrorMessage={player.resolutionErrorMessage}
      imageLoaded={player.imageLoaded}
      skippedNotice={player.skippedNotice}
      stageContainerRef={player.stageContainerRef}
      videoRef={player.videoRef}
      audioRef={player.audioRef}
      mediaHandlers={player.mediaHandlers}
      onRetry={player.retryCurrentSegment}
    >
      <div>
        <button
          type="button"
          disabled={!player.canPlay}
          aria-label={player.isPlaying ? "Pause preview" : "Play preview"}
          onClick={() => void player.togglePlay()}
        >
          {player.isPlaying ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          disabled={!player.canPlay}
          aria-label="Restart preview"
          onClick={() => void player.restart()}
        >
          Restart
        </button>
        <button
          type="button"
          disabled={!player.canToggleMute}
          aria-label={player.isMasterMuted ? "Unmute preview" : "Mute preview"}
          onClick={player.toggleMasterMute}
        >
          Mute
        </button>
        <span data-testid="preview-timecode">
          {formatTimecodeUs(player.globalTimeUs)} / {formatTimecodeUs(player.totalDurationUs)}
        </span>
        <span data-testid="preview-active-clip-id">{player.activeSegment?.clipId ?? "none"}</span>
        <input
          type="range"
          aria-label="Seek main preview"
          min={0}
          max={Math.max(1, player.totalDurationUs)}
          value={player.globalTimeUs}
          disabled={!player.hasPlayableSegments}
          onChange={(e) => player.seekGlobalUs(Number(e.target.value))}
        />
      </div>
    </RankingPreviewStage>
  );
}

describe("Milestone 4 Stage 3 Phase 2B — Main Ranking Preview Player & Stage Canvas", () => {
  let playSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;
  let loadSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockInvoke.mockReset();
    usePlaybackStore.getState().resetPlayback();
    (window as unknown as { __TAURI_INTERNALS__?: Record<string, unknown> }).__TAURI_INTERNALS__ = {};

    playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    loadSpy = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });

  afterEach(() => {
    delete (window as unknown as { __TAURI_INTERNALS__?: Record<string, unknown> })
      .__TAURI_INTERNALS__;
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    loadSpy.mockRestore();
    vi.useRealTimers();
  });

  it("renders honest Preview Empty state, canvas aspect presets (9:16, 16:9, 1:1), object-contain scaling, ranking ladder, and escaped overlay text", async () => {
    const emptyClips = [
      makeClip({ id: "slot-1", rank_number: 1, playback_order: 0 }),
      makeClip({ id: "slot-2", rank_number: 2, playback_order: 1 }),
    ];

    const { rerender } = render(
      <PreviewPlayerHarness
        clips={emptyClips}
        assetsById={new Map()}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
        width={1080}
        height={1920}
        rankingTitle=""
      />,
    );

    expect(screen.getByText("Preview Empty")).toBeInTheDocument();
    expect(screen.getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1080:1920",
    );
    expect(screen.getByRole("button", { name: "Play preview" })).toBeDisabled();

    // Now assign a clip with XSS-like title text and test 16:9 canvas + object-contain + ladder
    const vidA = makeAsset({ id: "vid-a", duration_us: 6_000_000 });
    mockInvoke.mockResolvedValue(makeReadySource(GRANT_A));

    const populatedClips = [
      makeClip(
        {
          id: "slot-1",
          rank_number: 1,
          playback_order: 0,
          media_asset_id: vidA.id,
          start_us: 0,
          end_us: 6_000_000,
          title_text: "<img src=x onerror=alert(1)> Clip One",
        },
        {
          number_appearance: {
            ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
            label_override: "#1",
            color: "#EF4444",
            size_percent: 120,
          },
          title_style: {
            ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
            color: "#F59E0B",
            font_size: 32,
          },
        },
      ),
      makeClip({ id: "slot-2", rank_number: 2, playback_order: 1 }),
    ];

    rerender(
      <PreviewPlayerHarness
        clips={populatedClips}
        assetsById={new Map([[vidA.id, vidA]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
        width={1920}
        height={1080}
        backgroundColor="#1A2B3C"
        videoHeightPercent={75}
        rankingTitle="<script>alert('xss')</script> Top List"
      />,
    );

    const videoEl = await screen.findByLabelText("Main preview video player for Video Rank 1");
    expect(videoEl).toHaveAttribute("src", `senzmedia://localhost/${GRANT_A}`);
    expect(videoEl.className).toContain("object-contain");
    expect(screen.getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1920:1080",
    );
    expect(screen.getByTestId("preview-media-viewport")).toHaveStyle({ height: "75%" });

    // Escaped plain text (no injected <script> or <img> DOM elements)
    expect(screen.getByTestId("preview-ranking-title").textContent).toBe(
      "<script>alert('xss')</script> Top List",
    );
    expect(screen.getByTestId("preview-active-clip-title").textContent).toBe(
      "<img src=x onerror=alert(1)> Clip One",
    );
    expect(document.querySelector("script")).toBeNull();

    // Persistent assigned ranking numbers: Rank 1 renders without active-rank highlighting,
    // and unassigned Rank 2 is NOT rendered as an active ranking number
    expect(screen.getByTestId("preview-ladder-rank-1").textContent).toBe("#1");
    expect(screen.getByTestId("preview-ladder-rank-1")).not.toHaveAttribute("data-active");
    expect(screen.queryByTestId("preview-ladder-rank-2")).not.toBeInTheDocument();

    // Square 1:1 canvas check
    rerender(
      <PreviewPlayerHarness
        clips={populatedClips}
        assetsById={new Map([[vidA.id, vidA]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
        width={1080}
        height={1080}
      />,
    );
    expect(screen.getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1080:1080",
    );
  });

  it("plays video-to-video sequentially, enforces exact End-at boundaries, stops on the final clip, and supports pause/resume/restart", async () => {
    const vidA = makeAsset({ id: "vid-a", duration_us: 10_000_000 });
    const vidB = makeAsset({ id: "vid-b", duration_us: 10_000_000 });
    const assetsById = new Map<string, MediaAsset>([
      [vidA.id, vidA],
      [vidB.id, vidB],
    ]);

    mockInvoke.mockImplementation((_cmd: string, args?: { input?: { asset_id?: string } }) => {
      const id = args?.input?.asset_id;
      if (id === "vid-a") return Promise.resolve(makeReadySource(GRANT_A));
      if (id === "vid-b") return Promise.resolve(makeReadySource(GRANT_B));
      return Promise.reject(new Error("Unexpected asset"));
    });

    const clips = [
      makeClip({
        id: "slot-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: vidA.id,
        start_us: 1_000_000,
        end_us: 4_000_000, // 3.0s
        volume: 0.7,
        title_text: "Clip A",
      }),
      makeClip({
        id: "slot-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: vidB.id,
        start_us: 2_000_000,
        end_us: 6_000_000, // 4.0s
        volume: 0.4,
        title_text: "Clip B",
      }),
    ];

    render(
      <PreviewPlayerHarness
        clips={clips}
        assetsById={assetsById}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const video1 = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    expect(screen.getByTestId("preview-timecode").textContent).toBe("0:00 / 0:07");

    // Start playing
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");

    fireEvent.canPlay(video1);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));
    expect(video1.currentTime).toBeCloseTo(1.0, 3);
    expect(video1.volume).toBeCloseTo(0.7, 2);
    expect(video1.muted).toBe(false);

    // Pause mid-clip (at 2.5s local = 1.5s global) and resume without rewinding to 1.0s
    video1.currentTime = 2.5;
    fireEvent.timeUpdate(video1);
    fireEvent.click(screen.getByRole("button", { name: "Pause preview" }));
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");

    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(2));
    expect(video1.currentTime).toBeCloseTo(2.5, 3);

    // Hit Clip 1's exact End-at (4.0s) -> automatically advances to Clip 2 (Rank 2)!
    video1.currentTime = 4.0;
    fireEvent.timeUpdate(video1);

    const video2 = (await screen.findByLabelText(
      "Main preview video player for Video Rank 2",
    )) as HTMLVideoElement;
    expect(video2).toHaveAttribute("src", `senzmedia://localhost/${GRANT_B}`);
    // Both assigned ranking numbers remain persistently visible without active highlighting,
    // while active clip label transitions from Clip A to Clip B!
    expect(screen.getByTestId("preview-ladder-rank-1")).toBeInTheDocument();
    expect(screen.getByTestId("preview-ladder-rank-2")).toBeInTheDocument();
    expect(screen.getByTestId("preview-active-clip-title").textContent).toBe("Clip B");

    fireEvent.canPlay(video2);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(3));
    expect(video2.currentTime).toBeCloseTo(2.0, 3);
    expect(video2.volume).toBeCloseTo(0.4, 2);

    // Reach Clip 2's End-at (6.0s) -> stops cleanly at final duration 0:07
    video2.currentTime = 6.0;
    fireEvent.timeUpdate(video2);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Play preview" })).toBeInTheDocument();
      expect(screen.getByTestId("preview-timecode").textContent).toBe("0:07 / 0:07");
      expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
    });

    // Clicking Play while at end restarts cleanly from Segment 0 (0:00)
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    await screen.findByLabelText("Main preview video player for Video Rank 1");
    expect(screen.getByTestId("preview-active-clip-id").textContent).toBe("slot-1");
  });

  it("handles video-to-image and image-to-video transitions using the 3.0s default image duration", async () => {
    const vidA = makeAsset({ id: "vid-a", duration_us: 10_000_000 });
    const imgB = makeAsset({
      id: "img-b",
      kind: "image",
      display_name: "still.png",
      duration_us: null,
      has_audio: false,
    });
    const vidC = makeAsset({ id: "vid-c", duration_us: 10_000_000 });
    const assetsById = new Map<string, MediaAsset>([
      [vidA.id, vidA],
      [imgB.id, imgB],
      [vidC.id, vidC],
    ]);

    mockInvoke.mockImplementation((_cmd: string, args?: { input?: { asset_id?: string } }) => {
      const id = args?.input?.asset_id;
      if (id === "vid-a") return Promise.resolve(makeReadySource(GRANT_A));
      if (id === "img-b") return Promise.resolve(makeReadySource(GRANT_IMG, "image", "png", "image/png"));
      if (id === "vid-c") return Promise.resolve(makeReadySource(GRANT_B));
      return Promise.reject(new Error("Unexpected asset"));
    });

    const clips = [
      makeClip({
        id: "slot-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: vidA.id,
        start_us: 0,
        end_us: 2_000_000,
      }),
      makeClip({
        id: "slot-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: imgB.id,
        start_us: 0,
        end_us: 0, // Uses documented 3.0s default image duration
      }),
      makeClip({
        id: "slot-3",
        rank_number: 3,
        playback_order: 2,
        media_asset_id: vidC.id,
        start_us: 0,
        end_us: 2_000_000,
      }),
    ];

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    let fakeNow = 1000;
    const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNow);

    try {
      render(
        <PreviewPlayerHarness
          clips={clips}
          assetsById={assetsById}
          customPlaybackOrder={false}
          playbackMode="manual"
          projectId="proj-1"
          isTemporarySession={false}
        />,
      );

      // Total duration: 2s + 3s + 2s = 7s
      expect(screen.getByTestId("preview-timecode").textContent).toBe("0:00 / 0:07");

      const video1 = (await screen.findByLabelText(
        "Main preview video player for Video Rank 1",
      )) as HTMLVideoElement;
      fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
      fireEvent.canPlay(video1);
      await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));

      // Advance video -> image
      video1.currentTime = 2.0;
      fireEvent.timeUpdate(video1);

      const imgEl = await screen.findByLabelText("Main preview image for Video Rank 2");
      expect(imgEl).toHaveAttribute("src", `senzmedia://localhost/${GRANT_IMG}`);
      fireEvent.load(imgEl);

      // Drive the image RAF clock past 3.0s (3000ms) -> transitions image -> video Rank 3!
      await waitFor(() => expect(rafCallbacks.length).toBeGreaterThan(0));
      act(() => {
        fakeNow = 4100; // +3100ms elapsed >= 3000ms
        const latestCb = rafCallbacks[rafCallbacks.length - 1]!;
        latestCb(fakeNow);
      });

      const video3 = await screen.findByLabelText("Main preview video player for Video Rank 3");
      expect(video3).toHaveAttribute("src", `senzmedia://localhost/${GRANT_B}`);
    } finally {
      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
      perfSpy.mockRestore();
    }
  });

  it("handles consecutive slots referencing the exact same media asset without reload stall", async () => {
    const sharedVid = makeAsset({ id: "shared-vid", duration_us: 12_000_000 });
    mockInvoke.mockResolvedValue(makeReadySource(GRANT_A));

    const clips = [
      makeClip({
        id: "slot-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: sharedVid.id,
        start_us: 1_000_000,
        end_us: 3_000_000,
        volume: 0.9,
        title_text: "Part 1",
      }),
      makeClip({
        id: "slot-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: sharedVid.id,
        start_us: 7_000_000,
        end_us: 10_000_000,
        volume: 0.3,
        title_text: "Part 2",
      }),
    ];

    render(
      <PreviewPlayerHarness
        clips={clips}
        assetsById={new Map([[sharedVid.id, sharedVid]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const videoEl = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;

    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoEl);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));
    expect(videoEl.currentTime).toBeCloseTo(1.0, 3);
    expect(videoEl.volume).toBeCloseTo(0.9, 2);

    // Hit Slot 1 End-at (3.0s) -> transitions to Slot 2 on SAME URL without needing a second canPlay!
    videoEl.currentTime = 3.0;
    fireEvent.timeUpdate(videoEl);

    await waitFor(() => {
      expect(screen.getByTestId("preview-active-clip-id").textContent).toBe("slot-2");
      expect(playSpy).toHaveBeenCalledTimes(2);
    });
    expect(videoEl.currentTime).toBeCloseTo(7.0, 3);
    expect(videoEl.volume).toBeCloseTo(0.3, 2);
    expect(loadSpy).not.toHaveBeenCalled(); // Kept warm decoder without unnecessary reload!
  });

  it("maps global seeking across segments and applies master mute + per-clip mute independently", async () => {
    const vidA = makeAsset({ id: "vid-a", duration_us: 10_000_000 });
    const vidB = makeAsset({ id: "vid-b", duration_us: 10_000_000 });
    const assetsById = new Map<string, MediaAsset>([
      [vidA.id, vidA],
      [vidB.id, vidB],
    ]);

    mockInvoke.mockImplementation((_cmd: string, args?: { input?: { asset_id?: string } }) => {
      const id = args?.input?.asset_id;
      if (id === "vid-a") return Promise.resolve(makeReadySource(GRANT_A));
      if (id === "vid-b") return Promise.resolve(makeReadySource(GRANT_B));
      return Promise.reject(new Error("Unexpected"));
    });

    const clips = [
      makeClip(
        {
          id: "slot-1",
          rank_number: 1,
          playback_order: 0,
          media_asset_id: vidA.id,
          start_us: 1_000_000,
          end_us: 4_000_000, // [0..3s]
          volume: 0.8,
        },
        { is_muted: false },
      ),
      makeClip(
        {
          id: "slot-2",
          rank_number: 2,
          playback_order: 1,
          media_asset_id: vidB.id,
          start_us: 2_000_000,
          end_us: 7_000_000, // [3s..8s]
          volume: 0.5,
        },
        { is_muted: true },
      ),
    ];

    render(
      <PreviewPlayerHarness
        clips={clips}
        assetsById={assetsById}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const video1 = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    await waitFor(() => {
      expect(video1.volume).toBeCloseTo(0.8, 2);
      expect(video1.muted).toBe(false);
    });

    // Master preview mute silences Rank 1 immediately
    fireEvent.click(screen.getByRole("button", { name: "Mute preview" }));
    expect(video1.muted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Unmute preview" }));
    expect(video1.muted).toBe(false);

    // Seek globally to 5.5s -> maps to Segment 1 (Rank 2) at local 4.5s (2.0s + 2.5s)
    const seekInput = screen.getByLabelText("Seek main preview");
    fireEvent.change(seekInput, { target: { value: "5500000" } });

    const video2 = (await screen.findByLabelText(
      "Main preview video player for Video Rank 2",
    )) as HTMLVideoElement;
    fireEvent.loadedMetadata(video2);
    expect(video2.currentTime).toBeCloseTo(4.5, 3);
    // Slot 2 has persisted is_muted: true, so even with master unmuted, element stays muted!
    expect(video2.muted).toBe(true);
  });

  it("enforces playback surface mutual exclusion, keeps playing on passive slot select, and cleans up on asset deletion/unmount", async () => {
    const vidA = makeAsset({ id: "vid-a", duration_us: 10_000_000 });
    mockInvoke.mockResolvedValue(makeReadySource(GRANT_A));

    const clips = [
      makeClip({
        id: "slot-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: vidA.id,
        start_us: 0,
        end_us: 5_000_000,
      }),
      makeClip({ id: "slot-2", rank_number: 2, playback_order: 1 }),
    ];

    // Clip Monitor is initially playing slot-1
    usePlaybackStore.getState().setActivePlaybackClip("slot-1");

    const { rerender, unmount } = render(
      <PreviewPlayerHarness
        clips={clips}
        assetsById={new Map([[vidA.id, vidA]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const videoEl = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;

    // Starting Main Preview pauses Clip Monitor immediately
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoEl);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");
    expect(usePlaybackStore.getState().activePlaybackClipId).toBeNull();

    // Passive slot selection MUST NOT pause Main Ranking Preview (Decision 4 Option A)
    act(() => {
      usePlaybackStore.getState().selectClip("slot-2");
    });
    expect(screen.getByRole("button", { name: "Pause preview" })).toBeInTheDocument();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");

    // Clicking Play in Clip Monitor pauses Main Ranking Preview immediately
    act(() => {
      usePlaybackStore.getState().requestPlayForClip("slot-1", vidA.id);
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Play preview" })).toBeInTheDocument();
      expect(pauseSpy).toHaveBeenCalled();
    });

    // Resume Main Preview, then simulate deleting the asset while playing -> detaches & clears safely
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    await waitFor(() => expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview"));

    const emptyAfterDelete = [
      makeClip({ id: "slot-1", rank_number: 1, playback_order: 0, media_asset_id: null }),
      makeClip({ id: "slot-2", rank_number: 2, playback_order: 1, media_asset_id: null }),
    ];

    rerender(
      <PreviewPlayerHarness
        clips={emptyAfterDelete}
        assetsById={new Map()}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    expect(screen.getByText("Preview Empty")).toBeInTheDocument();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");

    // Re-populate and verify unmount cleanup releases decoder & playback surface
    rerender(
      <PreviewPlayerHarness
        clips={clips}
        assetsById={new Map([[vidA.id, vidA]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );
    const activeVideo = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(activeVideo);
    loadSpy.mockClear();

    unmount();
    expect(loadSpy).toHaveBeenCalled();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
  });

  it("skips unsupported MKV clips during multi-clip playback, ignores AbortError, and discards stale async resolutions", async () => {
    const mkvAsset = makeAsset({ id: "vid-mkv", display_name: "clip.mkv", duration_us: 4_000_000 });
    const mp4Asset = makeAsset({ id: "vid-mp4", display_name: "clip.mp4", duration_us: 4_000_000 });
    const assetsById = new Map<string, MediaAsset>([
      [mkvAsset.id, mkvAsset],
      [mp4Asset.id, mp4Asset],
    ]);

    const unsupportedResponse: MediaPlaybackSource = {
      status: "unsupported_preview",
      url: null,
      grant_id: null,
      scope: "project",
      kind: "video",
      format: "mkv",
      mime_type: "video/x-matroska",
      file_size_bytes: 2_097_152,
      native_preview_support: "unsupported",
      unsupported_reason: "MKV cannot be previewed natively in macOS WKWebView.",
      error_code: "PREVIEW_FORMAT_UNSUPPORTED",
      error_message: "MKV cannot be previewed natively in macOS WKWebView.",
    };

    // First clip resolves to unsupported MKV; second resolves to playable MP4
    mockInvoke.mockImplementation((_cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (args?.input?.asset_id === "vid-mkv") return Promise.resolve(unsupportedResponse);
      if (args?.input?.asset_id === "vid-mp4") return Promise.resolve(makeReadySource(GRANT_B));
      return Promise.reject(new Error("Unexpected"));
    });

    const clips = [
      makeClip({
        id: "slot-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: mkvAsset.id,
        start_us: 0,
        end_us: 4_000_000,
      }),
      makeClip({
        id: "slot-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: mp4Asset.id,
        start_us: 0,
        end_us: 4_000_000,
      }),
    ];

    render(
      <PreviewPlayerHarness
        clips={clips}
        assetsById={assetsById}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    // While paused on MKV clip, shows honest Preview Unsupported fallback
    expect(await screen.findByText("Preview Unsupported")).toBeInTheDocument();

    // Clicking Play skips unsupported Rank 1 with notice and advances directly to playable Rank 2!
    const abortErr = Object.assign(new Error("aborted"), { name: "AbortError" });
    playSpy.mockRejectedValueOnce(abortErr);

    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));

    const video2 = await screen.findByLabelText("Main preview video player for Video Rank 2");
    expect(video2).toHaveAttribute("src", `senzmedia://localhost/${GRANT_B}`);
    expect(screen.getByTestId("preview-skipped-notice").textContent).toContain(
      "Skipped Video Rank 1 (Preview Unsupported)",
    );

    // Triggering AbortError on play() must NOT display a false "Playback Blocked" error
    fireEvent.canPlay(video2);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Playback Blocked")).not.toBeInTheDocument();
  });

  it("ignores stale out-of-order async playback resolution when asset is replaced mid-load", async () => {
    const vidA = makeAsset({ id: "vid-a", duration_us: 5_000_000 });
    const vidB = makeAsset({ id: "vid-b", duration_us: 5_000_000 });

    let resolveA!: (value: MediaPlaybackSource) => void;
    const promiseA = new Promise<MediaPlaybackSource>((res) => {
      resolveA = res;
    });

    mockInvoke.mockImplementation((_cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (args?.input?.asset_id === "vid-a") return promiseA;
      if (args?.input?.asset_id === "vid-b") return Promise.resolve(makeReadySource(GRANT_B));
      return Promise.reject(new Error("Unexpected"));
    });

    const { rerender } = render(
      <PreviewPlayerHarness
        clips={[
          makeClip({
            id: "slot-1",
            rank_number: 1,
            playback_order: 0,
            media_asset_id: vidA.id,
            end_us: 5_000_000,
          }),
        ]}
        assetsById={new Map([[vidA.id, vidA]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    // Replace slot-1's asset with vidB while vidA's resolution is still in flight
    rerender(
      <PreviewPlayerHarness
        clips={[
          makeClip({
            id: "slot-1",
            rank_number: 1,
            playback_order: 0,
            media_asset_id: vidB.id,
            end_us: 5_000_000,
          }),
        ]}
        assetsById={new Map([[vidB.id, vidB]])}
        customPlaybackOrder={false}
        playbackMode="manual"
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const videoEl = await screen.findByLabelText("Main preview video player for Video Rank 1");
    expect(videoEl).toHaveAttribute("src", `senzmedia://localhost/${GRANT_B}`);

    // Now resolve the stale vidA promise -> MUST be ignored, never overwriting vidB!
    await act(async () => {
      resolveA(makeReadySource(GRANT_A));
      await Promise.resolve();
    });

    expect(videoEl).toHaveAttribute("src", `senzmedia://localhost/${GRANT_B}`);
  });
});
