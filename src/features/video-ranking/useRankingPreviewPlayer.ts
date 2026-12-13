import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type SyntheticEvent,
} from "react";
import {
  buildRankingPreviewSequence,
  createShuffledClipOrder,
  localSourceToGlobalUs,
  locateSequencePositionUs,
  reconcileShuffledClipOrder,
  type RankingPreviewSegment,
  type RankingPreviewSequence,
} from "../../lib/composition/rankingPreviewSequence";
import { isTauriRuntime, normalizeIpcError } from "../../lib/ipc/client";
import {
  resolveProjectMediaPlaybackSource,
  resolveTemporaryDraftPlaybackSource,
} from "../../lib/ipc/playback";
import type { MediaAsset } from "../../lib/schemas/media";
import type { MediaPlaybackSource } from "../../lib/schemas/playback";
import type { RankingClip } from "../../lib/schemas/ranking";
import { evaluatePlaybackTrimBoundsUs } from "../../lib/time/trimTime";
import { usePlaybackStore } from "../../stores/playbackStore";
import {
  clampPreviewVolume,
  classifyHtmlMediaError,
  cleanupHtmlMediaElement,
  hasFutureMediaData,
  isAbortError,
  type MediaRuntimeError,
} from "./mediaPlaybackHelpers";
import type { ResolvedPlaybackStateKind } from "./useMediaPlaybackSource";

export interface UseRankingPreviewPlayerOptions {
  clips: readonly RankingClip[];
  assetsById: ReadonlyMap<string, MediaAsset>;
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  /** Optional monotonic counter incremented whenever the user explicitly clicks Shuffle. */
  shuffleNonce?: number;
  projectId: string | null;
  isTemporarySession: boolean;
}

export interface RankingPreviewMediaHandlers {
  onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => void;
  onLoadedData: () => void;
  onCanPlay: () => void;
  onWaiting: () => void;
  onPlaying: () => void;
  onPause: () => void;
  onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) => void;
  onEnded: () => void;
  onError: (event: SyntheticEvent<HTMLMediaElement>) => void;
  onImageLoad: () => void;
  onImageError: () => void;
}

export interface RuntimeSkippedSegmentInfo {
  clipId: string;
  rankNumber: number;
  reason: "missing" | "replaced" | "unsupported_preview" | "error";
  message: string;
}

export interface UseRankingPreviewPlayerResult {
  sequence: RankingPreviewSequence;
  activeSegment: RankingPreviewSegment | null;
  activeSegmentIndex: number;
  globalTimeUs: number;
  totalDurationUs: number;
  isPlaying: boolean;
  isBuffering: boolean;
  isMasterMuted: boolean;
  isAudioEffectivelyMuted: boolean;
  resolutionStatus: ResolvedPlaybackStateKind;
  sourceUrl: string | null;
  resolvedFormat: string | undefined;
  runtimeError: MediaRuntimeError | null;
  resolutionErrorMessage: string | null;
  imageLoaded: boolean;
  skippedNotice: string | null;
  hasPlayableSegments: boolean;
  canPlay: boolean;
  canToggleMute: boolean;
  stageContainerRef: MutableRefObject<HTMLDivElement | null>;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  togglePlay: () => Promise<void>;
  pause: () => void;
  restart: () => Promise<void>;
  seekGlobalUs: (targetGlobalUs: number) => void;
  toggleMasterMute: () => void;
  toggleFullscreen: () => void;
  retryCurrentSegment: () => void;
  reshuffle: () => void;
  mediaHandlers: RankingPreviewMediaHandlers;
}

interface ActiveResolutionState {
  assetKey: string | null;
  status: ResolvedPlaybackStateKind;
  source: MediaPlaybackSource | null;
  errorCode: string | null;
  errorMessage: string | null;
}

const IDLE_RESOLUTION: ActiveResolutionState = {
  assetKey: null,
  status: "idle",
  source: null,
  errorCode: null,
  errorMessage: null,
};

function makeAssetCacheKey(
  projectId: string | null,
  isTemporarySession: boolean,
  asset: MediaAsset,
): string {
  return `${isTemporarySession ? "temp" : (projectId ?? "none")}::${asset.id}::${asset.file_path}`;
}

function formatSkipNotice(rankNumber: number, reason: RuntimeSkippedSegmentInfo["reason"]): string {
  if (reason === "unsupported_preview") {
    return `Skipped Video Rank ${rankNumber} (Preview Unsupported)`;
  }
  if (reason === "missing") {
    return `Skipped Video Rank ${rankNumber} (Missing File)`;
  }
  if (reason === "replaced") {
    return `Skipped Video Rank ${rankNumber} (File Changed)`;
  }
  return `Skipped Video Rank ${rankNumber} (Playback Error)`;
}

/**
 * Orchestrates sequential assembled playback for the Main Ranking Preview using a single
 * active media decoder (`<video>` / `<img>` / `<audio>`), strict integer-microsecond trim
 * boundaries, metadata-only next-clip descriptor pre-resolution, and single-owner mutual
 * exclusion with Clip Monitor via `usePlaybackStore.activePlaybackSurface`.
 */
