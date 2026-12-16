import type { MediaAsset } from "../schemas/media";
import {
  parseRankingClipProperties,
  type RankingClip,
  type RankingClipProperties,
} from "../schemas/ranking";
import {
  clampPersistedTrimToSourceUs,
  computeEffectiveTrimRangeUs,
} from "../time/trimTime";
import {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  computePreviewMediaBoxStyle,
  createRandomShuffledClipOrder,
  formatDefaultClipLabel,
  formatGeneratedRankClipLabel,
  resolvePersistentRankNumbers,
  sanitizePreviewHexColor,
  type CompositionRankSlotInput,
  type PreviewMediaBoxStyle,
  type ResolvedRankNumberBlock,
} from "./rankingComposition";

export {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  computePreviewMediaBoxStyle,
  createRandomShuffledClipOrder,
  formatDefaultClipLabel,
  formatGeneratedRankClipLabel,
  sanitizePreviewHexColor,
  type PreviewMediaBoxStyle,
};

/**
 * Default still-image clip duration in integer microseconds (3.0s).
 * Consistent with `docs/PRODUCT_REQUIREMENTS.md` §4.3, `ranking_service.rs`,
 * `draftRankingStore.ts`, and `ClipMonitorPlayer.tsx`.
 */
export const DEFAULT_IMAGE_DURATION_US = 3_000_000;

export type PreviewSegmentSkipReason =
  | "empty"
  | "missing"
  | "zero_duration"
  | "unsupported_preview"
  | "error";

export interface RankingPreviewSegment {
  clipId: string;
  rankNumber: number;
  playbackOrder: number;
  asset: MediaAsset;
  /** Full source media duration in integer microseconds (3_000_000+ for images). */
  sourceDurationUs: number;
  /** Inclusive trim start in source media integer microseconds. */
  trimStartUs: number;
  /** Inclusive trim end in source media integer microseconds. */
  trimEndUs: number;
  /** Exact playable duration (`trimEndUs - trimStartUs`), strictly > 0. */
  durationUs: number;
  /** Cumulative assembled timeline start offset in integer microseconds. */
  timelineStartUs: number;
  /** Cumulative assembled timeline end offset (`timelineStartUs + durationUs`). */
  timelineEndUs: number;
  /** Clamped clip volume gain in `[0, 1]`. */
  volume: number;
  /** Clamped integer clip volume percentage in `0..100`. */
  volumePercent: number;
  /** True when the clip is muted via persisted `is_muted` or `volume === 0`. */
  isMuted: boolean;
  titleText: string;
  properties: RankingClipProperties;
}

export interface SkippedRankingPreviewSlot {
  clipId: string;
  rankNumber: number;
  reason: PreviewSegmentSkipReason;
  assetName: string | null;
}

export interface RankingLadderItem extends ResolvedRankNumberBlock {
  hasPlayableMedia: boolean;
}

export interface RankingPreviewSequence {
  segments: readonly RankingPreviewSegment[];
  skippedSlots: readonly SkippedRankingPreviewSlot[];
  /** Persistent assigned ranking number blocks sorted by `rank_number ASC`, independent of playback order. */
  ladderItems: readonly RankingLadderItem[];
  /** All workspace slots normalized for shared composition resolution. */
  compositionSlots: readonly CompositionRankSlotInput[];
  /** Total assembled duration in integer microseconds across all playable segments. */
  totalDurationUs: number;
  /** Number of slots that currently reference a media asset (even if missing/unplayable). */
  assignedSlotCount: number;
  totalSlotCount: number;
}

export interface ValidatedClipPropertiesCache {
  readonly scopeId: string;
  readonly size: number;
  getOrParse: (clipId: string, rawJson: string) => RankingClipProperties;
  invalidateClip: (clipId: string) => void;
  pruneToClipIds: (activeClipIds: ReadonlySet<string>) => void;
  clear: () => void;
}

/**
 * Creates a bounded, scope-isolated cache of Zod-validated `RankingClipProperties`
 * keyed by `(clipId, rawJson)`.
 *
 * Security & lifecycle invariants:
 * - Never trusts unvalidated objects: every miss passes through `parseRankingClipProperties`
 *   (`JSON.parse` + `RankingClipPropertiesSchema.safeParse` with safe fallback).
 * - Never a global singleton: callers create one instance per project/session scope and
 *   call `clear()` on project switch, close, draft promotion, or unmount so projects can
 *   never contaminate each other.
 * - Automatically invalidates a clip whenever its `rawJson` string changes, and prunes
 *   deleted clip IDs via `pruneToClipIds` to prevent unbounded growth.
 */
