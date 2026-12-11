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
  id: "asset-mp4-1",
  kind: "video",
  display_name: "clip-one.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/clip-one.mp4",
  file_size_bytes: 3_145_728,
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
  imported_at: "2026-12-12T00:00:00Z",
};

const VIDEO_ASSET_2: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-mov-2",
  display_name: "clip-two.mov",
  file_path: "/Users/test/Videos/clip-two.mov",
  content_hash: "b".repeat(64),
  duration_us: 10_000_000,
};

const MKV_ASSET: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-mkv-3",
  display_name: "raw-capture.mkv",
  file_path: "/Users/test/Videos/raw-capture.mkv",
  content_hash: "c".repeat(64),
};

const IMAGE_ASSET: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-png-4",
  kind: "image",
  display_name: "title-card.png",
  file_path: "/Users/test/Images/title-card.png",
  content_hash: "d".repeat(64),
  duration_us: null,
  has_audio: false,
  codec_name: "png",
};

const AUDIO_ASSET: MediaAsset = {
  ...VIDEO_ASSET_1,
  id: "asset-wav-5",
  kind: "audio",
  display_name: "whoosh.wav",
  file_path: "/Users/test/Audio/whoosh.wav",
  content_hash: "e".repeat(64),
  duration_us: 4_000_000,
  width: null,
  height: null,
  fps_num: null,
  fps_den: null,
  has_audio: true,
  codec_name: "pcm_s16le",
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
    file_size_bytes: 3_145_728,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
    ...overrides,
  };
}

function makeClip(id: string, rankNumber: number, assetId: string | null, endUs: number): RankingClip {
  return {
    id,
    ranking_config_id: "rc-1",
    rank_number: rankNumber,
    playback_order: rankNumber - 1,
    media_asset_id: assetId,
    start_us: 0,
    end_us: endUs,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-12T00:00:00Z",
    updated_at: "2026-12-12T00:00:00Z",
  };
}

function makeProject(clips: RankingClip[], assets: MediaAsset[]): ProjectDetails {
  return {
    summary: {
      id: "proj-playback-1",
      name: "Playback QA",
      project_dir: "/tmp/senz/projects/playback-qa",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      last_opened_at: "2026-12-12T00:00:00Z",
      created_at: "2026-12-12T00:00:00Z",
      updated_at: "2026-12-12T00:00:00Z",
    },
    config: {
      id: "proj-playback-1",
      name: "Playback QA",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify({ schemaVersion: 1 }),
      created_at: "2026-12-12T00:00:00Z",
      updated_at: "2026-12-12T00:00:00Z",
    },
    ranking_config: {
      id: "rc-1",
      project_id: "proj-playback-1",
      title_text: "Top Clips",
      title_style_json: JSON.stringify({ schemaVersion: 1 }),
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: true,
      playback_mode: "manual",
      updated_at: "2026-12-12T00:00:00Z",
    },
    ranking_clips: clips,
    media_assets: assets,
    schema_version: 3,
  };
}