export function useRankingPreviewPlayer({
  clips,
  assetsById,
  customPlaybackOrder,
  playbackMode,
  shuffleNonce = 0,
  projectId,
  isTemporarySession,
}: UseRankingPreviewPlayerOptions): UseRankingPreviewPlayerResult {
  const activePlaybackSurface = usePlaybackStore((s) => s.activePlaybackSurface);
  const startMainPreviewPlayback = usePlaybackStore((s) => s.startMainPreviewPlayback);
  const stopMainPreviewPlayback = usePlaybackStore((s) => s.stopMainPreviewPlayback);

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isMountedRef = useRef(true);
  const playAttemptSeqRef = useRef(0);
  const resolveSeqRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const lastImageFrameTimeRef = useRef<number | null>(null);
  const descriptorCacheRef = useRef<Map<string, MediaPlaybackSource>>(new Map());
  const inFlightPreResolvesRef = useRef<Set<string>>(new Set());

  // Target local source time in integer microseconds to apply once media is ready
  const pendingSeekLocalUsRef = useRef<number | null>(null);
  // Tracks whether initial seek for the current playback run has been applied to the element
  const playbackSeekSettledRef = useRef(true);
  // Authoritative local image virtual clock in integer microseconds
  const imageLocalTimeUsRef = useRef(0);
  const globalTimeUsRef = useRef(0);

  // Deterministic, render-stable shuffle state
  const shuffleSeedRef = useRef(1);
  const prevPlaybackModeRef = useRef(playbackMode);
  const prevShuffleNonceRef = useRef(shuffleNonce);
  const clipIds = useMemo(() => clips.map((clip) => clip.id), [clips]);
  const clipIdsKey = clipIds.join("|");

  const [shuffledClipOrder, setShuffledClipOrder] = useState<string[]>(() =>
    createShuffledClipOrder(clipIds, shuffleSeedRef.current),
  );

  // Reconcile shuffle order when clip membership changes (without re-shuffling on edits)
  useEffect(() => {
    setShuffledClipOrder((prev) =>
      reconcileShuffledClipOrder(prev, clipIds, shuffleSeedRef.current),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipIdsKey]);

  // Generate a fresh permutation when explicitly switching to Shuffle or clicking Shuffle again
  useEffect(() => {
    const prevMode = prevPlaybackModeRef.current;
    const prevNonce = prevShuffleNonceRef.current;
    prevPlaybackModeRef.current = playbackMode;
    prevShuffleNonceRef.current = shuffleNonce;
    const switchedToShuffle = prevMode !== "shuffle" && playbackMode === "shuffle";
    const clickedShuffleAgain = playbackMode === "shuffle" && prevNonce !== shuffleNonce;
    if (switchedToShuffle || clickedShuffleAgain) {
      shuffleSeedRef.current += 1;
      setShuffledClipOrder((prev) =>
        createShuffledClipOrder(clipIds, shuffleSeedRef.current, prev),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackMode, shuffleNonce]);

  const reshuffle = useCallback(() => {
    shuffleSeedRef.current += 1;
    setShuffledClipOrder((prev) =>
      createShuffledClipOrder(clipIds, shuffleSeedRef.current, prev),
    );
  }, [clipIds]);

  const sequence = useMemo(
    () =>
      buildRankingPreviewSequence({
        clips,
        assetsById,
        customPlaybackOrder,
        playbackMode,
        shuffledClipOrder,
      }),
    [assetsById, clips, customPlaybackOrder, playbackMode, shuffledClipOrder],
  );

  const [activeSegmentIndex, setActiveSegmentIndex] = useState(0);
  const [segmentTransitionNonce, setSegmentTransitionNonce] = useState(0);
  const [globalTimeUs, setGlobalTimeUs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMasterMuted, setIsMasterMuted] = useState(false);
  const [resolution, setResolution] = useState<ActiveResolutionState>(IDLE_RESOLUTION);
  const [retryNonce, setRetryNonce] = useState(0);
  const [isPlayableMediaReady, setIsPlayableMediaReady] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [runtimeError, setRuntimeError] = useState<MediaRuntimeError | null>(null);
  const [runtimeSkippedMap, setRuntimeSkippedMap] = useState<
    Record<string, RuntimeSkippedSegmentInfo>
  >({});
  const [skippedNotice, setSkippedNotice] = useState<string | null>(null);

  const safeSegmentIndex =
    sequence.segments.length === 0
      ? 0
      : Math.max(0, Math.min(activeSegmentIndex, sequence.segments.length - 1));
  const activeSegment = sequence.segments[safeSegmentIndex] ?? null;
  const activeAssetKey = activeSegment
    ? makeAssetCacheKey(projectId, isTemporarySession, activeSegment.asset)
    : null;
  const resolutionMatchesActive = activeAssetKey !== null && resolution.assetKey === activeAssetKey;
  const effectiveResolutionStatus: ResolvedPlaybackStateKind = !activeAssetKey
    ? "idle"
    : resolutionMatchesActive
      ? resolution.status
      : "loading";
  const effectiveResolutionSource = resolutionMatchesActive ? resolution.source : null;
  const effectiveResolutionErrorMessage = resolutionMatchesActive ? resolution.errorMessage : null;
  const sourceUrl =
    effectiveResolutionStatus === "ready" ? (effectiveResolutionSource?.url ?? null) : null;
  const mediaKind = activeSegment?.asset.kind ?? null;

  const prevMediaIdentityRef = useRef<{ url: string | null; kind: MediaAsset["kind"] | null }>({
    url: null,
    kind: null,
  });
  const prevScopeKeyRef = useRef(`${isTemporarySession ? "temp" : (projectId ?? "none")}`);
  const sequenceStructureKey = sequence.segments
    .map((seg) => `${seg.clipId}:${seg.asset.id}`)
    .join("|");
  const prevSequenceStructureKeyRef = useRef(sequenceStructureKey);

  const latestRef = useRef({
    sequence,
    safeSegmentIndex,
    activeSegment,
    sourceUrl,
    mediaKind,
    isPlaying,
    isMasterMuted,
    isPlayableMediaReady,
    imageLoaded,
    runtimeSkippedMap,
    projectId,
    isTemporarySession,
  });
  latestRef.current = {
    sequence,
    safeSegmentIndex,
    activeSegment,
    sourceUrl,
    mediaKind,
    isPlaying,
    isMasterMuted,
    isPlayableMediaReady,
    imageLoaded,
    runtimeSkippedMap,
    projectId,
    isTemporarySession,
  };

  const getActiveMediaElement = useCallback((): HTMLMediaElement | null => {
    const kind = latestRef.current.mediaKind;
    if (kind === "video") {
      return videoRef.current;
    }
    if (kind === "audio") {
      return audioRef.current;
    }
    return null;
  }, []);

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastImageFrameTimeRef.current = null;
  }, []);

  const updateGlobalTimeUs = useCallback((nextUs: number) => {
    const clamped = Math.max(0, Math.round(nextUs));
    globalTimeUsRef.current = clamped;
    setGlobalTimeUs(clamped);
  }, []);

  const pauseInternal = useCallback(
    (releaseSurface: boolean) => {
      playAttemptSeqRef.current += 1;
      stopRaf();
      const el = getActiveMediaElement();
      if (el) {
        try {
          if (typeof el.pause === "function") {
            el.pause();
          }
        } catch {
          // Ignore teardown pause errors.
        }
      }
      setIsPlaying(false);
      setIsBuffering(false);
      if (releaseSurface) {
        stopMainPreviewPlayback();
      }
    },
    [getActiveMediaElement, stopMainPreviewPlayback, stopRaf],
  );

  // Track mount/unmount lifecycle and deterministically release decoders on unmount.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      playAttemptSeqRef.current += 1;
      resolveSeqRef.current += 1;
      stopRaf();
      cleanupHtmlMediaElement(videoRef.current);
      cleanupHtmlMediaElement(audioRef.current);
      if (usePlaybackStore.getState().activePlaybackSurface === "main-preview") {
        usePlaybackStore.getState().stopMainPreviewPlayback();
      }
    };
  }, [stopRaf]);

  // Enforce strict single-owner mutual exclusion: if Clip Monitor takes ownership or playback resets,
  // immediately pause Main Ranking Preview while preserving its playhead position.
  useEffect(() => {
    if (isPlaying && activePlaybackSurface !== "main-preview") {
      pauseInternal(false);
    }
  }, [activePlaybackSurface, isPlaying, pauseInternal]);

  // Full reset on project switch / close / draft promotion (invalidates grants & cache).
  const scopeKey = `${isTemporarySession ? "temp" : (projectId ?? "none")}`;
  useEffect(() => {
    if (prevScopeKeyRef.current === scopeKey) {
      return;
    }
    prevScopeKeyRef.current = scopeKey;
    playAttemptSeqRef.current += 1;
    resolveSeqRef.current += 1;
    stopRaf();
    cleanupHtmlMediaElement(videoRef.current);
    cleanupHtmlMediaElement(audioRef.current);
    descriptorCacheRef.current.clear();
    inFlightPreResolvesRef.current.clear();
    pendingSeekLocalUsRef.current = null;
    playbackSeekSettledRef.current = true;
    prevMediaIdentityRef.current = { url: null, kind: null };

    setIsPlaying(false);
    setIsBuffering(false);
    setActiveSegmentIndex(0);
    updateGlobalTimeUs(0);
    setResolution(IDLE_RESOLUTION);
    setIsPlayableMediaReady(false);
    setImageLoaded(false);
    setRuntimeError(null);
    setRuntimeSkippedMap({});
    setSkippedNotice(null);
    stopMainPreviewPlayback();
  }, [scopeKey, stopMainPreviewPlayback, stopRaf, updateGlobalTimeUs]);

  // Structural sequence changes (slot reorder, deletion, asset replacement, missing media):
  // invalidate stale playback safely, prune stale cache entries, and re-clamp playhead.
  useEffect(() => {
    // Prune descriptor cache entries whose asset was deleted, relinked to a different path, or marked missing
    for (const [key] of descriptorCacheRef.current) {
      const assetId = key.split("::")[1];
      if (!assetId) {
        continue;
      }
      const currentAsset = assetsById.get(assetId);
      if (
        !currentAsset ||
        currentAsset.is_missing ||
        makeAssetCacheKey(projectId, isTemporarySession, currentAsset) !== key
      ) {
        descriptorCacheRef.current.delete(key);
      }
    }

    if (prevSequenceStructureKeyRef.current === sequenceStructureKey) {
      return;
    }
    prevSequenceStructureKeyRef.current = sequenceStructureKey;

    // Synchronously pause any active HTML media element & release playback surface ownership
    pauseInternal(true);
    setRuntimeError(null);
    setRuntimeSkippedMap({});
    setSkippedNotice(null);
    pendingSeekLocalUsRef.current = null;
    playbackSeekSettledRef.current = true;

    if (sequence.segments.length === 0) {
      cleanupHtmlMediaElement(videoRef.current);
      cleanupHtmlMediaElement(audioRef.current);
      prevMediaIdentityRef.current = { url: null, kind: null };
      setActiveSegmentIndex(0);
      updateGlobalTimeUs(0);
      setResolution(IDLE_RESOLUTION);
      setIsPlayableMediaReady(false);
      setImageLoaded(false);
      return;
    }

    const nextIndex = Math.min(safeSegmentIndex, sequence.segments.length - 1);
    const nextSeg = sequence.segments[nextIndex]!;
    setActiveSegmentIndex(nextIndex);
    imageLocalTimeUsRef.current = nextSeg.trimStartUs;
    updateGlobalTimeUs(nextSeg.timelineStartUs);
    setSegmentTransitionNonce((n) => n + 1);
  }, [
    assetsById,
    isTemporarySession,
    pauseInternal,
    projectId,
    safeSegmentIndex,
    sequence.segments,
    sequenceStructureKey,
    updateGlobalTimeUs,
  ]);

  // Resolve the active segment's opaque `senzmedia://` descriptor via existing Rust IPC.
  const activeAssetId = activeSegment?.asset.id ?? null;
  const activeAssetPath = activeSegment?.asset.file_path ?? null;
  const activeAssetName = activeSegment?.asset.display_name ?? null;
  const activeAssetMissing = activeSegment?.asset.is_missing ?? false;

  useEffect(() => {
    const seq = ++resolveSeqRef.current;

    if (!activeSegment || !activeAssetId || !activeAssetPath || !activeAssetKey) {
      setResolution(IDLE_RESOLUTION);
      return;
    }

    if (activeAssetMissing) {
      setResolution({
        assetKey: activeAssetKey,
        status: "missing",
        source: null,
        errorCode: "FILE_NOT_FOUND",
        errorMessage: `'${activeAssetName ?? "Media file"}' is missing from disk. Relink the file to restore playback.`,
      });
      return;
    }

    if (!isTauriRuntime()) {
      setResolution({
        assetKey: activeAssetKey,
        status: "unavailable",
        source: null,
        errorCode: "DESKTOP_RUNTIME_UNAVAILABLE",
        errorMessage: "Local media playback requires the SenZ Studio macOS desktop runtime.",
      });
      return;
    }

    const cacheKey = activeAssetKey;
    const cached = descriptorCacheRef.current.get(cacheKey);
    if (cached && cached.status === "ready") {
      setResolution({
        assetKey: cacheKey,
        status: cached.status,
        source: cached,
        errorCode: cached.error_code,
        errorMessage: cached.error_message ?? cached.unsupported_reason,
      });
      return;
    }

    let cancelled = false;
    setResolution({
      assetKey: cacheKey,
      status: "loading",
      source: null,
      errorCode: null,
      errorMessage: null,
    });

    const resolvePromise = isTemporarySession
      ? resolveTemporaryDraftPlaybackSource(activeAssetPath)
      : resolveProjectMediaPlaybackSource(activeAssetId);

    void resolvePromise
      .then((resolved) => {
        if (cancelled || !isMountedRef.current || resolveSeqRef.current !== seq) {
          return;
        }
        if (resolved.status === "ready") {
          descriptorCacheRef.current.set(cacheKey, resolved);
        } else {
          descriptorCacheRef.current.delete(cacheKey);
        }
        setResolution({
          assetKey: cacheKey,
          status: resolved.status,
          source: resolved,
          errorCode: resolved.error_code,
          errorMessage: resolved.error_message ?? resolved.unsupported_reason,
        });
      })
      .catch((err: unknown) => {
        if (cancelled || !isMountedRef.current || resolveSeqRef.current !== seq) {
          return;
        }
        descriptorCacheRef.current.delete(cacheKey);
        const normalized = normalizeIpcError(err);
        if (normalized.code === "FILE_NOT_FOUND") {
          setResolution({
            assetKey: cacheKey,
            status: "missing",
            source: null,
            errorCode: normalized.code,
            errorMessage: normalized.message,
          });
          return;
        }
        setResolution({
          assetKey: cacheKey,
          status: "error",
          source: null,
          errorCode: normalized.code,
          errorMessage: normalized.message,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    activeAssetId,
    activeAssetKey,
    activeAssetMissing,
    activeAssetName,
    activeAssetPath,
    activeSegment,
    isTemporarySession,
    projectId,
    retryNonce,
  ]);

  // Metadata-only pre-resolution of the NEXT segment's opaque descriptor while actively playing.
  // Never mounts a second <video> decoder or buffers video bytes—eliminates only the IPC hop.
  useEffect(() => {
    if (!isPlaying || !isTauriRuntime()) {
      return;
    }
    const nextSeg = sequence.segments[safeSegmentIndex + 1];
    if (!nextSeg || nextSeg.asset.is_missing) {
      return;
    }
    const cacheKey = makeAssetCacheKey(projectId, isTemporarySession, nextSeg.asset);
    if (
      descriptorCacheRef.current.has(cacheKey) ||
      inFlightPreResolvesRef.current.has(cacheKey)
    ) {
      return;
    }

    inFlightPreResolvesRef.current.add(cacheKey);
    const capturedScope = scopeKey;
    const promise = isTemporarySession
      ? resolveTemporaryDraftPlaybackSource(nextSeg.asset.file_path)
      : resolveProjectMediaPlaybackSource(nextSeg.asset.id);

    void promise
      .then((resolved) => {
        if (isMountedRef.current && prevScopeKeyRef.current === capturedScope && resolved.status === "ready") {
          descriptorCacheRef.current.set(cacheKey, resolved);
        }
      })
      .catch(() => {
        // Best-effort pre-resolution; active segment resolver handles authoritative errors.
      })
      .finally(() => {
        inFlightPreResolvesRef.current.delete(cacheKey);
      });
  }, [isPlaying, isTemporarySession, projectId, safeSegmentIndex, scopeKey, sequence.segments]);

  // Clean up old decoder ONLY when underlying `(sourceUrl, mediaKind)` genuinely changes
  // or when the preview component unmounts. Capturing the DOM node inside the effect ensures
  // unmount cleanup still detaches the real HTMLMediaElement after React 19 nulls `ref.current`,
  // while consecutive clips sharing the exact same `(sourceUrl, mediaKind)` keep the decoder warm!
  useEffect(() => {
    const prev = prevMediaIdentityRef.current;
    const identityChanged = prev.url !== sourceUrl || prev.kind !== mediaKind;
    prevMediaIdentityRef.current = { url: sourceUrl, kind: mediaKind };

    if (identityChanged) {
      playAttemptSeqRef.current += 1;
      stopRaf();
      setRuntimeError(null);
      setIsPlayableMediaReady(false);
      setImageLoaded(false);
    }

    const capturedVideoEl = videoRef.current;
    const capturedAudioEl = audioRef.current;

    return () => {
      cleanupHtmlMediaElement(capturedVideoEl);
      cleanupHtmlMediaElement(capturedAudioEl);
    };
  }, [mediaKind, sourceUrl, stopRaf]);

  // Detect synchronously ready media elements when reusing or mounting a fast source.
  useEffect(() => {
    if (!sourceUrl || mediaKind === "image") {
      return;
    }
    const el = getActiveMediaElement();
    if (hasFutureMediaData(el)) {
      setIsPlayableMediaReady(true);
    }
  }, [getActiveMediaElement, mediaKind, segmentTransitionNonce, sourceUrl]);

  // Synchronize per-clip volume (0–100%), per-clip mute, and master preview mute instantaneously.
  useEffect(() => {
    const el = getActiveMediaElement();
    if (!el || !activeSegment) {
      return;
    }
    const clampedVol = clampPreviewVolume(activeSegment.volumePercent);
    el.volume = clampedVol;
    el.muted = isMasterMuted || activeSegment.isMuted || clampedVol === 0;
  }, [
    activeSegment,
    getActiveMediaElement,
    isMasterMuted,
    segmentTransitionNonce,
    sourceUrl,
  ]);

  const advanceOrFinishFromSegment = useCallback(
    (
      fromIndex: number,
      skipInfo?: RuntimeSkippedSegmentInfo,
    ) => {
      const { sequence: curSeq, runtimeSkippedMap: curSkipped } = latestRef.current;
      const nextSkipped = skipInfo
        ? { ...curSkipped, [skipInfo.clipId]: skipInfo }
        : curSkipped;

      if (skipInfo) {
        setRuntimeSkippedMap(nextSkipped);
        setSkippedNotice(formatSkipNotice(skipInfo.rankNumber, skipInfo.reason));
      }

      // Find the next segment after `fromIndex` that has not already failed/skipped this run
      let nextIndex = -1;
      for (let i = fromIndex + 1; i < curSeq.segments.length; i += 1) {
        const candidate = curSeq.segments[i]!;
        if (!nextSkipped[candidate.clipId]) {
          nextIndex = i;
          break;
        }
      }

      if (nextIndex !== -1) {
        const nextSeg = curSeq.segments[nextIndex]!;
        playAttemptSeqRef.current += 1;
        stopRaf();
        const prevSeg = curSeq.segments[fromIndex];
        const sameUnderlyingAsset =
          prevSeg !== undefined &&
          prevSeg.asset.id === nextSeg.asset.id &&
          prevSeg.asset.kind === nextSeg.asset.kind;

        // Pause current element immediately to prevent audio bleed past End at
        const el = getActiveMediaElement();
        if (el && !sameUnderlyingAsset) {
          try {
            if (typeof el.pause === "function") {
              el.pause();
            }
          } catch {
            // Safe guard.
          }
        }

        pendingSeekLocalUsRef.current = nextSeg.trimStartUs;
        playbackSeekSettledRef.current = false;
        imageLocalTimeUsRef.current = nextSeg.trimStartUs;
        updateGlobalTimeUs(nextSeg.timelineStartUs);
        setRuntimeError(null);
        setIsBuffering(nextSeg.asset.kind !== "image" && !sameUnderlyingAsset);
        setActiveSegmentIndex(nextIndex);
        setSegmentTransitionNonce((n) => n + 1);
        return;
      }

      // Reached end of the assembled ranking sequence
      pauseInternal(true);
      updateGlobalTimeUs(curSeq.totalDurationUs);
    },
    [getActiveMediaElement, pauseInternal, stopRaf, updateGlobalTimeUs],
  );

  // If resolution enters a non-playable state while actively playing a multi-clip sequence,
  // record the skip and advance cleanly instead of hanging playback.
  useEffect(() => {
    if (!isPlaying || !activeSegment || !resolutionMatchesActive) {
      return;
    }
    const isFailed =
      effectiveResolutionStatus === "missing" ||
      effectiveResolutionStatus === "replaced" ||
      effectiveResolutionStatus === "unsupported_preview" ||
      effectiveResolutionStatus === "error" ||
      effectiveResolutionStatus === "unavailable";

    if (!isFailed) {
      return;
    }

    // If this is the only segment (or no remaining playable segments exist), stop and show the error card.
    const hasRemainingCandidate = sequence.segments.some(
      (seg, idx) => idx > safeSegmentIndex && !runtimeSkippedMap[seg.clipId],
    );
    if (!hasRemainingCandidate) {
      pauseInternal(true);
      return;
    }

    const reason: RuntimeSkippedSegmentInfo["reason"] =
      effectiveResolutionStatus === "missing" ||
      effectiveResolutionStatus === "replaced" ||
      effectiveResolutionStatus === "unsupported_preview"
        ? effectiveResolutionStatus
        : "error";

    advanceOrFinishFromSegment(safeSegmentIndex, {
      clipId: activeSegment.clipId,
      rankNumber: activeSegment.rankNumber,
      reason,
      message: effectiveResolutionErrorMessage ?? "Clip cannot be previewed natively.",
    });
  }, [
    activeSegment,
    advanceOrFinishFromSegment,
    effectiveResolutionErrorMessage,
    effectiveResolutionStatus,
    isPlaying,
    pauseInternal,
    resolutionMatchesActive,
    runtimeSkippedMap,
    safeSegmentIndex,
    sequence.segments,
  ]);

  const startActiveSegmentPlayback = useCallback(
    async (
      expectedClipId: string,
      expectedAssetId: string,
      expectedSourceUrl: string,
      segment: RankingPreviewSegment,
    ) => {
      const attemptSeq = ++playAttemptSeqRef.current;

      const isAttemptStillValid = (): boolean => {
        if (!isMountedRef.current || playAttemptSeqRef.current !== attemptSeq) {
          return false;
        }
        const cur = latestRef.current;
        if (
          !cur.isPlaying ||
          usePlaybackStore.getState().activePlaybackSurface !== "main-preview" ||
          cur.activeSegment?.clipId !== expectedClipId ||
          cur.activeSegment?.asset.id !== expectedAssetId ||
          cur.sourceUrl !== expectedSourceUrl
        ) {
          return false;
        }
        return true;
      };

      if (!isAttemptStillValid()) {
        return;
      }

      const targetLocalUs =
        pendingSeekLocalUsRef.current !== null
          ? Math.max(segment.trimStartUs, Math.min(segment.trimEndUs, pendingSeekLocalUsRef.current))
          : Math.max(
              segment.trimStartUs,
              Math.min(
                segment.trimEndUs,
                segment.trimStartUs + Math.max(0, globalTimeUsRef.current - segment.timelineStartUs),
              ),
            );
      pendingSeekLocalUsRef.current = null;

      if (segment.asset.kind === "image") {
        const clampedStart =
          targetLocalUs >= segment.trimEndUs ? segment.trimStartUs : targetLocalUs;
        imageLocalTimeUsRef.current = clampedStart;
        playbackSeekSettledRef.current = true;
        updateGlobalTimeUs(localSourceToGlobalUs(segment, clampedStart));
        setIsBuffering(false);
        setRuntimeError(null);
        return;
      }

      const el = getActiveMediaElement();
      if (!el) {
        return;
      }

      const safeLocalUs =
        targetLocalUs >= segment.trimEndUs ? segment.trimStartUs : targetLocalUs;
      const clampedVol = clampPreviewVolume(segment.volumePercent);
      el.volume = clampedVol;
      el.muted = latestRef.current.isMasterMuted || segment.isMuted || clampedVol === 0;

      const currentElUs = Number.isFinite(el.currentTime)
        ? Math.round(el.currentTime * 1_000_000)
        : -1;
      if (Math.abs(currentElUs - safeLocalUs) > 10_000) {
        try {
          el.currentTime = safeLocalUs / 1_000_000;
        } catch {
          // Safe fallback if browser defers seek.
        }
      }
      playbackSeekSettledRef.current = true;
      updateGlobalTimeUs(localSourceToGlobalUs(segment, safeLocalUs));

      try {
        const playPromise = el.play();
        if (playPromise && typeof playPromise.then === "function") {
          await playPromise;
        }
        if (!isAttemptStillValid()) {
          try {
            if (typeof el.pause === "function") {
              el.pause();
            }
          } catch {
            // Ignore pause error on stale/unmounted element.
          }
          return;
        }
        setIsBuffering(false);
        setRuntimeError(null);
      } catch (err: unknown) {
        if (!isAttemptStillValid() || isAbortError(err)) {
          return;
        }
        const hasRemaining = latestRef.current.sequence.segments.some(
          (seg, idx) =>
            idx > latestRef.current.safeSegmentIndex &&
            !latestRef.current.runtimeSkippedMap[seg.clipId],
        );
        if (hasRemaining) {
          advanceOrFinishFromSegment(latestRef.current.safeSegmentIndex, {
            clipId: segment.clipId,
            rankNumber: segment.rankNumber,
            reason: "error",
            message: "Unable to start playback for this clip.",
          });
          return;
        }
        pauseInternal(true);
        setRuntimeError({
          kind: "error",
          title: "Playback Blocked",
          message: "Unable to start preview playback for this clip. Click Retry to reload.",
        });
      }
    },
    [advanceOrFinishFromSegment, getActiveMediaElement, pauseInternal, updateGlobalTimeUs],
  );

  // Trigger segment playback once the active segment is resolved AND playable data is ready
  // (`canplay` / `HAVE_FUTURE_DATA` for video/audio, `onLoad` for images).
  const isActiveSegmentReadyForPlay =
    mediaKind === "image" ? imageLoaded : isPlayableMediaReady;

  useEffect(() => {
    if (
      !isPlaying ||
      activePlaybackSurface !== "main-preview" ||
      !activeSegment ||
      !sourceUrl ||
      runtimeError !== null ||
      !isActiveSegmentReadyForPlay
    ) {
      return;
    }

    void startActiveSegmentPlayback(
      activeSegment.clipId,
      activeSegment.asset.id,
      sourceUrl,
      activeSegment,
    );
  }, [
    activePlaybackSurface,
    activeSegment,
    isActiveSegmentReadyForPlay,
    isPlaying,
    runtimeError,
    segmentTransitionNonce,
    sourceUrl,
    startActiveSegmentPlayback,
  ]);

  // High-precision RAF boundary watcher for active playback (tight End-at accuracy for video/audio
  // beyond coarse ~250ms HTML `timeupdate`, plus virtual clock for still images).
  useEffect(() => {
    if (
      !isPlaying ||
      activePlaybackSurface !== "main-preview" ||
      !activeSegment ||
      !sourceUrl ||
      !isActiveSegmentReadyForPlay
    ) {
      stopRaf();
      return;
    }

    if (activeSegment.asset.kind === "image") {
      const tickImage = (nowMs: number) => {
        const cur = latestRef.current;
        if (!cur.isPlaying || cur.activeSegment?.clipId !== activeSegment.clipId) {
          stopRaf();
          return;
        }
        const prevMs = lastImageFrameTimeRef.current ?? nowMs;
        lastImageFrameTimeRef.current = nowMs;
        const deltaUs = Math.max(0, Math.round((nowMs - prevMs) * 1000));
        const nextLocalUs = imageLocalTimeUsRef.current + deltaUs;

        if (nextLocalUs >= activeSegment.trimEndUs) {
          imageLocalTimeUsRef.current = activeSegment.trimEndUs;
          updateGlobalTimeUs(activeSegment.timelineEndUs);
          stopRaf();
          advanceOrFinishFromSegment(cur.safeSegmentIndex);
          return;
        }

        imageLocalTimeUsRef.current = nextLocalUs;
        updateGlobalTimeUs(localSourceToGlobalUs(activeSegment, nextLocalUs));
        rafIdRef.current = requestAnimationFrame(tickImage);
      };

      lastImageFrameTimeRef.current = performance.now();
      rafIdRef.current = requestAnimationFrame(tickImage);
      return () => stopRaf();
    }

    const tickMedia = () => {
      const cur = latestRef.current;
      const el = getActiveMediaElement();
      if (!cur.isPlaying || !el || cur.activeSegment?.clipId !== activeSegment.clipId) {
        stopRaf();
        return;
      }

      if (playbackSeekSettledRef.current && !el.paused && Number.isFinite(el.currentTime)) {
        const localUs = Math.round(el.currentTime * 1_000_000);
        const decision = evaluatePlaybackTrimBoundsUs(
          localUs,
          activeSegment.trimStartUs,
          activeSegment.trimEndUs,
        );
        if (decision.action === "pause_at_end") {
          stopRaf();
          updateGlobalTimeUs(activeSegment.timelineEndUs);
          advanceOrFinishFromSegment(cur.safeSegmentIndex);
          return;
        }
        updateGlobalTimeUs(localSourceToGlobalUs(activeSegment, decision.targetUs));
      }

      rafIdRef.current = requestAnimationFrame(tickMedia);
    };

    rafIdRef.current = requestAnimationFrame(tickMedia);
    return () => stopRaf();
  }, [
    activePlaybackSurface,
    activeSegment,
    advanceOrFinishFromSegment,
    getActiveMediaElement,
    isActiveSegmentReadyForPlay,
    isPlaying,
    segmentTransitionNonce,
    sourceUrl,
    stopRaf,
    updateGlobalTimeUs,
  ]);

  // Live trim boundary enforcement when active segment's trim bounds change while preview is open.
  const activeTrimStartUs = activeSegment?.trimStartUs ?? 0;
  const activeTrimEndUs = activeSegment?.trimEndUs ?? 0;
  const activeTimelineStartUs = activeSegment?.timelineStartUs ?? 0;

  useEffect(() => {
    if (!activeSegment || !sourceUrl) {
      return;
    }
    const el = getActiveMediaElement();
    const currentLocalUs =
      activeSegment.asset.kind === "image"
        ? imageLocalTimeUsRef.current
        : el && Number.isFinite(el.currentTime) && el.currentTime > 0
          ? Math.round(el.currentTime * 1_000_000)
          : activeSegment.trimStartUs +
            Math.max(0, globalTimeUsRef.current - activeSegment.timelineStartUs);

    const decision = evaluatePlaybackTrimBoundsUs(
      currentLocalUs,
      activeTrimStartUs,
      activeTrimEndUs,
    );
    if (decision.action === "keep") {
      updateGlobalTimeUs(localSourceToGlobalUs(activeSegment, decision.targetUs));
      return;
    }
    if (decision.action === "seek_to_start") {
      imageLocalTimeUsRef.current = decision.targetUs;
      updateGlobalTimeUs(activeTimelineStartUs);
      if (el) {
        try {
          el.currentTime = decision.targetUs / 1_000_000;
        } catch {
          // Ignore unready seek.
        }
      }
      return;
    }
    // Past updated trimEndUs
    if (isPlaying) {
      advanceOrFinishFromSegment(safeSegmentIndex);
    } else {
      imageLocalTimeUsRef.current = decision.targetUs;
      updateGlobalTimeUs(localSourceToGlobalUs(activeSegment, decision.targetUs));
      if (el) {
        try {
          el.currentTime = decision.targetUs / 1_000_000;
        } catch {
          // Ignore unready seek.
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrimStartUs, activeTrimEndUs]);

  // --- Public Controls ---

  const pause = useCallback(() => {
    pauseInternal(true);
  }, [pauseInternal]);

  const restart = useCallback(async () => {
    const curSeq = latestRef.current.sequence;
    if (curSeq.segments.length === 0) {
      return;
    }
    const first = curSeq.segments[0]!;
    setRuntimeSkippedMap({});
    setSkippedNotice(null);
    setRuntimeError(null);
    pendingSeekLocalUsRef.current = first.trimStartUs;
    playbackSeekSettledRef.current = false;
    imageLocalTimeUsRef.current = first.trimStartUs;
    updateGlobalTimeUs(0);
    setActiveSegmentIndex(0);
    setSegmentTransitionNonce((n) => n + 1);
    setIsBuffering(first.asset.kind !== "image");
    startMainPreviewPlayback();
    setIsPlaying(true);
  }, [startMainPreviewPlayback, updateGlobalTimeUs]);

  const togglePlay = useCallback(async () => {
    const cur = latestRef.current;
    if (cur.sequence.segments.length === 0) {
      return;
    }

    if (cur.isPlaying) {
      pauseInternal(true);
      return;
    }

    // Restart cleanly from 0 if currently parked at the end of the assembled sequence
    if (globalTimeUsRef.current >= cur.sequence.totalDurationUs) {
      await restart();
      return;
    }

    setRuntimeSkippedMap({});
    setSkippedNotice(null);
    setRuntimeError(null);

    const located = locateSequencePositionUs(cur.sequence, globalTimeUsRef.current);
    if (!located) {
      return;
    }

    pendingSeekLocalUsRef.current = located.localSourceUs;
    playbackSeekSettledRef.current = false;
    imageLocalTimeUsRef.current = located.localSourceUs;
    if (located.segmentIndex !== cur.safeSegmentIndex) {
      setActiveSegmentIndex(located.segmentIndex);
    }
    setSegmentTransitionNonce((n) => n + 1);
    setIsBuffering(
      located.segment.asset.kind !== "image" &&
        !(located.segmentIndex === cur.safeSegmentIndex && cur.isPlayableMediaReady),
    );
    startMainPreviewPlayback();
    setIsPlaying(true);
  }, [pauseInternal, restart, startMainPreviewPlayback]);

  const seekGlobalUs = useCallback(
    (targetGlobalUs: number) => {
      const cur = latestRef.current;
      const located = locateSequencePositionUs(cur.sequence, targetGlobalUs);
      if (!located) {
        return;
      }

      // Seeking all the way to the very end while playing pauses cleanly at totalDurationUs
      if (cur.isPlaying && located.atSequenceEnd) {
        pauseInternal(true);
        setActiveSegmentIndex(located.segmentIndex);
        imageLocalTimeUsRef.current = located.localSourceUs;
        updateGlobalTimeUs(located.globalTimeUs);
        const el = getActiveMediaElement();
        if (el && located.segmentIndex === cur.safeSegmentIndex) {
          try {
            el.currentTime = located.localSourceUs / 1_000_000;
          } catch {
            // Safe guard.
          }
        }
        return;
      }

      updateGlobalTimeUs(located.globalTimeUs);
      imageLocalTimeUsRef.current = located.localSourceUs;

      if (located.segmentIndex === cur.safeSegmentIndex) {
        pendingSeekLocalUsRef.current = null;
        playbackSeekSettledRef.current = true;
        const el = getActiveMediaElement();
        if (el && cur.sourceUrl) {
          try {
            el.currentTime = located.localSourceUs / 1_000_000;
          } catch {
            // Element metadata not ready yet; keep pending target
            pendingSeekLocalUsRef.current = located.localSourceUs;
            playbackSeekSettledRef.current = false;
          }
        }
        return;
      }

      // Cross-segment seek: switch active segment & preserve current playing/paused state
      playAttemptSeqRef.current += 1;
      stopRaf();
      pendingSeekLocalUsRef.current = located.localSourceUs;
      playbackSeekSettledRef.current = false;
      setRuntimeError(null);
      setActiveSegmentIndex(located.segmentIndex);
      setSegmentTransitionNonce((n) => n + 1);
    },
    [getActiveMediaElement, pauseInternal, stopRaf, updateGlobalTimeUs],
  );

  const toggleMasterMute = useCallback(() => {
    setIsMasterMuted((prev) => !prev);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = stageContainerRef.current;
    if (!el) {
      return;
    }
    if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => {});
      return;
    }
    if (typeof el.requestFullscreen === "function") {
      void el.requestFullscreen().catch(() => {});
    }
  }, []);

  const retryCurrentSegment = useCallback(() => {
    const seg = latestRef.current.activeSegment;
    if (seg) {
      const cacheKey = makeAssetCacheKey(
        latestRef.current.projectId,
        latestRef.current.isTemporarySession,
        seg.asset,
      );
      descriptorCacheRef.current.delete(cacheKey);
    }
    setRuntimeError(null);
    setIsBuffering(false);
    setRetryNonce((n) => n + 1);
  }, []);

  // --- HTML Media Element Handlers ---

  const onLoadedMetadata = useCallback((event: SyntheticEvent<HTMLMediaElement>) => {
    const el = event.currentTarget;
    const cur = latestRef.current;
    const seg = cur.activeSegment;
    if (!seg) {
      return;
    }
    const clampedVol = clampPreviewVolume(seg.volumePercent);
    el.volume = clampedVol;
    el.muted = cur.isMasterMuted || seg.isMuted || clampedVol === 0;

    const targetUs = pendingSeekLocalUsRef.current ?? seg.trimStartUs;
    if (targetUs > 0) {
      try {
        el.currentTime = targetUs / 1_000_000;
      } catch {
        // Safe fallback if browser defers initial seek.
      }
    }
    if (hasFutureMediaData(el)) {
      setIsPlayableMediaReady(true);
    }
    setIsBuffering(false);
  }, []);

  const onLoadedData = useCallback(() => {
    setIsBuffering(false);
  }, []);

  const onCanPlay = useCallback(() => {
    setIsBuffering(false);
    setIsPlayableMediaReady(true);
  }, []);

  const onWaiting = useCallback(() => {
    if (latestRef.current.isPlaying) {
      setIsBuffering(true);
    }
  }, []);

  const onPlaying = useCallback(() => {
    setIsBuffering(false);
  }, []);

  const onPause = useCallback(() => {
    // External/native pause does not clobber intentional clip-to-clip transition state
  }, []);

  const onTimeUpdate = useCallback(
    (event: SyntheticEvent<HTMLMediaElement>) => {
      const el = event.currentTarget;
      const cur = latestRef.current;
      const seg = cur.activeSegment;
      if (!seg || !playbackSeekSettledRef.current) {
        return;
      }
      const rawSec = el.currentTime;
      if (!Number.isFinite(rawSec) || rawSec < 0) {
        return;
      }
      const localUs = Math.round(rawSec * 1_000_000);
      const decision = evaluatePlaybackTrimBoundsUs(localUs, seg.trimStartUs, seg.trimEndUs);

      if (decision.action === "pause_at_end") {
        updateGlobalTimeUs(seg.timelineEndUs);
        if (cur.isPlaying) {
          advanceOrFinishFromSegment(cur.safeSegmentIndex);
        }
        return;
      }

      if (decision.action === "seek_to_start") {
        try {
          el.currentTime = decision.targetUs / 1_000_000;
        } catch {
          // Safe guard.
        }
        updateGlobalTimeUs(seg.timelineStartUs);
        return;
      }

      updateGlobalTimeUs(localSourceToGlobalUs(seg, decision.targetUs));
    },
    [advanceOrFinishFromSegment, updateGlobalTimeUs],
  );

  const onEnded = useCallback(() => {
    const cur = latestRef.current;
    const seg = cur.activeSegment;
    if (!seg) {
      return;
    }
    updateGlobalTimeUs(seg.timelineEndUs);
    if (cur.isPlaying) {
      advanceOrFinishFromSegment(cur.safeSegmentIndex);
    }
  }, [advanceOrFinishFromSegment, updateGlobalTimeUs]);

  const onError = useCallback(
    (event: SyntheticEvent<HTMLMediaElement>) => {
      const cur = latestRef.current;
      const seg = cur.activeSegment;
      const classified = classifyHtmlMediaError(
        event.currentTarget.error,
        effectiveResolutionSource?.format,
      );
      setIsBuffering(false);

      if (cur.isPlaying && seg) {
        const hasRemaining = cur.sequence.segments.some(
          (candidate, idx) =>
            idx > cur.safeSegmentIndex && !cur.runtimeSkippedMap[candidate.clipId],
        );
        if (hasRemaining) {
          advanceOrFinishFromSegment(cur.safeSegmentIndex, {
            clipId: seg.clipId,
            rankNumber: seg.rankNumber,
            reason: classified.kind === "unsupported" ? "unsupported_preview" : "error",
            message: classified.message,
          });
          return;
        }
        pauseInternal(true);
      }
      setRuntimeError(classified);
    },
    [advanceOrFinishFromSegment, effectiveResolutionSource?.format, pauseInternal],
  );

  const onImageLoad = useCallback(() => {
    setImageLoaded(true);
    setIsBuffering(false);
  }, []);

  const onImageError = useCallback(() => {
    const cur = latestRef.current;
    const seg = cur.activeSegment;
    const err: MediaRuntimeError = {
      kind: "error",
      title: "Image Load Failed",
      message: "Image could not be loaded from local storage. Click Retry to reload.",
    };
    setIsBuffering(false);
    if (cur.isPlaying && seg) {
      const hasRemaining = cur.sequence.segments.some(
        (candidate, idx) =>
          idx > cur.safeSegmentIndex && !cur.runtimeSkippedMap[candidate.clipId],
      );
      if (hasRemaining) {
        advanceOrFinishFromSegment(cur.safeSegmentIndex, {
          clipId: seg.clipId,
          rankNumber: seg.rankNumber,
          reason: "error",
          message: err.message,
        });
        return;
      }
      pauseInternal(true);
    }
    setRuntimeError(err);
  }, [advanceOrFinishFromSegment, pauseInternal]);

  const mediaHandlers = useMemo<RankingPreviewMediaHandlers>(
    () => ({
      onLoadedMetadata,
      onLoadedData,
      onCanPlay,
      onWaiting,
      onPlaying,
      onPause,
      onTimeUpdate,
      onEnded,
      onError,
      onImageLoad,
      onImageError,
    }),
    [
      onCanPlay,
      onEnded,
      onError,
      onImageError,
      onImageLoad,
      onLoadedData,
      onLoadedMetadata,
      onPause,
      onPlaying,
      onTimeUpdate,
      onWaiting,
    ],
  );

  const hasPlayableSegments = sequence.segments.length > 0 && sequence.totalDurationUs > 0;
  const isAudioEffectivelyMuted =
    isMasterMuted || (activeSegment !== null && activeSegment.isMuted);
  const canPlay =
    hasPlayableSegments &&
    effectiveResolutionStatus !== "unavailable" &&
    !(
      sequence.segments.length === 1 &&
      (effectiveResolutionStatus === "missing" ||
        effectiveResolutionStatus === "replaced" ||
        effectiveResolutionStatus === "unsupported_preview" ||
        runtimeError !== null)
    );
  const canToggleMute = hasPlayableSegments;

  return {
    sequence,
    activeSegment,
    activeSegmentIndex: safeSegmentIndex,
    globalTimeUs,
    totalDurationUs: sequence.totalDurationUs,
    isPlaying,
    isBuffering,
    isMasterMuted,
    isAudioEffectivelyMuted,
    resolutionStatus: effectiveResolutionStatus,
    sourceUrl,
    resolvedFormat: effectiveResolutionSource?.format,
    runtimeError,
    resolutionErrorMessage: effectiveResolutionErrorMessage,
    imageLoaded,
    skippedNotice,
    hasPlayableSegments,
    canPlay,
    canToggleMute,
    stageContainerRef,
    videoRef,
    audioRef,
    togglePlay,
    pause,
    restart,
    seekGlobalUs,
    toggleMasterMute,
    toggleFullscreen,
    retryCurrentSegment,
    reshuffle,
    mediaHandlers,
  };
}