export function createValidatedClipPropertiesCache(
  scopeId = "default",
): ValidatedClipPropertiesCache {
  const entries = new Map<string, { rawJson: string; parsed: RankingClipProperties }>();

  return {
    get scopeId() {
      return scopeId;
    },
    get size() {
      return entries.size;
    },
    getOrParse: (clipId: string, rawJson: string): RankingClipProperties => {
      const existing = entries.get(clipId);
      if (existing && existing.rawJson === rawJson) {
        return existing.parsed;
      }
      const parsed = parseRankingClipProperties(rawJson);
      entries.set(clipId, { rawJson, parsed });
      return parsed;
    },
    invalidateClip: (clipId: string) => {
      entries.delete(clipId);
    },
    pruneToClipIds: (activeClipIds: ReadonlySet<string>) => {
      for (const cachedId of entries.keys()) {
        if (!activeClipIds.has(cachedId)) {
          entries.delete(cachedId);
        }
      }
    },
    clear: () => {
      entries.clear();
    },
  };
}

export interface BuildRankingPreviewSequenceInput {
  clips: readonly RankingClip[];
  assetsById: ReadonlyMap<string, MediaAsset>;
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  /** Caller-maintained deterministic shuffle order used when `customPlaybackOrder && playbackMode === "shuffle"`. */
  shuffledClipOrder?: readonly string[];
  /**
   * Optional scope-bound validated properties cache owned by the caller (e.g. per-project
   * player hook). Avoids re-running `JSON.parse` + Zod validation for unchanged clips across
   * sequence rebuilds while preserving full validation for any modified clip.
   */
  propertiesCache?: ValidatedClipPropertiesCache;
}

export interface LocatedSequencePosition {
  segmentIndex: number;
  segment: RankingPreviewSegment;
  globalTimeUs: number;
  localSourceUs: number;
  atSequenceEnd: boolean;
}

/**
 * Pure Mulberry32 PRNG for deterministic, render-stable Fisher-Yates shuffling.
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Produces a deterministic Fisher-Yates permutation of `clipIds` for a given integer `seed`.
 * When `previousOrder` is provided and `clipIds.length >= 2`, avoids returning the exact
 * identical order if the first permutation happens to match.
 */
export function createShuffledClipOrder(
  clipIds: readonly string[],
  seed: number,
  previousOrder?: readonly string[],
): string[] {
  const result = [...clipIds];
  if (result.length <= 1) {
    return result;
  }

  const rand = mulberry32(seed);
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }

  if (
    previousOrder &&
    previousOrder.length === result.length &&
    result.every((id, index) => id === previousOrder[index])
  ) {
    // Rotate by 1 so clicking Shuffle with >= 2 clips always produces a visibly distinct order.
    const first = result.shift()!;
    result.push(first);
  }

  return result;
}

/**
 * Preserves an existing shuffled clip order when the set of clip IDs is unchanged
 * (so editing volume, trims, or titles never re-shuffles playback), while cleanly
 * pruning deleted clip IDs and appending/shuffling newly added clip IDs.
 */
export function reconcileShuffledClipOrder(
  previousOrder: readonly string[],
  currentClipIds: readonly string[],
  seed: number,
): string[] {
  if (currentClipIds.length <= 1) {
    return [...currentClipIds];
  }

  const currentSet = new Set(currentClipIds);
  const retained = previousOrder.filter((id) => currentSet.has(id));
  const retainedSet = new Set(retained);
  const added = currentClipIds.filter((id) => !retainedSet.has(id));

  if (retained.length === 0) {
    return createShuffledClipOrder(currentClipIds, seed);
  }

  if (added.length === 0 && retained.length === currentClipIds.length) {
    return retained;
  }

  const shuffledAdditions = createShuffledClipOrder(added, seed);
  return [...retained, ...shuffledAdditions];
}

/**
 * Resolves the playback ordering of ranking clips according to global Playback Order settings:
 * - `customPlaybackOrder === false` -> canonical rank order (`rank_number ASC`)
 * - `customPlaybackOrder === true && playbackMode === "manual"` -> `playback_order ASC`
 * - `customPlaybackOrder === true && playbackMode === "shuffle"` -> `shuffledClipOrder` (falling back to `playback_order ASC`)
 */
