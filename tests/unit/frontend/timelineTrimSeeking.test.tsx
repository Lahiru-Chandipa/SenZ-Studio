import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

const GRANT_ID = "a".repeat(64);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, ...args: unknown[]) => {
    if (cmd === "resolve_media_playback_source") {
      return Promise.resolve({
        status: "ready",
        url: `senzmedia://localhost/${GRANT_ID}`,
        grant_id: GRANT_ID,
        scope: "temporary_draft",
        kind: "video",
        format: "mp4",
        mime_type: "video/mp4",
        file_size_bytes: 8_000_000,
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

import { ClipMonitorPlayer } from "../../../src/features/video-ranking/ClipMonitorPlayer";
import { RankingClipCard } from "../../../src/features/video-ranking/RankingClipCard";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import { DEFAULT_RANKING_CLIP_PROPERTIES, type RankingClip } from "../../../src/lib/schemas/ranking";
import {
  clampSeekTargetToTrimRangeUs,
  computeEffectiveTrimRangeUs,
  evaluatePlaybackTrimBoundsUs,
  pixelOffsetToSourceUs,
} from "../../../src/lib/time/trimTime";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const FOURTEEN_SECOND_VIDEO: MediaAsset = {
  id: "asset-14s",
  kind: "video",
  display_name: "fourteen-seconds.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/fourteen-seconds.mp4",
  file_size_bytes: 8_000_000,
  content_hash: "b".repeat(64),
  duration_us: 14_000_000,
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

function makeTrimmedClip(startUs = 2_000_000, endUs = 10_000_000): RankingClip {
  return {
    id: "temp-slot-14s",
    ranking_config_id: "temp-draft-ranking-config",
    rank_number: 1,
    playback_order: 0,
    media_asset_id: FOURTEEN_SECOND_VIDEO.id,
    start_us: startUs,
    end_us: endUs,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-12T00:00:00Z",
    updated_at: "2026-12-12T00:00:00Z",
  };
}

function mockTrackRect(el: HTMLElement, left = 0, width = 700) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    x: left,
    y: 0,
    top: 0,
    left,
    right: left + width,
    bottom: 48,
    width,
    height: 48,
    toJSON: () => ({}),
  });
}

describe("Part 2: Full-Duration Timeline Scaling & Trim-Clamped Seeking", () => {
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

  describe("pure integer-microsecond trim & seek helpers", () => {
    it("computes effective trim range within full source duration without rescaling", () => {
      expect(computeEffectiveTrimRangeUs(2_000_000, 10_000_000, 14_000_000)).toEqual({
        trimStartUs: 2_000_000,
        trimEndUs: 10_000_000,
      });
      // Default 0..0 on 14s video expands to full source duration 0..14s
      expect(computeEffectiveTrimRangeUs(0, 0, 14_000_000)).toEqual({
        trimStartUs: 0,
        trimEndUs: 14_000_000,
      });
      // Out-of-bounds trim values clamp cleanly to source duration
      expect(computeEffectiveTrimRangeUs(2_000_000, 20_000_000, 14_000_000)).toEqual({
        trimStartUs: 2_000_000,
        trimEndUs: 14_000_000,
      });
    });

    it("clamps seek targets strictly to [trimStartUs, trimEndUs]", () => {
      expect(clampSeekTargetToTrimRangeUs(0, 2_000_000, 10_000_000)).toBe(2_000_000);
      expect(clampSeekTargetToTrimRangeUs(1_999_999, 2_000_000, 10_000_000)).toBe(2_000_000);
      expect(clampSeekTargetToTrimRangeUs(6_000_000, 2_000_000, 10_000_000)).toBe(6_000_000);
      expect(clampSeekTargetToTrimRangeUs(10_000_001, 2_000_000, 10_000_000)).toBe(10_000_000);
      expect(clampSeekTargetToTrimRangeUs(14_000_000, 2_000_000, 10_000_000)).toBe(10_000_000);
    });

    it("evaluates playback trim bounds accurately for keep, seek_to_start, and pause_at_end", () => {
      expect(evaluatePlaybackTrimBoundsUs(1_500_000, 2_000_000, 10_000_000)).toEqual({
        action: "seek_to_start",
        targetUs: 2_000_000,
      });
      expect(evaluatePlaybackTrimBoundsUs(2_000_000, 2_000_000, 10_000_000)).toEqual({
        action: "keep",
        targetUs: 2_000_000,
      });
      expect(evaluatePlaybackTrimBoundsUs(6_500_000, 2_000_000, 10_000_000)).toEqual({
        action: "keep",
        targetUs: 6_500_000,
      });
      expect(evaluatePlaybackTrimBoundsUs(10_000_000, 2_000_000, 10_000_000)).toEqual({
        action: "pause_at_end",
        targetUs: 10_000_000,
      });
      expect(evaluatePlaybackTrimBoundsUs(12_000_000, 2_000_000, 10_000_000)).toEqual({
        action: "pause_at_end",
        targetUs: 10_000_000,
      });
    });

    it("maps pointer pixel offsets across full source duration [0, sourceDurationUs]", () => {
      expect(pixelOffsetToSourceUs(0, 0, 700, 14_000_000)).toBe(0);
      expect(pixelOffsetToSourceUs(100, 0, 700, 14_000_000)).toBe(2_000_000);
      expect(pixelOffsetToSourceUs(300, 0, 700, 14_000_000)).toBe(6_000_000);
      expect(pixelOffsetToSourceUs(500, 0, 700, 14_000_000)).toBe(10_000_000);
      expect(pixelOffsetToSourceUs(700, 0, 700, 14_000_000)).toBe(14_000_000);
      // Out-of-bounds pointer X clamps cleanly to [0, sourceDurationUs]
      expect(pixelOffsetToSourceUs(-50, 0, 700, 14_000_000)).toBe(0);
      expect(pixelOffsetToSourceUs(900, 0, 700, 14_000_000)).toBe(14_000_000);
    });
  });

  describe("RankingClipCard full-duration timeline, trim clamping & pointer-drag scrubbing", () => {
    it("keeps full 0–14s timeline scale, accurate IN/OUT/range/playhead positions, and click-to-seek clamping", async () => {
      const clip = makeTrimmedClip(2_000_000, 10_000_000);
      useDraftRankingStore.setState({
        mediaAssets: [FOURTEEN_SECOND_VIDEO],
        clips: [clip],
      });

      render(
        <RankingClipCard
          rankNumber={1}
          defaultExpanded={true}
          isSelected={true}
          isTemporarySession={true}
          clip={clip}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          projectAssets={[FOURTEEN_SECOND_VIDEO]}
        />,
      );

      const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
      Object.defineProperty(videoEl, "duration", { configurable: true, value: 14 });
      fireEvent.loadedMetadata(videoEl);

      // 1. Full 0.0s–14.0s tick labels (never rescaled to 8.0s trimmed duration)
      const timelineRegion = screen.getByLabelText("Video Rank 1 trimming timeline");
      expect(within(timelineRegion).getByText("0.0s")).toBeInTheDocument();
      expect(within(timelineRegion).getByText("2.0s")).toBeInTheDocument();
      expect(within(timelineRegion).getByText("6.0s")).toBeInTheDocument();
      expect(within(timelineRegion).getByText("10.0s")).toBeInTheDocument();
      expect(within(timelineRegion).getByText("14.0s")).toBeInTheDocument();

      // 2. IN (2/14 = 14.2857%), OUT (10/14 = 71.4286%), selected range width (8/14 = 57.1429%)
      const trimIn = screen.getByTestId("timeline-trim-in-1");
      const trimOut = screen.getByTestId("timeline-trim-out-1");
      const selectedRange = screen.getByTestId("timeline-selected-range-1");
      const playhead = screen.getByTestId("timeline-playhead-1");

      expect(parseFloat(trimIn.style.left)).toBeCloseTo((2 / 14) * 100, 3);
      expect(parseFloat(trimOut.style.left)).toBeCloseTo((10 / 14) * 100, 3);
      expect(parseFloat(selectedRange.style.left)).toBeCloseTo((2 / 14) * 100, 3);
      expect(parseFloat(selectedRange.style.width)).toBeCloseTo((8 / 14) * 100, 3);
      // Initial playhead sits at trim-in (2.0s)
      expect(parseFloat(playhead.style.left)).toBeCloseTo((2 / 14) * 100, 3);
      expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:02 / 0:14");

      // 3. Click-to-seek on full-duration timeline track (width 700px -> 50px per second)
      const scrubber = screen.getByRole("slider", { name: "Video Rank 1 timeline scrubber" });
      mockTrackRect(scrubber, 0, 700);

      // Click inside range at x = 300 -> 6.0s (unchanged)
      fireEvent.pointerDown(scrubber, { button: 0, clientX: 300 });
      fireEvent.pointerUp(window);
      expect(videoEl.currentTime).toBeCloseTo(6.0, 5);
      expect(parseFloat(playhead.style.left)).toBeCloseTo((6 / 14) * 100, 3);
      expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:06 / 0:14");

      // Click BEFORE trim-in at x = 50 (1.0s) -> clamps to trim-in (2.0s)
      fireEvent.pointerDown(scrubber, { button: 0, clientX: 50 });
      fireEvent.pointerUp(window);
      expect(videoEl.currentTime).toBeCloseTo(2.0, 5);
      expect(parseFloat(playhead.style.left)).toBeCloseTo((2 / 14) * 100, 3);
      expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:02 / 0:14");

      // Click AFTER trim-out at x = 650 (13.0s) -> clamps to trim-out (10.0s)
      fireEvent.pointerDown(scrubber, { button: 0, clientX: 650 });
      fireEvent.pointerUp(window);
      expect(videoEl.currentTime).toBeCloseTo(10.0, 5);
      expect(parseFloat(playhead.style.left)).toBeCloseTo((10 / 14) * 100, 3);
      expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:10 / 0:14");

      // 4. Clip Monitor progress-bar seeking ALSO clamps strictly to [2.0s, 10.0s]
      const monitorSeek = screen.getByLabelText("Seek Video Rank 1");
      fireEvent.change(monitorSeek, { target: { value: "500000" } }); // 0.5s -> clamps to 2.0s
      expect(videoEl.currentTime).toBeCloseTo(2.0, 5);

      fireEvent.change(monitorSeek, { target: { value: "13000000" } }); // 13.0s -> clamps to 10.0s
      expect(videoEl.currentTime).toBeCloseTo(10.0, 5);

      fireEvent.change(monitorSeek, { target: { value: "7000000" } }); // 7.0s -> unchanged
      expect(videoEl.currentTime).toBeCloseTo(7.0, 5);
    });

    it("supports continuous pointer-drag scrubbing, stops on pointerup, cleans up listeners on release and unmount, and prevents duplicates", async () => {
      const addListenerSpy = vi.spyOn(window, "addEventListener");
      const removeListenerSpy = vi.spyOn(window, "removeEventListener");

      const clip = makeTrimmedClip(2_000_000, 10_000_000);
      useDraftRankingStore.setState({
        mediaAssets: [FOURTEEN_SECOND_VIDEO],
        clips: [clip],
      });

      const { unmount } = render(
        <RankingClipCard
          rankNumber={1}
          defaultExpanded={true}
          isSelected={true}
          isTemporarySession={true}
          clip={clip}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          projectAssets={[FOURTEEN_SECOND_VIDEO]}
        />,
      );

      const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
      const scrubber = screen.getByRole("slider", { name: "Video Rank 1 timeline scrubber" });
      const playhead = screen.getByTestId("timeline-playhead-1");
      mockTrackRect(scrubber, 0, 700);

      const countWindowPointerAdds = () =>
        addListenerSpy.mock.calls.filter(([evt]) => evt === "pointermove").length;
      const countWindowPointerRemoves = () =>
        removeListenerSpy.mock.calls.filter(([evt]) => evt === "pointermove").length;

      // Start pointer drag at x = 200 (4.0s)
      fireEvent.pointerDown(scrubber, { button: 0, clientX: 200 });
      expect(videoEl.currentTime).toBeCloseTo(4.0, 5);
      expect(countWindowPointerAdds()).toBe(1);

      // Drag through 8.0s (x=400), past trim-out at 12.0s (x=600 -> clamped 10.0s), then before trim-in at 0.5s (x=25 -> clamped 2.0s)
      fireEvent.pointerMove(window, { clientX: 400 });
      expect(videoEl.currentTime).toBeCloseTo(8.0, 5);
      expect(parseFloat(playhead.style.left)).toBeCloseTo((8 / 14) * 100, 3);

      fireEvent.pointerMove(window, { clientX: 600 });
      expect(videoEl.currentTime).toBeCloseTo(10.0, 5);
      expect(parseFloat(playhead.style.left)).toBeCloseTo((10 / 14) * 100, 3);

      fireEvent.pointerMove(window, { clientX: 25 });
      expect(videoEl.currentTime).toBeCloseTo(2.0, 5);
      expect(parseFloat(playhead.style.left)).toBeCloseTo((2 / 14) * 100, 3);

      // Release pointer -> stops scrubbing and removes window listener
      fireEvent.pointerUp(window);
      expect(countWindowPointerRemoves()).toBe(1);

      // Subsequent pointermove after pointerUp must NOT change playhead
      fireEvent.pointerMove(window, { clientX: 350 });
      expect(videoEl.currentTime).toBeCloseTo(2.0, 5);

      // Start a second drag and unmount mid-drag -> cleanup removes listener cleanly (zero leaked listeners)
      fireEvent.pointerDown(scrubber, { button: 0, clientX: 300 });
      expect(videoEl.currentTime).toBeCloseTo(6.0, 5);
      expect(countWindowPointerAdds()).toBe(2);

      // Second pointerDown without pointerUp must replace, never stack duplicate listeners
      fireEvent.pointerDown(scrubber, { button: 0, clientX: 350 });
      expect(countWindowPointerRemoves()).toBe(2);
      expect(countWindowPointerAdds()).toBe(3);

      unmount();
      expect(countWindowPointerRemoves()).toBe(3);

      addListenerSpy.mockRestore();
      removeListenerSpy.mockRestore();
    });

    it("supports accessible keyboard scrubbing clamped to [trimStartUs, trimEndUs]", async () => {
      const clip = makeTrimmedClip(2_000_000, 10_000_000);
      useDraftRankingStore.setState({
        mediaAssets: [FOURTEEN_SECOND_VIDEO],
        clips: [clip],
      });

      render(
        <RankingClipCard
          rankNumber={1}
          defaultExpanded={true}
          isSelected={true}
          isTemporarySession={true}
          clip={clip}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          projectAssets={[FOURTEEN_SECOND_VIDEO]}
        />,
      );

      const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
      const scrubber = screen.getByRole("slider", { name: "Video Rank 1 timeline scrubber" });

      // Shift+ArrowRight moves +1.0s (2.0s -> 3.0s)
      fireEvent.keyDown(scrubber, { key: "ArrowRight", shiftKey: true });
      expect(videoEl.currentTime).toBeCloseTo(3.0, 5);

      // End jumps to trim-out (10.0s); further ArrowRight remains clamped at 10.0s
      fireEvent.keyDown(scrubber, { key: "End" });
      expect(videoEl.currentTime).toBeCloseTo(10.0, 5);
      fireEvent.keyDown(scrubber, { key: "ArrowRight" });
      expect(videoEl.currentTime).toBeCloseTo(10.0, 5);

      // Home jumps to trim-in (2.0s); further ArrowLeft remains clamped at 2.0s
      fireEvent.keyDown(scrubber, { key: "Home" });
      expect(videoEl.currentTime).toBeCloseTo(2.0, 5);
      fireEvent.keyDown(scrubber, { key: "ArrowLeft" });
      expect(videoEl.currentTime).toBeCloseTo(2.0, 5);
    });
  });

  describe("live trim changes during active playback", () => {
    it("enforces Start at and End at changes immediately during active playback without disrupting playback already inside range", async () => {
      const user = userEvent.setup();

      const { rerender } = render(
        <ClipMonitorPlayer
          rankNumber={1}
          clipId="clip-live-1"
          isSelected={true}
          isTemporarySession={true}
          projectId={null}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          startUs={2_000_000}
          endUs={10_000_000}
          volumePercent={100}
        />,
      );

      const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
      Object.defineProperty(videoEl, "duration", { configurable: true, value: 14 });
      Object.defineProperty(videoEl, "paused", { configurable: true, value: true });
      fireEvent.loadedMetadata(videoEl);

      // Start active playback and advance to 5.0s
      await user.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
      Object.defineProperty(videoEl, "paused", { configurable: true, value: false });
      fireEvent.playing(videoEl);
      videoEl.currentTime = 5.0;
      fireEvent.timeUpdate(videoEl);
      pauseSpy.mockClear();

      // 1. Changing Start at from 2.0s -> 3.0s while playhead is at 5.0s (inside range) MUST NOT jump or pause
      rerender(
        <ClipMonitorPlayer
          rankNumber={1}
          clipId="clip-live-1"
          isSelected={true}
          isTemporarySession={true}
          projectId={null}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          startUs={3_000_000}
          endUs={10_000_000}
          volumePercent={100}
        />,
      );
      expect(videoEl.currentTime).toBeCloseTo(5.0, 5);
      expect(pauseSpy).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Pause Video Rank 1" })).toBeInTheDocument();

      // 2. Increasing Start at to 7.0s while playhead is behind at 5.0s immediately jumps forward to 7.0s and keeps playing
      rerender(
        <ClipMonitorPlayer
          rankNumber={1}
          clipId="clip-live-1"
          isSelected={true}
          isTemporarySession={true}
          projectId={null}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          startUs={7_000_000}
          endUs={10_000_000}
          volumePercent={100}
        />,
      );
      expect(videoEl.currentTime).toBeCloseTo(7.0, 5);
      expect(pauseSpy).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Pause Video Rank 1" })).toBeInTheDocument();

      // 3. Lowering End at to 9.0s while playhead is at 7.0s (still < 9.0s) MUST NOT pause or jump
      rerender(
        <ClipMonitorPlayer
          rankNumber={1}
          clipId="clip-live-1"
          isSelected={true}
          isTemporarySession={true}
          projectId={null}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          startUs={7_000_000}
          endUs={9_000_000}
          volumePercent={100}
        />,
      );
      expect(videoEl.currentTime).toBeCloseTo(7.0, 5);
      expect(pauseSpy).not.toHaveBeenCalled();

      // Advance playhead to 8.5s during playback, then lower End at to 8.0s -> immediately clamps & pauses cleanly at 8.0s
      videoEl.currentTime = 8.5;
      fireEvent.timeUpdate(videoEl);

      rerender(
        <ClipMonitorPlayer
          rankNumber={1}
          clipId="clip-live-1"
          isSelected={true}
          isTemporarySession={true}
          projectId={null}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          startUs={7_000_000}
          endUs={8_000_000}
          volumePercent={100}
        />,
      );
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(videoEl.currentTime).toBeCloseTo(8.0, 5);
      expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:08 / 0:14");
      expect(screen.getByRole("button", { name: "Play Video Rank 1" })).toBeInTheDocument();
    });

    it("pauses cleanly at End at when playback reaches trim-out on timeupdate", async () => {
      const user = userEvent.setup();

      render(
        <ClipMonitorPlayer
          rankNumber={1}
          clipId="clip-live-2"
          isSelected={true}
          isTemporarySession={true}
          projectId={null}
          assignedAsset={FOURTEEN_SECOND_VIDEO}
          startUs={2_000_000}
          endUs={10_000_000}
          volumePercent={100}
        />,
      );

      const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
      Object.defineProperty(videoEl, "duration", { configurable: true, value: 14 });
      Object.defineProperty(videoEl, "paused", { configurable: true, value: true });
      fireEvent.loadedMetadata(videoEl);

      await user.click(screen.getByRole("button", { name: "Play Video Rank 1" }));
      Object.defineProperty(videoEl, "paused", { configurable: true, value: false });
      fireEvent.playing(videoEl);
      pauseSpy.mockClear();

      videoEl.currentTime = 10.0;
      fireEvent.timeUpdate(videoEl);

      expect(pauseSpy).toHaveBeenCalledTimes(1);
      expect(videoEl.currentTime).toBeCloseTo(10.0, 5);
      expect(screen.getByTestId("clip-monitor-timecode-1")).toHaveTextContent("0:10 / 0:14");
      expect(screen.getByRole("button", { name: "Play Video Rank 1" })).toBeInTheDocument();
    });
  });
});
