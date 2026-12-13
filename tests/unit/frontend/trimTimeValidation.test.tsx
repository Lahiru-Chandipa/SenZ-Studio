import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, ...args: unknown[]) => {
    if (cmd === "resolve_media_playback_source") {
      return Promise.resolve({
        status: "ready",
        url: `senzmedia://localhost/${"a".repeat(64)}`,
        grant_id: "a".repeat(64),
        scope: "project",
        kind: "video",
        format: "mp4",
        mime_type: "video/mp4",
        file_size_bytes: 3_145_728,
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

import { RankingClipCard } from "../../../src/features/video-ranking/RankingClipCard";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import { DEFAULT_RANKING_CLIP_PROPERTIES, type RankingClip } from "../../../src/lib/schemas/ranking";
import {
  clampPersistedTrimToSourceUs,
  formatSecondsInputUs,
  parseDecimalSecondsToUs,
  resolveAndValidateTrimBoundsUs,
  resolveLiveTrimUs,
} from "../../../src/lib/time/trimTime";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

describe("Part 1: Integer-Microsecond Trim Time Parsing & End-at Validation", () => {
  describe("parseDecimalSecondsToUs (pure integer arithmetic)", () => {
    it("parses exact decimal strings without IEEE-754 float drift", () => {
      expect(parseDecimalSecondsToUs("0")).toBe(0);
      expect(parseDecimalSecondsToUs("0.0")).toBe(0);
      expect(parseDecimalSecondsToUs("0.29")).toBe(290_000);
      expect(parseDecimalSecondsToUs("0.57")).toBe(570_000);
      expect(parseDecimalSecondsToUs("12.8")).toBe(12_800_000);
      expect(parseDecimalSecondsToUs("12.766667")).toBe(12_766_667);
      expect(parseDecimalSecondsToUs(".5")).toBe(500_000);
      expect(parseDecimalSecondsToUs("12.")).toBe(12_000_000);
      expect(parseDecimalSecondsToUs("  7.050  ")).toBe(7_050_000);
      // 7th decimal digit rounds half-up to nearest microsecond
      expect(parseDecimalSecondsToUs("1.0000004")).toBe(1_000_000);
      expect(parseDecimalSecondsToUs("1.0000005")).toBe(1_000_001);
    });

    it("rejects negative, malformed, scientific-notation, and empty strings", () => {
      expect(parseDecimalSecondsToUs("")).toBeNull();
      expect(parseDecimalSecondsToUs("   ")).toBeNull();
      expect(parseDecimalSecondsToUs(".")).toBeNull();
      expect(parseDecimalSecondsToUs("-0.1")).toBeNull();
      expect(parseDecimalSecondsToUs("1.2.3")).toBeNull();
      expect(parseDecimalSecondsToUs("1e5")).toBeNull();
      expect(parseDecimalSecondsToUs("NaN")).toBeNull();
      expect(parseDecimalSecondsToUs("12.8s")).toBeNull();
    });
  });

  describe("resolveAndValidateTrimBoundsUs", () => {
    it("accepts exact equality with source duration and rejects values strictly above it", () => {
      // Exact 12.8s (12_800_000 µs)
      const exact = resolveAndValidateTrimBoundsUs({
        startText: "0.0",
        endText: "12.8",
        originalStartUs: 0,
        originalEndUs: 12_800_000,
        startEdited: false,
        endEdited: true,
        sourceDurationUs: 12_800_000,
      });
      expect(exact).toEqual({ ok: true, startUs: 0, endUs: 12_800_000 });

      // Slightly below source duration
      const below = resolveAndValidateTrimBoundsUs({
        startText: "1.5",
        endText: "12.799999",
        originalStartUs: 0,
        originalEndUs: 12_800_000,
        startEdited: true,
        endEdited: true,
        sourceDurationUs: 12_800_000,
      });
      expect(below).toEqual({ ok: true, startUs: 1_500_000, endUs: 12_799_999 });

      // Strictly above source duration (even by 1 µs or 0.01s or 0.1s) -> MUST be rejected
      for (const badEnd of ["12.800001", "12.81", "12.9", "15.0"]) {
        const above = resolveAndValidateTrimBoundsUs({
          startText: "0.0",
          endText: badEnd,
          originalStartUs: 0,
          originalEndUs: 12_800_000,
          startEdited: false,
          endEdited: true,
          sourceDurationUs: 12_800_000,
        });
        expect(above.ok).toBe(false);
        if (!above.ok) {
          expect(above.error).toBe("End time cannot exceed source media duration (12.8s).");
        }
      }
    });

    it("handles fractional durations that round UP in 1-decimal display (12.766667s -> 12.8s)", () => {
      const fractionalUs = 12_766_667;
      expect(formatSecondsInputUs(fractionalUs)).toBe("12.8");

      // 1. Default / unchanged End at preserves exact 12_766_667 µs (never rounded up to 12_800_000)
      const untouched = resolveAndValidateTrimBoundsUs({
        startText: "0.0",
        endText: "12.8",
        originalStartUs: 0,
        originalEndUs: fractionalUs,
        startEdited: false,
        endEdited: false,
        sourceDurationUs: fractionalUs,
      });
      expect(untouched).toEqual({ ok: true, startUs: 0, endUs: fractionalUs });

      // 2. User explicitly enters the exact displayed duration "12.8" -> normalized to exact 12_766_667 µs
      const reEnteredDisplayed = resolveAndValidateTrimBoundsUs({
        startText: "2.0",
        endText: "12.8",
        originalStartUs: 0,
        originalEndUs: 10_000_000,
        startEdited: true,
        endEdited: true,
        sourceDurationUs: fractionalUs,
      });
      expect(reEnteredDisplayed).toEqual({ ok: true, startUs: 2_000_000, endUs: fractionalUs });

      // 3. Exact microsecond value or value slightly below duration is valid
      const exactMicro = resolveAndValidateTrimBoundsUs({
        startText: "0.0",
        endText: "12.766667",
        originalStartUs: 0,
        originalEndUs: fractionalUs,
        startEdited: false,
        endEdited: true,
        sourceDurationUs: fractionalUs,
      });
      expect(exactMicro).toEqual({ ok: true, startUs: 0, endUs: fractionalUs });

      const slightlyBelow = resolveAndValidateTrimBoundsUs({
        startText: "0.0",
        endText: "12.7",
        originalStartUs: 0,
        originalEndUs: fractionalUs,
        startEdited: false,
        endEdited: true,
        sourceDurationUs: fractionalUs,
      });
      expect(slightlyBelow).toEqual({ ok: true, startUs: 0, endUs: 12_700_000 });

      // 4. Values genuinely above duration (NOT the displayed 12.8 rounding alias) MUST be rejected
      for (const badEnd of ["12.79", "12.81", "12.9", "13.0"]) {
        const rejected = resolveAndValidateTrimBoundsUs({
          startText: "0.0",
          endText: badEnd,
          originalStartUs: 0,
          originalEndUs: fractionalUs,
          startEdited: false,
          endEdited: true,
          sourceDurationUs: fractionalUs,
        });
        expect(rejected.ok).toBe(false);
      }
    });

    it("handles fractional durations that round DOWN in 1-decimal display (12.740000s -> 12.7s)", () => {
      const fractionalDownUs = 12_740_000;
      expect(formatSecondsInputUs(fractionalDownUs)).toBe("12.7");

      // Unchanged preserves exact 12_740_000 µs
      expect(
        resolveAndValidateTrimBoundsUs({
          startText: "0.0",
          endText: "12.7",
          originalStartUs: 0,
          originalEndUs: fractionalDownUs,
          startEdited: false,
          endEdited: false,
          sourceDurationUs: fractionalDownUs,
        }),
      ).toEqual({ ok: true, startUs: 0, endUs: fractionalDownUs });

      // Exact 12.74 is valid; 12.75 and 12.8 are strictly rejected
      expect(
        resolveAndValidateTrimBoundsUs({
          startText: "0.0",
          endText: "12.74",
          originalStartUs: 0,
          originalEndUs: fractionalDownUs,
          startEdited: false,
          endEdited: true,
          sourceDurationUs: fractionalDownUs,
        }),
      ).toEqual({ ok: true, startUs: 0, endUs: 12_740_000 });

      expect(
        resolveAndValidateTrimBoundsUs({
          startText: "0.0",
          endText: "12.75",
          originalStartUs: 0,
          originalEndUs: fractionalDownUs,
          startEdited: false,
          endEdited: true,
          sourceDurationUs: fractionalDownUs,
        }).ok,
      ).toBe(false);

      expect(
        resolveAndValidateTrimBoundsUs({
          startText: "0.0",
          endText: "12.8",
          originalStartUs: 0,
          originalEndUs: fractionalDownUs,
          startEdited: false,
          endEdited: true,
          sourceDurationUs: fractionalDownUs,
        }).ok,
      ).toBe(false);
    });

    it("preserves exact fractional endUs in live preview resolution when untouched and clamps invalid overflow", () => {
      expect(
        resolveLiveTrimUs({
          startText: "0.0",
          endText: "12.8",
          originalStartUs: 0,
          originalEndUs: 12_766_667,
          startEdited: false,
          endEdited: false,
          sourceDurationUs: 12_766_667,
        }),
      ).toEqual({ startUs: 0, endUs: 12_766_667 });

      // Never leaks 17_600_000 µs to live preview/timeline when user types 17.6 on a 12.8s clip
      expect(
        resolveLiveTrimUs({
          startText: "0.0",
          endText: "17.6",
          originalStartUs: 0,
          originalEndUs: 12_766_667,
          startEdited: false,
          endEdited: true,
          sourceDurationUs: 12_766_667,
        }),
      ).toEqual({ startUs: 0, endUs: 12_766_667 });

      // Clamps legacy invalid persisted trim values cleanly in integer microseconds
      expect(clampPersistedTrimToSourceUs(0, 17_600_000, 12_766_667)).toEqual({
        startUs: 0,
        endUs: 12_766_667,
      });
      expect(clampPersistedTrimToSourceUs(15_000_000, 17_600_000, 12_766_667)).toEqual({
        startUs: 12_766_667,
        endUs: 12_766_667,
      });
    });
  });

  describe("RankingClipCard End-at integration", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      mockIsTauri.mockReturnValue(true);
      useProjectStore.getState().reset();
      useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
      usePlaybackStore.getState().resetPlayback();

      Object.defineProperty(HTMLMediaElement.prototype, "pause", {
        configurable: true,
        value: vi.fn(),
      });
      Object.defineProperty(HTMLMediaElement.prototype, "load", {
        configurable: true,
        value: vi.fn(),
      });
    });

    it("accepts default newly assigned fractional clip (12.766667s displayed as 12.8) without false error, normalizes re-entered 12.8, and rejects 12.9", async () => {
      const fractionalDurationUs = 12_766_667;
      const asset: MediaAsset = {
        id: "asset-frac-1",
        kind: "video",
        display_name: "weather-12-8.mp4",
        storage_mode: "external",
        source_type: "local_file",
        source_url: null,
        source_provider: null,
        file_path: "/Users/test/Videos/weather-12-8.mp4",
        file_size_bytes: 5_000_000,
        content_hash: "f".repeat(64),
        duration_us: fractionalDurationUs,
        width: 1080,
        height: 1920,
        fps_num: 30000,
        fps_den: 1001,
        has_audio: true,
        codec_name: "h264",
        thumbnail_path: null,
        waveform_path: null,
        proxy_path: null,
        is_missing: false,
        imported_at: "2026-12-12T00:00:00Z",
      };

      const clip: RankingClip = {
        id: "temp-slot-1",
        ranking_config_id: "temp-draft-ranking-config",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: asset.id,
        start_us: 0,
        end_us: fractionalDurationUs,
        volume: 1.0,
        title_text: "",
        properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
        created_at: "2026-12-12T00:00:00Z",
        updated_at: "2026-12-12T00:00:00Z",
      };

      useDraftRankingStore.setState({
        mediaAssets: [asset],
        clips: [clip],
      });

      render(
        <RankingClipCard
          rankNumber={1}
          defaultExpanded={true}
          isSelected={true}
          isTemporarySession={true}
          clip={clip}
          assignedAsset={asset}
          projectAssets={[asset]}
        />,
      );

      const endInput = screen.getByLabelText("Video Rank 1 End at seconds") as HTMLInputElement;
      expect(endInput.value).toBe("12.8");

      // 1. Blurring untouched default End at (12.8) produces NO validation error and preserves exact 12_766_667 µs
      fireEvent.blur(endInput);
      await waitFor(() => {
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });
      expect(useDraftRankingStore.getState().clips[0]?.end_us).toBe(fractionalDurationUs);

      // 2. Editing End at to 10.0 then back to displayed 12.8 succeeds and normalizes to exact 12_766_667 µs
      fireEvent.change(endInput, { target: { value: "10.0" } });
      fireEvent.blur(endInput);
      expect(useDraftRankingStore.getState().clips[0]?.end_us).toBe(10_000_000);

      fireEvent.change(endInput, { target: { value: "12.8" } });
      fireEvent.blur(endInput);
      await waitFor(() => {
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      });
      expect(useDraftRankingStore.getState().clips[0]?.end_us).toBe(fractionalDurationUs);

      // 3. Entering genuinely exceeding value 12.9 shows validation error, reverts input (never leaves invalid value stuck), and does not overwrite persisted end_us
      fireEvent.change(endInput, { target: { value: "12.9" } });
      expect(screen.getByRole("alert")).toHaveTextContent(
        "End time cannot exceed source media duration (12.8s).",
      );
      fireEvent.blur(endInput);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "End time cannot exceed source media duration (12.8s).",
      );
      expect(endInput.value).toBe("12.8");
      expect(useDraftRankingStore.getState().clips[0]?.end_us).toBe(fractionalDurationUs);
    });

    it("exposes authoritative max on Start/End inputs, rejects 17.6s on a 12.8s clip, blocks invalid draft store writes, and sanitizes existing invalid saved clips", async () => {
      const fractionalDurationUs = 12_766_667;
      const asset: MediaAsset = {
        id: "asset-12-8",
        kind: "video",
        display_name: "clip-12-8.mp4",
        storage_mode: "external",
        source_type: "local_file",
        source_url: null,
        source_provider: null,
        file_path: "/Users/test/Videos/clip-12-8.mp4",
        file_size_bytes: 5_000_000,
        content_hash: "e".repeat(64),
        duration_us: fractionalDurationUs,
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

      // Simulate an existing saved clip whose end_us was previously stored as invalid 17.6s
      const legacyInvalidClip: RankingClip = {
        id: "temp-slot-legacy",
        ranking_config_id: "temp-draft-ranking-config",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: asset.id,
        start_us: 0,
        end_us: 17_600_000,
        volume: 1.0,
        title_text: "",
        properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
        created_at: "2026-12-13T00:00:00Z",
        updated_at: "2026-12-13T00:00:00Z",
      };

      useDraftRankingStore.setState({
        mediaAssets: [asset],
        clips: [legacyInvalidClip],
      });

      // Draft store directly rejects writes exceeding source duration
      const rejectedUpdate = useDraftRankingStore.getState().updateSlot({
        clip_id: legacyInvalidClip.id,
        start_us: 0,
        end_us: 17_600_000,
      });
      expect(rejectedUpdate).toBeNull();

      render(
        <RankingClipCard
          rankNumber={1}
          defaultExpanded={true}
          isSelected={true}
          isTemporarySession={true}
          clip={legacyInvalidClip}
          assignedAsset={asset}
          projectAssets={[asset]}
        />,
      );

      const startInput = screen.getByLabelText("Video Rank 1 Start at seconds") as HTMLInputElement;
      const endInput = screen.getByLabelText("Video Rank 1 End at seconds") as HTMLInputElement;

      // 1. Both inputs expose the authoritative max duration ("12.8")
      expect(startInput.max).toBe("12.8");
      expect(endInput.max).toBe("12.8");

      // 2. Existing invalid saved 17.6s clip hydrates clamped to "12.8" (never shows 17.6)
      expect(endInput.value).toBe("12.8");

      // 3. Typing or pasting "17.6" shows immediate error and snaps back to "12.8" on Enter/blur
      fireEvent.change(endInput, { target: { value: "17.6" } });
      expect(screen.getByRole("alert")).toHaveTextContent(
        "End time cannot exceed source media duration (12.8s).",
      );
      fireEvent.keyDown(endInput, { key: "Enter" });
      expect(endInput.value).toBe("12.8");

      // 4. Playback pauses cleanly at authoritative 12.766667s boundary
      const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
      const pauseSpy = vi.spyOn(videoEl, "pause");
      Object.defineProperty(videoEl, "paused", { configurable: true, value: false });
      videoEl.currentTime = 12.8;
      fireEvent.timeUpdate(videoEl);
      expect(pauseSpy).toHaveBeenCalled();
      expect(videoEl.currentTime).toBeCloseTo(12.766667, 5);
    });
  });
});