export function orderRankingClipsForPlayback(
  clips: readonly RankingClip[],
  customPlaybackOrder: boolean,
  playbackMode: "manual" | "shuffle",
  shuffledClipOrder?: readonly string[],
): RankingClip[] {
  if (!customPlaybackOrder) {
    return [...clips].sort((a, b) => a.rank_number - b.rank_number || a.playback_order - b.playback_order);
  }

  if (playbackMode === "shuffle" && shuffledClipOrder && shuffledClipOrder.length > 0) {
    const orderIndex = new Map<string, number>();
    shuffledClipOrder.forEach((id, index) => {
      orderIndex.set(id, index);
    });
    return [...clips].sort((a, b) => {
      const idxA = orderIndex.get(a.id);
      const idxB = orderIndex.get(b.id);
      if (idxA !== undefined && idxB !== undefined && idxA !== idxB) {
        return idxA - idxB;
      }
      if (idxA !== undefined && idxB === undefined) {
        return -1;
      }
      if (idxA === undefined && idxB !== undefined) {
        return 1;
      }
      return a.playback_order - b.playback_order || a.rank_number - b.rank_number;
    });
  }

  return [...clips].sort((a, b) => a.playback_order - b.playback_order || a.rank_number - b.rank_number);
}

/**
 * Builds the canonical integer-microsecond assembled sequence for the Main Ranking Preview.
 *
 * Invariants:
 * - All durations and timeline offsets are exact non-negative integers in microseconds.
 * - Empty, missing, or zero-duration slots are excluded from playable segments and recorded in `skippedSlots`.
 * - Legacy invalid trim bounds (`end_us > sourceDurationUs`) are sanitized via `clampPersistedTrimToSourceUs`.
 * - Still images default to `DEFAULT_IMAGE_DURATION_US` (`3_000_000 µs`) when `start_us === 0 && end_us === 0`.
 * - `ladderItems` always reflects all slots in canonical rank order (`rank_number ASC`).
 */
export function buildRankingPreviewSequence({
  clips,
  assetsById,
  customPlaybackOrder,
  playbackMode,
  shuffledClipOrder,
  propertiesCache,
}: BuildRankingPreviewSequenceInput): RankingPreviewSequence {
  const orderedClips = orderRankingClipsForPlayback(
    clips,
    customPlaybackOrder,
    playbackMode,
    shuffledClipOrder,
  );

  // Resolve each clip's validated properties AT MOST ONCE per sequence build, reusing
  // caller-scoped cache hits when `properties_json` is unchanged and pruning deleted clips.
  const activeClipIds = new Set<string>();
  const validatedPropertiesByClipId = new Map<string, RankingClipProperties>();
  for (const clip of clips) {
    activeClipIds.add(clip.id);
    if (!validatedPropertiesByClipId.has(clip.id)) {
      const resolved = propertiesCache
        ? propertiesCache.getOrParse(clip.id, clip.properties_json)
        : parseRankingClipProperties(clip.properties_json);
      validatedPropertiesByClipId.set(clip.id, resolved);
    }
  }
  propertiesCache?.pruneToClipIds(activeClipIds);

  const segments: RankingPreviewSegment[] = [];
  const skippedSlots: SkippedRankingPreviewSlot[] = [];
  const playableClipIds = new Set<string>();
  let cursorUs = 0;
  let assignedSlotCount = 0;

  for (const clip of orderedClips) {
    if (!clip.media_asset_id) {
      skippedSlots.push({
        clipId: clip.id,
        rankNumber: clip.rank_number,
        reason: "empty",
        assetName: null,
      });
      continue;
    }

    assignedSlotCount += 1;
    const asset = assetsById.get(clip.media_asset_id) ?? null;
    if (!asset || asset.is_missing) {
      skippedSlots.push({
        clipId: clip.id,
        rankNumber: clip.rank_number,
        reason: "missing",
        assetName: asset?.display_name ?? null,
      });
      continue;
    }

    let sourceDurationUs: number;
    let trimStartUs: number;
    let trimEndUs: number;

    if (asset.kind === "image") {
      const safeStart = Math.max(0, Math.round(clip.start_us));
      const safeEnd = Math.max(0, Math.round(clip.end_us));
      sourceDurationUs = Math.max(safeEnd, DEFAULT_IMAGE_DURATION_US);
      const effective = computeEffectiveTrimRangeUs(safeStart, safeEnd, sourceDurationUs);
      trimStartUs = effective.trimStartUs;
      trimEndUs = effective.trimEndUs;
    } else {
      const authoritativeDurationUs =
        asset.duration_us !== null && asset.duration_us > 0
          ? Math.round(asset.duration_us)
          : null;
      const sanitized = clampPersistedTrimToSourceUs(
        clip.start_us,
        clip.end_us,
        authoritativeDurationUs,
      );
      sourceDurationUs = authoritativeDurationUs ?? sanitized.endUs;
      const effective = computeEffectiveTrimRangeUs(
        sanitized.startUs,
        sanitized.endUs,
        sourceDurationUs,
      );
      trimStartUs = effective.trimStartUs;
      trimEndUs = effective.trimEndUs;
    }

    const durationUs = trimEndUs - trimStartUs;
    if (durationUs <= 0) {
      skippedSlots.push({
        clipId: clip.id,
        rankNumber: clip.rank_number,
        reason: "zero_duration",
        assetName: asset.display_name,
      });
      continue;
    }

    const properties =
      validatedPropertiesByClipId.get(clip.id) ?? parseRankingClipProperties(clip.properties_json);
    const clampedVolume = Number.isFinite(clip.volume)
      ? Math.max(0, Math.min(1, clip.volume))
      : 1;
    const volumePercent = Math.round(clampedVolume * 100);
    const isMuted = properties.is_muted || volumePercent === 0;

    const timelineStartUs = cursorUs;
    const timelineEndUs = timelineStartUs + durationUs;
    cursorUs = timelineEndUs;

    playableClipIds.add(clip.id);
    segments.push({
      clipId: clip.id,
      rankNumber: clip.rank_number,
      playbackOrder: clip.playback_order,
      asset,
      sourceDurationUs,
      trimStartUs,
      trimEndUs,
      durationUs,
      timelineStartUs,
      timelineEndUs,
      volume: clampedVolume,
      volumePercent,
      isMuted,
      titleText: clip.title_text,
      properties,
    });
  }

  const compositionSlots: CompositionRankSlotInput[] = clips.map((clip) => ({
    clipId: clip.id,
    rankNumber: clip.rank_number,
    isAssigned: clip.media_asset_id !== null,
    properties:
      validatedPropertiesByClipId.get(clip.id) ?? parseRankingClipProperties(clip.properties_json),
  }));

  const ladderItems: RankingLadderItem[] = resolvePersistentRankNumbers(compositionSlots).map(
    (block) => ({
      ...block,
      hasPlayableMedia: playableClipIds.has(block.clipId),
    }),
  );

  return {
    segments,
    skippedSlots,
    ladderItems,
    compositionSlots,
    totalDurationUs: cursorUs,
    assignedSlotCount,
    totalSlotCount: clips.length,
  };
}