describe("Milestone 3 Stage 2: Clip Monitor Controls", () => {
  const playSpy = vi.fn(() => Promise.resolve());
  const pauseSpy = vi.fn();
  const loadSpy = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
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

  it("resolves secure senzmedia:// URL, supports play/pause, seeking, volume/mute, trim bounds, and unmount cleanup", async () => {
    const user = userEvent.setup();
    mockInvoke.mockResolvedValueOnce(makeReadySource(GRANT_1));

    const { rerender, unmount } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-playback-1"
        assignedAsset={VIDEO_ASSET_1}
        startUs={1_000_000}
        endUs={5_000_000}
        volumePercent={60}
      />,
    );

    // Loading state appears immediately while resolving
    expect(screen.getByText("Loading media...")).toBeInTheDocument();

    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    expect(videoEl.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_1}`);
    expect(videoEl.getAttribute("src")).not.toContain("/Users/");
    expect(mockInvoke).toHaveBeenCalledWith("resolve_media_playback_source", {
      input: { scope: "project", asset_id: "asset-mp4-1" },
    });

    // Simulate loadedmetadata (duration 7s)
    Object.defineProperty(videoEl, "duration", { configurable: true, value: 7 });
    fireEvent.loadedMetadata(videoEl);
    expect(videoEl.volume).toBeCloseTo(0.6);
    expect(videoEl.muted).toBe(false);
    expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:01 / 0:07");

    // Play -> calls HTMLMediaElement.play() and toggles button to Pause
    Object.defineProperty(videoEl, "paused", { configurable: true, value: true });
    await user.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
    expect(playSpy).toHaveBeenCalledTimes(1);
    fireEvent.playing(videoEl);
    expect(screen.getByRole("button", { name: "Pause Video Rank 1" })).toBeInTheDocument();

    // Seek forward to 3.0s
    const seekSlider = screen.getByLabelText("Seek Video Rank 1");
    fireEvent.change(seekSlider, { target: { value: "3000000" } });
    expect(videoEl.currentTime).toBeCloseTo(3.0);
    expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:03 / 0:07");

    // Reaching trim end (5.0s) automatically pauses playback at trim boundary
    Object.defineProperty(videoEl, "paused", { configurable: true, value: false });
    videoEl.currentTime = 5.2;
    fireEvent.timeUpdate(videoEl);
    expect(pauseSpy).toHaveBeenCalled();
    expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:05 / 0:07");

    // Mute / Unmute toggle updates video.muted
    await user.click(screen.getByRole("button", { name: "Mute Video Rank 1" }));
    expect(videoEl.muted).toBe(true);
    expect(screen.getByRole("button", { name: "Unmute Video Rank 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Unmute Video Rank 1" }));
    expect(videoEl.muted).toBe(false);

    // Volume > 100% clamps native HTMLMediaElement.volume cleanly to 1.0 and displays honest preview cap chip
    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-playback-1"
        assignedAsset={VIDEO_ASSET_1}
        startUs={1_000_000}
        endUs={5_000_000}
        volumePercent={160}
      />,
    );
    expect(videoEl.volume).toBe(1);
    expect(screen.getByText("100% max")).toBeInTheDocument();

    // Unmount cleans up media element safely (pause + removeAttribute("src") + load)
    pauseSpy.mockClear();
    loadSpy.mockClear();
    unmount();
    expect(pauseSpy).toHaveBeenCalled();
    expect(loadSpy).toHaveBeenCalled();
    expect(videoEl.getAttribute("src")).toBeNull();
  });

  it("handles buffering, runtime playback errors (e.g. revoked grant), and Retry recovery", async () => {
    const user = userEvent.setup();
    mockInvoke
      .mockResolvedValueOnce(makeReadySource(GRANT_1))
      .mockResolvedValueOnce(makeReadySource(GRANT_2));

    render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-playback-1"
        assignedAsset={VIDEO_ASSET_1}
        startUs={0}
        endUs={7_000_000}
        volumePercent={100}
      />,
    );

    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;

    // Buffering indicator toggles cleanly on waiting -> canPlay
    fireEvent.waiting(videoEl);
    expect(screen.getByLabelText("Buffering")).toBeInTheDocument();
    fireEvent.canPlay(videoEl);
    expect(screen.queryByLabelText("Buffering")).not.toBeInTheDocument();

    // Simulate network / revoked grant media error (MEDIA_ERR_NETWORK = 2)
    Object.defineProperty(videoEl, "error", {
      configurable: true,
      value: { code: 2 },
    });
    fireEvent.error(videoEl);
    expect(screen.getByRole("alert")).toHaveTextContent(/interrupted|revoked/i);

    // Retry re-resolves a fresh playback grant and restores the video element
    await user.click(screen.getByRole("button", { name: "Retry" }));
    const reloadedVideo = (await screen.findByLabelText(
      "Video Rank 1 video player",
    )) as HTMLVideoElement;
    expect(reloadedVideo.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_2}`);
  });

  it("handles missing files, replaced files, and unsupported formats (MKV) honestly without mounting broken video", async () => {
    // 1. Missing asset -> immediate Missing File alert without unnecessary IPC
    const { rerender } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-playback-1"
        assignedAsset={{ ...VIDEO_ASSET_1, is_missing: true }}
        startUs={0}
        endUs={7_000_000}
        volumePercent={100}
      />,
    );
    expect(screen.getByText("Missing File")).toBeInTheDocument();
    expect(mockInvoke).not.toHaveBeenCalled();

    // 2. MKV unsupported_preview -> clear Preview Unsupported notice and zero <video> element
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
      unsupported_reason:
        "MKV containers cannot be previewed natively in macOS WKWebView. Media metadata is saved and local FFmpeg export remains supported.",
      error_code: "PREVIEW_FORMAT_UNSUPPORTED",
      error_message:
        "MKV containers cannot be previewed natively in macOS WKWebView. Media metadata is saved and local FFmpeg export remains supported.",
    });

    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-playback-1"
        assignedAsset={MKV_ASSET}
        startUs={0}
        endUs={7_000_000}
        volumePercent={100}
      />,
    );

    expect(await screen.findByText("Preview Unsupported")).toBeInTheDocument();
    expect(screen.getByText(/FFmpeg export remains supported/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Video Rank 1 video player")).not.toBeInTheDocument();

    // 3. Replaced file on disk -> File Changed alert + Retry button
    mockInvoke.mockResolvedValueOnce({
      status: "replaced",
      url: null,
      grant_id: null,
      scope: "project",
      kind: "video",
      format: "mp4",
      mime_type: "video/mp4",
      file_size_bytes: 3_145_728,
      native_preview_support: "supported",
      unsupported_reason: null,
      error_code: "FILE_REPLACED",
      error_message: "File changed on disk after import.",
    });

    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={false}
        projectId="proj-playback-1"
        assignedAsset={VIDEO_ASSET_2}
        startUs={0}
        endUs={10_000_000}
        volumePercent={100}
      />,
    );

    expect(await screen.findByText("File Changed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("renders image and audio assets via senzmedia:// and ignores stale async resolutions on fast source swap", async () => {
    let resolveFirst!: (val: MediaPlaybackSource) => void;
    const firstPromise = new Promise<MediaPlaybackSource>((resolve) => {
      resolveFirst = resolve;
    });

    mockInvoke
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce(
        makeReadySource(GRANT_2, { kind: "image", format: "png", mime_type: "image/png" }),
      )
      .mockResolvedValueOnce(
        makeReadySource(GRANT_3, { kind: "audio", format: "wav", mime_type: "audio/wav" }),
      );

    const { rerender } = render(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={true}
        projectId={null}
        assignedAsset={VIDEO_ASSET_1}
        startUs={0}
        endUs={7_000_000}
        volumePercent={100}
      />,
    );

    // Rapidly switch to image asset BEFORE first promise settles
    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={true}
        projectId={null}
        assignedAsset={IMAGE_ASSET}
        startUs={0}
        endUs={3_000_000}
        volumePercent={100}
      />,
    );

    const imgEl = (await screen.findByAltText("title-card.png")) as HTMLImageElement;
    expect(imgEl.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_2}`);

    // Now settle the stale first promise -> must be ignored (image remains intact)
    resolveFirst(makeReadySource(GRANT_1));
    await waitFor(() => {
      expect(screen.getByAltText("title-card.png").getAttribute("src")).toBe(
        `senzmedia://localhost/${GRANT_2}`,
      );
    });

    // Switch to audio asset -> renders <audio> with senzmedia:// URL
    rerender(
      <ClipMonitorPlayer
        rankNumber={1}
        clipId="clip-1"
        isSelected={true}
        isTemporarySession={true}
        projectId={null}
        assignedAsset={AUDIO_ASSET}
        startUs={0}
        endUs={4_000_000}
        volumePercent={80}
      />,
    );

    const audioEl = (await screen.findByLabelText("Video Rank 1 audio player")) as HTMLAudioElement;
    expect(audioEl.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_3}`);
  });

  it("updates the active Clip Monitor and cleans up the previous slot when switching selected ranking slots in VideoRankingPage", async () => {
    const user = userEvent.setup();
    const project = makeProject(
      [
        makeClip("clip-1", 1, VIDEO_ASSET_1.id, 7_000_000),
        makeClip("clip-2", 2, VIDEO_ASSET_2.id, 10_000_000),
      ],
      [VIDEO_ASSET_1, VIDEO_ASSET_2],
    );
    useProjectStore.setState({ activeProject: project });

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
      }
      return Promise.resolve(null);
    });

    render(<VideoRankingPage />);

    // Rank 1 is initially selected and loads clip-one.mp4 via senzmedia://
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    const rank1Video = (await within(rank1Card).findByLabelText(
      "Video Rank 1 video player",
    )) as HTMLVideoElement;
    expect(rank1Video.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_1}`);

    // Expand Rank 2 -> switches selected slot to Rank 2, cleans up Rank 1 player, and loads clip-two.mov
    const rank2Card = screen.getByRole("article", { name: "Video Rank 2" });
    await user.click(within(rank2Card).getByRole("button", { name: /^Video Rank 2/i }));

    const rank2Video = (await within(rank2Card).findByLabelText(
      "Video Rank 2 video player",
    )) as HTMLVideoElement;
    expect(rank2Video.getAttribute("src")).toBe(`senzmedia://localhost/${GRANT_2}`);
    expect(within(rank1Card).queryByLabelText("Video Rank 1 video player")).not.toBeInTheDocument();
  });
});
