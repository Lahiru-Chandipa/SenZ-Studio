import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_IMAGE_DURATION_US,
  buildRankingPreviewSequence,
  computePreviewMediaBoxStyle,
  createShuffledClipOrder,
  localSourceToGlobalUs,
  locateSequencePositionUs,
  orderRankingClipsForPlayback,
  reconcileShuffledClipOrder,
  sanitizePreviewHexColor,
} from "../../../src/lib/composition/rankingPreviewSequence";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type RankingClip,
  type RankingClipProperties,
} from "../../../src/lib/schemas/ranking";
import { usePlaybackStore } from "../../../src/stores/playbackStore";

function makeAsset(overrides: Partial<MediaAsset> & { id: string }): MediaAsset {
  return {
    kind: "video",
    display_name: `${overrides.id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/tmp/fixtures/${overrides.id}.mp4`,
    file_size_bytes: 1_048_576,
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
  propertiesOverride?: Partial<RankingClipProperties>,
): RankingClip {
  const properties: RankingClipProperties = {
    ...DEFAULT_RANKING_CLIP_PROPERTIES,
    ...propertiesOverride,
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

describe("rankingPreviewSequence — pure integer-microsecond assembled sequence model", () => {
  it("builds an empty sequence with no persistent ranking numbers when no slots have assigned media", () => {
    const clips = [
      makeClip({ id: "slot-1", rank_number: 1, playback_order: 0 }),
      makeClip(
        { id: "slot-2", rank_number: 2, playback_order: 1 },
        {
          number_appearance: {
            ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
            label_override: "#2",
            color: "#EF4444",
            size_percent: 125,
          },
        },
      ),
    ];

    const sequence = buildRankingPreviewSequence({
      clips,
      assetsById: new Map(),
      customPlaybackOrder: false,
      playbackMode: "manual",
    });

    expect(sequence.segments).toHaveLength(0);
    expect(sequence.totalDurationUs).toBe(0);
    expect(sequence.assignedSlotCount).toBe(0);
    expect(sequence.totalSlotCount).toBe(2);
    expect(sequence.skippedSlots).toEqual([
      { clipId: "slot-1", rankNumber: 1, reason: "empty", assetName: null },
      { clipId: "slot-2", rankNumber: 2, reason: "empty", assetName: null },
    ]);
    // All configured slots STILL generate ascending ranking numbers even with 0 assigned media
    expect(sequence.ladderItems.map((item) => ({ rankNumber: item.rankNumber, label: item.label, hasPlayableMedia: item.hasPlayableMedia }))).toEqual([
      { rankNumber: 1, label: "1.", hasPlayableMedia: false },
      { rankNumber: 2, label: "2.", hasPlayableMedia: false },
    ]);
    expect(locateSequencePositionUs(sequence, 0)).toBeNull();
  });

  it("computes exact integer-microsecond cumulative timelines across videos, still images (3.0s default), and skipped slots", () => {
    const videoA = makeAsset({ id: "vid-a", duration_us: 12_766_667 });
    const missingB = makeAsset({ id: "vid-missing", is_missing: true, duration_us: 8_000_000 });
    const imgC = makeAsset({
      id: "img-c",
      kind: "image",
      display_name: "poster.png",
      duration_us: null,
      has_audio: false,
    });
    const vidZero = makeAsset({ id: "vid-zero", duration_us: 5_000_000 });

    const assetsById = new Map<string, MediaAsset>([
      [videoA.id, videoA],
      [missingB.id, missingB],
      [imgC.id, imgC],
      [vidZero.id, vidZero],
    ]);

    const clips = [
      // Legacy invalid end_us > sourceDurationUs must clamp cleanly to exact 12_766_667 µs
      makeClip(
        {
          id: "slot-1",
          rank_number: 1,
          playback_order: 0,
          media_asset_id: videoA.id,
          start_us: 2_000_000,
          end_us: 17_600_000,
          volume: 0.65,
          title_text: "Storm Clip",
        },
        { is_muted: false },
      ),
      makeClip({
        id: "slot-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: null,
      }),
      makeClip({
        id: "slot-3",
        rank_number: 3,
        playback_order: 2,
        media_asset_id: missingB.id,
        start_us: 0,
        end_us: 4_000_000,
      }),
      // Image with start=0, end=0 uses documented DEFAULT_IMAGE_DURATION_US (3_000_000 µs)
      makeClip(
        {
          id: "slot-4",
          rank_number: 4,
          playback_order: 3,
          media_asset_id: imgC.id,
          start_us: 0,
          end_us: 0,
          volume: 0.8,
        },
        { is_muted: true },
      ),
      // Zero-duration trim (3.0s..3.0s) must be skipped so playback never loops
      makeClip({
        id: "slot-5",
        rank_number: 5,
        playback_order: 4,
        media_asset_id: vidZero.id,
        start_us: 3_000_000,
        end_us: 3_000_000,
      }),
    ];

    const sequence = buildRankingPreviewSequence({
      clips,
      assetsById,
      customPlaybackOrder: false,
      playbackMode: "manual",
    });

    expect(DEFAULT_IMAGE_DURATION_US).toBe(3_000_000);
    expect(sequence.assignedSlotCount).toBe(4);
    expect(sequence.segments).toHaveLength(2);

    const seg0 = sequence.segments[0]!;
    expect(seg0.clipId).toBe("slot-1");
    expect(seg0.trimStartUs).toBe(2_000_000);
    expect(seg0.trimEndUs).toBe(12_766_667);
    expect(seg0.durationUs).toBe(10_766_667);
    expect(seg0.timelineStartUs).toBe(0);
    expect(seg0.timelineEndUs).toBe(10_766_667);
    expect(seg0.volumePercent).toBe(65);
    expect(seg0.isMuted).toBe(false);

    const seg1 = sequence.segments[1]!;
    expect(seg1.clipId).toBe("slot-4");
    expect(seg1.trimStartUs).toBe(0);
    expect(seg1.trimEndUs).toBe(3_000_000);
    expect(seg1.durationUs).toBe(3_000_000);
    expect(seg1.timelineStartUs).toBe(10_766_667);
    expect(seg1.timelineEndUs).toBe(13_766_667);
    expect(seg1.isMuted).toBe(true);

    expect(sequence.totalDurationUs).toBe(13_766_667);
    expect(sequence.skippedSlots).toEqual([
      { clipId: "slot-2", rankNumber: 2, reason: "empty", assetName: null },
      { clipId: "slot-3", rankNumber: 3, reason: "missing", assetName: "vid-missing.mp4" },
      { clipId: "slot-5", rankNumber: 5, reason: "zero_duration", assetName: "vid-zero.mp4" },
    ]);
  });

  it("supports custom trimmed durations on still images and consecutive slots sharing the exact same source asset", () => {
    const sharedVideo = makeAsset({ id: "shared-vid", duration_us: 15_000_000 });
    const customImage = makeAsset({ id: "still-1", kind: "image", duration_us: null });
    const assetsById = new Map<string, MediaAsset>([
      [sharedVideo.id, sharedVideo],
      [customImage.id, customImage],
    ]);

    const clips = [
      makeClip({
        id: "slot-1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: sharedVideo.id,
        start_us: 1_000_000,
        end_us: 4_000_000,
        volume: 0.4,
        title_text: "First Cut",
      }),
      makeClip({
        id: "slot-2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: sharedVideo.id,
        start_us: 8_000_000,
        end_us: 12_000_000,
        volume: 0.0,
        title_text: "Second Cut",
      }),
      makeClip({
        id: "slot-3",
        rank_number: 3,
        playback_order: 2,
        media_asset_id: customImage.id,
        start_us: 1_000_000,
        end_us: 5_500_000,
        title_text: "Custom Image Hold",
      }),
    ];

    const sequence = buildRankingPreviewSequence({
      clips,
      assetsById,
      customPlaybackOrder: false,
      playbackMode: "manual",
    });

    expect(sequence.segments).toHaveLength(3);
    expect(sequence.segments[0]!.asset.id).toBe("shared-vid");
    expect(sequence.segments[1]!.asset.id).toBe("shared-vid");
    expect(sequence.segments[0]!.durationUs).toBe(3_000_000);
    expect(sequence.segments[1]!.durationUs).toBe(4_000_000);
    expect(sequence.segments[1]!.isMuted).toBe(true); // 0% volume is consistently muted
    expect(sequence.segments[2]!.durationUs).toBe(4_500_000);
    expect(sequence.totalDurationUs).toBe(11_500_000);
  });

  it("respects rank order, manual custom playback order, and deterministic session-stable shuffle order", () => {
    const assetA = makeAsset({ id: "a", duration_us: 2_000_000 });
    const assetB = makeAsset({ id: "b", duration_us: 3_000_000 });
    const assetC = makeAsset({ id: "c", duration_us: 4_000_000 });
    const assetsById = new Map<string, MediaAsset>([
      [assetA.id, assetA],
      [assetB.id, assetB],
      [assetC.id, assetC],
    ]);

    // Countdown manual playback order: #3 -> #2 -> #1
    const clips = [
      makeClip({ id: "s1", rank_number: 1, playback_order: 2, media_asset_id: "a", end_us: 2_000_000 }),
      makeClip({ id: "s2", rank_number: 2, playback_order: 1, media_asset_id: "b", end_us: 3_000_000 }),
      makeClip({ id: "s3", rank_number: 3, playback_order: 0, media_asset_id: "c", end_us: 4_000_000 }),
    ];

    const rankOrdered = orderRankingClipsForPlayback(clips, false, "manual");
    expect(rankOrdered.map((c) => c.id)).toEqual(["s1", "s2", "s3"]);

    const manualOrdered = buildRankingPreviewSequence({
      clips,
      assetsById,
      customPlaybackOrder: true,
      playbackMode: "manual",
    });
    expect(manualOrdered.segments.map((s) => s.clipId)).toEqual(["s3", "s2", "s1"]);
    // Ladder stays canonical rank order 1..N even when playback order is countdown 3->2->1
    expect(manualOrdered.ladderItems.map((item) => item.rankNumber)).toEqual([1, 2, 3]);

    const shuffled1 = createShuffledClipOrder(["s1", "s2", "s3"], 42);
    const shuffled1Repeat = createShuffledClipOrder(["s1", "s2", "s3"], 42);
    expect(shuffled1).toEqual(shuffled1Repeat);

    // Re-shuffling with previousOrder guarantees a distinct order when >= 2 clips exist
    const shuffledDistinct = createShuffledClipOrder(["s1", "s2", "s3"], 42, shuffled1);
    expect(shuffledDistinct).not.toEqual(shuffled1);
    expect([...shuffledDistinct].sort()).toEqual(["s1", "s2", "s3"]);

    // Reconciling with identical IDs preserves exact existing order (no shuffle jitter on edits)
    const preserved = reconcileShuffledClipOrder(shuffled1, ["s3", "s1", "s2"], 99);
    expect(preserved).toEqual(shuffled1);

    // Reconciling when deleting s2 and adding s4 removes s2 and appends s4 cleanly
    const reconciled = reconcileShuffledClipOrder(["s3", "s2", "s1"], ["s1", "s3", "s4"], 7);
    expect(reconciled).toEqual(["s3", "s1", "s4"]);

    const shuffleSequence = buildRankingPreviewSequence({
      clips,
      assetsById,
      customPlaybackOrder: true,
      playbackMode: "shuffle",
      shuffledClipOrder: ["s2", "s1", "s3"],
    });
    expect(shuffleSequence.segments.map((s) => s.clipId)).toEqual(["s2", "s1", "s3"]);
  });

  it("maps global seek positions and local source positions accurately across segment boundaries", () => {
    const assetA = makeAsset({ id: "a", duration_us: 10_000_000 });
    const assetB = makeAsset({ id: "b", duration_us: 10_000_000 });
    const assetsById = new Map<string, MediaAsset>([
      [assetA.id, assetA],
      [assetB.id, assetB],
    ]);

    const clips = [
      makeClip({
        id: "s1",
        rank_number: 1,
        playback_order: 0,
        media_asset_id: "a",
        start_us: 2_000_000,
        end_us: 5_000_000, // 3.0s -> [0, 3_000_000)
      }),
      makeClip({
        id: "s2",
        rank_number: 2,
        playback_order: 1,
        media_asset_id: "b",
        start_us: 4_000_000,
        end_us: 9_000_000, // 5.0s -> [3_000_000, 8_000_000)
      }),
    ];

    const seq = buildRankingPreviewSequence({
      clips,
      assetsById,
      customPlaybackOrder: false,
      playbackMode: "manual",
    });

    // Clamping below 0 -> start of segment 0
    expect(locateSequencePositionUs(seq, -500_000)).toMatchObject({
      segmentIndex: 0,
      globalTimeUs: 0,
      localSourceUs: 2_000_000,
      atSequenceEnd: false,
    });

    // Mid-segment 0 (1.25s global -> 3.25s local)
    expect(locateSequencePositionUs(seq, 1_250_000)).toMatchObject({
      segmentIndex: 0,
      globalTimeUs: 1_250_000,
      localSourceUs: 3_250_000,
      atSequenceEnd: false,
    });

    // Exact last microsecond of segment 0
    expect(locateSequencePositionUs(seq, 2_999_999)).toMatchObject({
      segmentIndex: 0,
      globalTimeUs: 2_999_999,
      localSourceUs: 4_999_999,
      atSequenceEnd: false,
    });

    // Exact boundary start of segment 1 (3.0s global -> 4.0s local)
    expect(locateSequencePositionUs(seq, 3_000_000)).toMatchObject({
      segmentIndex: 1,
      globalTimeUs: 3_000_000,
      localSourceUs: 4_000_000,
      atSequenceEnd: false,
    });

    // Exact end and beyond end clamp to end of final segment
    expect(locateSequencePositionUs(seq, 8_000_000)).toMatchObject({
      segmentIndex: 1,
      globalTimeUs: 8_000_000,
      localSourceUs: 9_000_000,
      atSequenceEnd: true,
    });
    expect(locateSequencePositionUs(seq, 99_000_000)).toMatchObject({
      segmentIndex: 1,
      globalTimeUs: 8_000_000,
      localSourceUs: 9_000_000,
      atSequenceEnd: true,
    });

    // Local-to-global inverse mapping with clamping
    const seg1 = seq.segments[1]!;
    expect(localSourceToGlobalUs(seg1, 2_000_000)).toBe(3_000_000); // below trimStart clamps to segment start
    expect(localSourceToGlobalUs(seg1, 6_500_000)).toBe(5_500_000);
    expect(localSourceToGlobalUs(seg1, 15_000_000)).toBe(8_000_000); // above trimEnd clamps to segment end
  });

  it("computes deterministic media box layout and sanitizes hex colors safely", () => {
    expect(
      computePreviewMediaBoxStyle(80, { top: 0, right: 0, left: 0, bottom: 0 }),
    ).toEqual({
      heightPercent: 80,
      topPercent: 10,
      translateXPercent: 0,
      translateYPercent: 0,
      objectFit: "contain",
    });

    expect(
      computePreviewMediaBoxStyle(140, { top: 100, bottom: -100, left: 50, right: -50 }),
    ).toEqual({
      heightPercent: 100,
      topPercent: 0,
      translateXPercent: 25,
      translateYPercent: 50,
      objectFit: "contain",
    });

    expect(computePreviewMediaBoxStyle(2, { top: 0, bottom: 40, left: 0, right: 80 })).toEqual({
      heightPercent: 10,
      topPercent: 45,
      translateXPercent: -20,
      translateYPercent: -10,
      objectFit: "contain",
    });

    expect(sanitizePreviewHexColor("#1a2b3c")).toBe("#1A2B3C");
    expect(sanitizePreviewHexColor("#2B")).toBe("#2B2A2A");
    expect(sanitizePreviewHexColor("invalid", "#000000")).toBe("#000000");
  });
});

describe("usePlaybackStore — single-owner mutual exclusion between Clip Monitor and Main Ranking Preview", () => {
  beforeEach(() => {
    usePlaybackStore.getState().resetPlayback();
  });

  it("pauses active Clip Monitor and clears pending Play when Main Ranking Preview starts", () => {
    const store = usePlaybackStore.getState();
    store.requestPlayForClip("slot-1", "asset-1");
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("clip-monitor");
    expect(usePlaybackStore.getState().pendingPlayRequest?.clipId).toBe("slot-1");

    store.setActivePlaybackClip("slot-1");
    expect(usePlaybackStore.getState().activePlaybackClipId).toBe("slot-1");

    store.startMainPreviewPlayback();
    const afterMain = usePlaybackStore.getState();
    expect(afterMain.activePlaybackSurface).toBe("main-preview");
    expect(afterMain.activePlaybackClipId).toBeNull();
    expect(afterMain.pendingPlayRequest).toBeNull();
  });

  it("keeps Main Ranking Preview running on passive slot selection (Decision 4 Option A) but pauses it when Clip Monitor Play is triggered", () => {
    const store = usePlaybackStore.getState();
    store.selectClip("slot-1");
    store.startMainPreviewPlayback();

    // Passive selection of another slot changes only selectedClipId
    store.selectClip("slot-2");
    expect(usePlaybackStore.getState().selectedClipId).toBe("slot-2");
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");

    // Clicking Play in Clip Monitor immediately takes ownership from Main Ranking Preview
    store.requestPlayForClip("slot-2", "asset-2");
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("clip-monitor");
    expect(usePlaybackStore.getState().pendingPlayRequest?.clipId).toBe("slot-2");

    // Cancelling that pending Play while nothing is playing returns surface to "none"
    const reqId = usePlaybackStore.getState().pendingPlayRequest!.requestId;
    store.clearPendingPlay(reqId);
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
  });

  it("does not accidentally stop Clip Monitor when stopMainPreviewPlayback is called", () => {
    const store = usePlaybackStore.getState();
    store.setActivePlaybackClip("slot-1");
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("clip-monitor");

    store.stopMainPreviewPlayback();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("clip-monitor");
    expect(usePlaybackStore.getState().activePlaybackClipId).toBe("slot-1");

    store.startMainPreviewPlayback();
    store.stopMainPreviewPlayback();
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("none");
  });
});