/**
 * Maps an assembled timeline coordinate (`globalTimeUs` in `[0, totalDurationUs]`)
 * to its owning segment index and exact integer-microsecond source offset.
 */
export function locateSequencePositionUs(
  sequence: RankingPreviewSequence,
  globalTimeUs: number,
): LocatedSequencePosition | null {
  if (sequence.segments.length === 0 || sequence.totalDurationUs <= 0) {
    return null;
  }

  const clampedGlobalUs = Math.max(
    0,
    Math.min(sequence.totalDurationUs, Math.round(globalTimeUs)),
  );

  if (clampedGlobalUs >= sequence.totalDurationUs) {
    const lastIndex = sequence.segments.length - 1;
    const lastSegment = sequence.segments[lastIndex]!;
    return {
      segmentIndex: lastIndex,
      segment: lastSegment,
      globalTimeUs: sequence.totalDurationUs,
      localSourceUs: lastSegment.trimEndUs,
      atSequenceEnd: true,
    };
  }

  for (let i = 0; i < sequence.segments.length; i += 1) {
    const segment = sequence.segments[i]!;
    if (clampedGlobalUs >= segment.timelineStartUs && clampedGlobalUs < segment.timelineEndUs) {
      const offsetWithinSegmentUs = clampedGlobalUs - segment.timelineStartUs;
      return {
        segmentIndex: i,
        segment,
        globalTimeUs: clampedGlobalUs,
        localSourceUs: segment.trimStartUs + offsetWithinSegmentUs,
        atSequenceEnd: false,
      };
    }
  }

  // Fallback defensive guard (unreachable for contiguous segments)
  const firstSegment = sequence.segments[0]!;
  return {
    segmentIndex: 0,
    segment: firstSegment,
    globalTimeUs: 0,
    localSourceUs: firstSegment.trimStartUs,
    atSequenceEnd: false,
  };
}

/**
 * Maps an active segment's local source time (`localSourceUs`) back to its exact
 * integer-microsecond position on the assembled preview timeline.
 */
export function localSourceToGlobalUs(
  segment: RankingPreviewSegment,
  localSourceUs: number,
): number {
  const roundedLocal = Math.round(localSourceUs);
  const clampedLocal = Math.max(segment.trimStartUs, Math.min(segment.trimEndUs, roundedLocal));
  return segment.timelineStartUs + (clampedLocal - segment.trimStartUs);
}
