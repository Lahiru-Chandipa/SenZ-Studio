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
  createValidatedClipPropertiesCache,
  localSourceToGlobalUs,
  locateSequencePositionUs,
  type RankingPreviewSegment,
  type RankingPreviewSequence,
  type ValidatedClipPropertiesCache,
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
import {
  createPreviewPlaybackClock,
  type PreviewPlaybackClock,
} from "./previewPlaybackClock";
import type { ResolvedPlaybackStateKind } from "./useMediaPlaybackSource";

export interface UseRankingPreviewPlayerOptions {
  clips: readonly RankingClip[];
  assetsById: ReadonlyMap<string, MediaAsset>;
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  projectId: string | null;
  isTemporarySession: boolean;
  /**
   * When `false`, high-frequency playback time updates notify `playbackClock` subscribers
   * without calling `setGlobalTimeUs` inside this hook, preventing parent/stage re-renders
   * on every animation frame. Defaults to `true` for standalone hook consumers.
   */
  syncClockState?: boolean;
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
  segmentTransitionNonce: number;
  globalTimeUs: number;
  playbackClock: PreviewPlaybackClock;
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
  mediaHandlers: RankingPreviewMediaHandlers;
}

interface ActiveResolutionState {
  assetKey: string | null;
  status: ResolvedPlaybackStateKind;
  source: MediaPlaybackSource | null;
  errorCode: string | null;
  errorMessage: string | null;
}

const BUFFERING_OVERLAY_DELAY_MS = 300;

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
  projectId,
  isTemporarySession,
  syncClockState = true,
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
  const bufferingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const descriptorCacheRef = useRef<Map<string, MediaPlaybackSource>>(new Map());
  const inFlightPreResolvesRef = useRef<Set<string>>(new Set());
  // Tracks the last mounted HTMLMediaElements so unmount cleanup still detaches real DOM nodes
  // even after React 19 nulls `videoRef.current` / `audioRef.current` prior to passive cleanup.
  const mountedVideoElRef = useRef<HTMLVideoElement | null>(null);
  const mountedAudioElRef = useRef<HTMLAudioElement | null>(null);

  // Target local source time in integer microseconds to apply once media is ready
  const pendingSeekLocalUsRef = useRef<number | null>(null);
  // Tracks whether initial seek for the current playback run has been applied to the element
  const playbackSeekSettledRef = useRef(true);
  // Authoritative local image virtual clock in integer microseconds
  const imageLocalTimeUsRef = useRef(0);
  const globalTimeUsRef = useRef(0);
  const playbackClockRef = useRef<PreviewPlaybackClock | null>(null);
  if (playbackClockRef.current === null) {
    playbackClockRef.current = createPreviewPlaybackClock(0);
  }
  const syncClockStateRef = useRef(syncClockState);
  syncClockStateRef.current = syncClockState;

  // Scope-isolated cache of Zod-validated clip properties: synchronously reset whenever
  // project/session scope changes so switching projects can never reuse stale entries.
  const scopeKey = `${isTemporarySession ? "temp" : (projectId ?? "none")}`;
  const propertiesCacheRef = useRef<ValidatedClipPropertiesCache | null>(null);
  if (propertiesCacheRef.current === null || propertiesCacheRef.current.scopeId !== scopeKey) {
    propertiesCacheRef.current?.clear();
    propertiesCacheRef.current = createValidatedClipPropertiesCache(scopeKey);
  }
  const activePropertiesCache = propertiesCacheRef.current;

  // Authoritative playback sequence shared directly with PlaybackOrderSection
  // (when customPlaybackOrder is true, both Manual and Shuffle read persisted `clip.playback_order ASC`).
  const sequence = useMemo(
    () =>
      buildRankingPreviewSequence({
        clips,
        assetsById,
        customPlaybackOrder,
        playbackMode,
        propertiesCache: activePropertiesCache,
      }),
    [activePropertiesCache, assetsById, clips, customPlaybackOrder, playbackMode],
  );

  const [activeSegmentIndex, setActiveSegmentIndex] = useState(0);
  const [segmentTransitionNonce, setSegmentTransitionNonce] = useState(0);
  const [globalTimeUs, setGlobalTimeUs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMasterMuted, setIsMasterMuted] = useState(false);
  const [resolution, setResolution] = useState<ActiveResolutionState>(IDLE_RESOLUTION);
  const [retryNonce, setRetryNonce] = useState(0);
  // Scoped to the exact `sourceUrl` that reported playable data / image load, so switching `sourceUrl`
  // synchronously from cache NEVER sees stale readiness from the previous clip on the same render!
  const [readyMediaUrl, setReadyMediaUrl] = useState<string | null>(null);
  const [loadedImageUrl, setLoadedImageUrl] = useState<string | null>(null);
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
  const activeAssetMissing = activeSegment?.asset.is_missing ?? false;
  const resolutionMatchesActive = activeAssetKey !== null && resolution.assetKey === activeAssetKey;
  // Read pre-resolved descriptor cache synchronously during render so cached clip-to-clip cuts
  // NEVER flash a transient `"loading"` / `sourceUrl = null` frame or unmount the `<video>` element.
  const cachedActiveSource =
    activeAssetKey && !activeAssetMissing
      ? (descriptorCacheRef.current.get(activeAssetKey) ?? null)
      : null;
  const effectiveResolutionStatus: ResolvedPlaybackStateKind = !activeAssetKey
    ? "idle"
    : resolutionMatchesActive
      ? resolution.status
      : cachedActiveSource && cachedActiveSource.status === "ready"
        ? "ready"
        : "loading";
  const effectiveResolutionSource = resolutionMatchesActive
    ? resolution.source
    : cachedActiveSource && cachedActiveSource.status === "ready"
      ? cachedActiveSource
      : null;
  const effectiveResolutionErrorMessage = resolutionMatchesActive ? resolution.errorMessage : null;
  const sourceUrl =
    effectiveResolutionStatus === "ready" ? (effectiveResolutionSource?.url ?? null) : null;
  const mediaKind = activeSegment?.asset.kind ?? null;
  const isPlayableMediaReady = sourceUrl !== null && readyMediaUrl === sourceUrl;
  const imageLoaded = sourceUrl !== null && loadedImageUrl === sourceUrl;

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

  const clearBufferingOverlay = useCallback(() => {
    if (bufferingTimerRef.current !== null) {
      clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    setIsBuffering(false);
  }, []);

  const scheduleBufferingOverlay = useCallback(() => {
    if (bufferingTimerRef.current !== null) {
      return;
    }
    bufferingTimerRef.current = setTimeout(() => {
      bufferingTimerRef.current = null;
      if (isMountedRef.current && latestRef.current.isPlaying) {
        setIsBuffering(true);
      }
    }, BUFFERING_OVERLAY_DELAY_MS);
  }, []);

  const updateGlobalTimeUs = useCallback((nextUs: number) => {
    const clamped = Math.max(0, Math.round(nextUs));
    globalTimeUsRef.current = clamped;
    playbackClockRef.current?.setTimeUs(clamped);
    if (syncClockStateRef.current) {
      setGlobalTimeUs(clamped);
    }
  }, []);

  const pauseInternal = useCallback(
    (releaseSurface: boolean) => {
      playAttemptSeqRef.current += 1;
      stopRaf();
      clearBufferingOverlay();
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
      if (releaseSurface) {
        stopMainPreviewPlayback();
      }
    },
    [clearBufferingOverlay, getActiveMediaElement, stopMainPreviewPlayback, stopRaf],
  );

  // Track mount/unmount lifecycle and deterministically release decoders on unmount.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      playAttemptSeqRef.current += 1;
      resolveSeqRef.current += 1;
      stopRaf();
      if (bufferingTimerRef.current !== null) {
        clearTimeout(bufferingTimerRef.current);
        bufferingTimerRef.current = null;
      }
      cleanupHtmlMediaElement(videoRef.current ?? mountedVideoElRef.current);
      cleanupHtmlMediaElement(audioRef.current ?? mountedAudioElRef.current);
      mountedVideoElRef.current = null;
      mountedAudioElRef.current = null;
      playbackClockRef.current?.clear();
      propertiesCacheRef.current?.clear();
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
  useEffect(() => {
    if (prevScopeKeyRef.current === scopeKey) {
      return;
    }
    prevScopeKeyRef.current = scopeKey;
    playAttemptSeqRef.current += 1;
    resolveSeqRef.current += 1;
    stopRaf();
    clearBufferingOverlay();
    cleanupHtmlMediaElement(videoRef.current ?? mountedVideoElRef.current);
    cleanupHtmlMediaElement(audioRef.current ?? mountedAudioElRef.current);
    mountedVideoElRef.current = null;
    mountedAudioElRef.current = null;
    descriptorCacheRef.current.clear();
    inFlightPreResolvesRef.current.clear();
    pendingSeekLocalUsRef.current = null;
    playbackSeekSettledRef.current = true;
    prevMediaIdentityRef.current = { url: null, kind: null };

    setIsPlaying(false);
    setActiveSegmentIndex(0);
    updateGlobalTimeUs(0);
    setResolution(IDLE_RESOLUTION);
    setReadyMediaUrl(null);
    setLoadedImageUrl(null);
    setRuntimeError(null);
    setRuntimeSkippedMap({});
    setSkippedNotice(null);
    stopMainPreviewPlayback();
  }, [clearBufferingOverlay, scopeKey, stopMainPreviewPlayback, stopRaf, updateGlobalTimeUs]);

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
      cleanupHtmlMediaElement(videoRef.current ?? mountedVideoElRef.current);
      cleanupHtmlMediaElement(audioRef.current ?? mountedAudioElRef.current);
      mountedVideoElRef.current = null;
      mountedAudioElRef.current = null;
      prevMediaIdentityRef.current = { url: null, kind: null };
      setActiveSegmentIndex(0);
      updateGlobalTimeUs(0);
      setResolution(IDLE_RESOLUTION);
      setReadyMediaUrl(null);
      setLoadedImageUrl(null);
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
  // Strictly keyed on primitive asset/clip identity so editing text, colors, fonts, or strokes
  // NEVER re-runs media resolution!
  const activeClipId = activeSegment?.clipId ?? null;
  const activeAssetId = activeSegment?.asset.id ?? null;
  const activeAssetPath = activeSegment?.asset.file_path ?? null;
  const activeAssetName = activeSegment?.asset.display_name ?? null;
  const activeVolumePercent = activeSegment?.volumePercent ?? 100;
  const activeIsMuted = activeSegment?.isMuted ?? false;
  const activeTrimStartUs = activeSegment?.trimStartUs ?? 0;
  const activeTrimEndUs = activeSegment?.trimEndUs ?? 0;
  const activeTimelineStartUs = activeSegment?.timelineStartUs ?? 0;
  const activeTimelineEndUs = activeSegment?.timelineEndUs ?? 0;

  useEffect(() => {
    const seq = ++resolveSeqRef.current;

    if (!activeClipId || !activeAssetId || !activeAssetPath || !activeAssetKey) {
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
    activeClipId,
    isTemporarySession,
    projectId,
    retryNonce,
  ]);

  // Metadata-only pre-resolution of opaque `senzmedia://` descriptors across the remaining sequence
  // as soon as Main Ranking Preview starts playing (never issuing unnecessary IPC while idle or
  // when only non-playback overlay styles change).
  useEffect(() => {
    const segments = latestRef.current.sequence.segments;
    if (!isPlaying || !isTauriRuntime() || segments.length <= 1) {
      return;
    }

    const capturedScope = scopeKey;
    const seenKeys = new Set<string>();

    for (let i = 0; i < segments.length; i += 1) {
      if (i === safeSegmentIndex) {
        continue;
      }
      const seg = segments[i]!;
      if (seg.asset.is_missing) {
        continue;
      }
      const cacheKey = makeAssetCacheKey(projectId, isTemporarySession, seg.asset);
      if (
        seenKeys.has(cacheKey) ||
        descriptorCacheRef.current.has(cacheKey) ||
        inFlightPreResolvesRef.current.has(cacheKey)
      ) {
        continue;
      }
      seenKeys.add(cacheKey);
      inFlightPreResolvesRef.current.add(cacheKey);

      const promise = isTemporarySession
        ? resolveTemporaryDraftPlaybackSource(seg.asset.file_path)
        : resolveProjectMediaPlaybackSource(seg.asset.id);

      void promise
        .then((resolved) => {
          if (
            isMountedRef.current &&
            prevScopeKeyRef.current === capturedScope &&
            resolved.status === "ready"
          ) {
            descriptorCacheRef.current.set(cacheKey, resolved);
          }
        })
        .catch(() => {
          // Best-effort pre-resolution; active segment resolver handles authoritative errors.
        })
        .finally(() => {
          inFlightPreResolvesRef.current.delete(cacheKey);
        });
    }
  }, [
    isPlaying,
    isTemporarySession,
    projectId,
    safeSegmentIndex,
    scopeKey,
    sequenceStructureKey,
  ]);

  // Keep a single persistent `<video>` / `<audio>` DOM element warm across video-to-video (or
  // audio-to-audio) cuts by updating `src` in place without unmounting or calling `removeAttribute("src")`.
  // Release old decoders strictly when leaving a media kind (e.g. video -> image / empty / unmount).
  useEffect(() => {
    if (videoRef.current) {
      mountedVideoElRef.current = videoRef.current;
    }
    if (audioRef.current) {
      mountedAudioElRef.current = audioRef.current;
    }

    const prev = prevMediaIdentityRef.current;
    const identityChanged = prev.url !== sourceUrl || prev.kind !== mediaKind;
    prevMediaIdentityRef.current = { url: sourceUrl, kind: mediaKind };

    if (prev.kind === "video" && (mediaKind !== "video" || sourceUrl === null)) {
      cleanupHtmlMediaElement(mountedVideoElRef.current);
      mountedVideoElRef.current = null;
    }
    if (prev.kind === "audio" && (mediaKind !== "audio" || sourceUrl === null)) {
      cleanupHtmlMediaElement(mountedAudioElRef.current);
      mountedAudioElRef.current = null;
    }

    if (identityChanged) {
      playAttemptSeqRef.current += 1;
      stopRaf();
      setRuntimeError(null);
      setReadyMediaUrl(null);
      setLoadedImageUrl(null);
    }
  }, [mediaKind, sourceUrl, stopRaf]);

  // Detect synchronously ready media elements when reusing or mounting a fast source.
  useEffect(() => {
    if (!sourceUrl || mediaKind === "image") {
      return;
    }
    const el = getActiveMediaElement();
    if (hasFutureMediaData(el)) {
      setReadyMediaUrl(sourceUrl);
    }
  }, [getActiveMediaElement, mediaKind, segmentTransitionNonce, sourceUrl]);

  // Synchronize per-clip volume (0–100%), per-clip mute, and master preview mute instantaneously.
  // Keyed on primitive audio properties only so typography/overlay edits never touch the media element!
  useEffect(() => {
    const el = getActiveMediaElement();
    if (!el || !activeClipId) {
      return;
    }
    const clampedVol = clampPreviewVolume(activeVolumePercent);
    el.volume = clampedVol;
    el.muted = isMasterMuted || activeIsMuted || clampedVol === 0;
  }, [
    activeClipId,
    activeIsMuted,
    activeVolumePercent,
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
        // Never flash the buffering spinner synchronously on fast local cuts;
        // debounce by 300ms so only genuine stalls show a spinner.
        clearBufferingOverlay();
        if (nextSeg.asset.kind !== "image" && !sameUnderlyingAsset) {
          scheduleBufferingOverlay();
        }
        setActiveSegmentIndex(nextIndex);
        setSegmentTransitionNonce((n) => n + 1);
        return;
      }

      // Reached end of the assembled ranking sequence
      pauseInternal(true);
      updateGlobalTimeUs(curSeq.totalDurationUs);
    },
    [
      clearBufferingOverlay,
      getActiveMediaElement,
      pauseInternal,
      scheduleBufferingOverlay,
      stopRaf,
      updateGlobalTimeUs,
    ],
  );

  // If resolution enters a non-playable state while actively playing a multi-clip sequence,
  // record the skip and advance cleanly instead of hanging playback.
  useEffect(() => {
    const seg = latestRef.current.activeSegment;
    if (!isPlaying || !seg || !resolutionMatchesActive) {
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
    const hasRemainingCandidate = latestRef.current.sequence.segments.some(
      (candidate, idx) => idx > safeSegmentIndex && !runtimeSkippedMap[candidate.clipId],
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
      clipId: seg.clipId,
      rankNumber: seg.rankNumber,
      reason,
      message: effectiveResolutionErrorMessage ?? "Clip cannot be previewed natively.",
    });
  }, [
    activeClipId,
    advanceOrFinishFromSegment,
    effectiveResolutionErrorMessage,
    effectiveResolutionStatus,
    isPlaying,
    pauseInternal,
    resolutionMatchesActive,
    runtimeSkippedMap,
    safeSegmentIndex,
    sequenceStructureKey,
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
        clearBufferingOverlay();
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
        clearBufferingOverlay();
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
    [
      advanceOrFinishFromSegment,
      clearBufferingOverlay,
      getActiveMediaElement,
      pauseInternal,
      updateGlobalTimeUs,
    ],
  );

  // Trigger segment playback once the active segment is resolved AND playable data is ready
  // (`canplay` / `HAVE_FUTURE_DATA` for video/audio, `onLoad` for images).
  const isActiveSegmentReadyForPlay =
    mediaKind === "image" ? imageLoaded : isPlayableMediaReady;

  useEffect(() => {
    const seg = latestRef.current.activeSegment;
    if (
      !isPlaying ||
      activePlaybackSurface !== "main-preview" ||
      !seg ||
      !activeClipId ||
      !activeAssetId ||
      !sourceUrl ||
      runtimeError !== null ||
      !isActiveSegmentReadyForPlay
    ) {
      return;
    }

    void startActiveSegmentPlayback(activeClipId, activeAssetId, sourceUrl, seg);
  }, [
    activeAssetId,
    activeClipId,
    activePlaybackSurface,
    isActiveSegmentReadyForPlay,
    isPlaying,
    runtimeError,
    segmentTransitionNonce,
    sourceUrl,
    startActiveSegmentPlayback,
  ]);

  // High-precision RAF boundary watcher for active playback (tight End-at accuracy for video/audio
  // beyond coarse ~250ms HTML `timeupdate`, plus virtual clock for still images).
  // Strictly keyed on primitive playback fields so editing title/text/colors/fonts/strokes NEVER
  // tears down or restarts the RAF playback timeline!
  useEffect(() => {
    if (
      !isPlaying ||
      activePlaybackSurface !== "main-preview" ||
      !activeClipId ||
      !mediaKind ||
      !sourceUrl ||
      !isActiveSegmentReadyForPlay
    ) {
      stopRaf();
      return;
    }

    if (mediaKind === "image") {
      const tickImage = (nowMs: number) => {
        const cur = latestRef.current;
        const seg = cur.activeSegment;
        if (!cur.isPlaying || !seg || seg.clipId !== activeClipId) {
          stopRaf();
          return;
        }
        const prevMs = lastImageFrameTimeRef.current ?? nowMs;
        lastImageFrameTimeRef.current = nowMs;
        const deltaUs = Math.max(0, Math.round((nowMs - prevMs) * 1000));
        const nextLocalUs = imageLocalTimeUsRef.current + deltaUs;

        if (nextLocalUs >= seg.trimEndUs) {
          imageLocalTimeUsRef.current = seg.trimEndUs;
          updateGlobalTimeUs(seg.timelineEndUs);
          stopRaf();
          advanceOrFinishFromSegment(cur.safeSegmentIndex);
          return;
        }

        imageLocalTimeUsRef.current = nextLocalUs;
        updateGlobalTimeUs(localSourceToGlobalUs(seg, nextLocalUs));
        rafIdRef.current = requestAnimationFrame(tickImage);
      };

      lastImageFrameTimeRef.current = performance.now();
      rafIdRef.current = requestAnimationFrame(tickImage);
      return () => stopRaf();
    }

    const tickMedia = () => {
      const cur = latestRef.current;
      const seg = cur.activeSegment;
      const el = getActiveMediaElement();
      if (!cur.isPlaying || !el || !seg || seg.clipId !== activeClipId) {
        stopRaf();
        return;
      }

      if (playbackSeekSettledRef.current && !el.paused && Number.isFinite(el.currentTime)) {
        const localUs = Math.round(el.currentTime * 1_000_000);
        const decision = evaluatePlaybackTrimBoundsUs(
          localUs,
          seg.trimStartUs,
          seg.trimEndUs,
        );
        if (decision.action === "pause_at_end") {
          stopRaf();
          updateGlobalTimeUs(seg.timelineEndUs);
          advanceOrFinishFromSegment(cur.safeSegmentIndex);
          return;
        }
        updateGlobalTimeUs(localSourceToGlobalUs(seg, decision.targetUs));
      }

      rafIdRef.current = requestAnimationFrame(tickMedia);
    };

    rafIdRef.current = requestAnimationFrame(tickMedia);
    return () => stopRaf();
  }, [
    activeClipId,
    activePlaybackSurface,
    activeTimelineEndUs,
    activeTimelineStartUs,
    activeTrimEndUs,
    activeTrimStartUs,
    advanceOrFinishFromSegment,
    getActiveMediaElement,
    isActiveSegmentReadyForPlay,
    isPlaying,
    mediaKind,
    segmentTransitionNonce,
    sourceUrl,
    stopRaf,
    updateGlobalTimeUs,
  ]);

  // Live trim boundary enforcement ONLY when the user edits Start-at / End-at on the SAME active clip
  // (never when `activeSegment.clipId` just changed or a segment-switch seek has not settled yet).
  const lastTrimEnforcedClipIdRef = useRef<string | null>(activeClipId);

  useEffect(() => {
    if (lastTrimEnforcedClipIdRef.current !== activeClipId) {
      lastTrimEnforcedClipIdRef.current = activeClipId;
      return;
    }
    if (!activeSegment || !sourceUrl || !playbackSeekSettledRef.current) {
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
  }, [activeClipId, activeTrimStartUs, activeTrimEndUs]);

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
    clearBufferingOverlay();
    if (first.asset.kind !== "image") {
      scheduleBufferingOverlay();
    }
    startMainPreviewPlayback();
    setIsPlaying(true);
  }, [
    clearBufferingOverlay,
    scheduleBufferingOverlay,
    startMainPreviewPlayback,
    updateGlobalTimeUs,
  ]);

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
    clearBufferingOverlay();
    if (
      located.segment.asset.kind !== "image" &&
      !(located.segmentIndex === cur.safeSegmentIndex && cur.isPlayableMediaReady)
    ) {
      scheduleBufferingOverlay();
    }
    startMainPreviewPlayback();
    setIsPlaying(true);
  }, [
    clearBufferingOverlay,
    pauseInternal,
    restart,
    scheduleBufferingOverlay,
    startMainPreviewPlayback,
  ]);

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
    clearBufferingOverlay();
    setRetryNonce((n) => n + 1);
  }, [clearBufferingOverlay]);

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
    if (hasFutureMediaData(el) && cur.sourceUrl) {
      setReadyMediaUrl(cur.sourceUrl);
    }
    clearBufferingOverlay();
  }, [clearBufferingOverlay]);

  const onLoadedData = useCallback(() => {
    clearBufferingOverlay();
  }, [clearBufferingOverlay]);

  const onCanPlay = useCallback(() => {
    clearBufferingOverlay();
    if (latestRef.current.sourceUrl) {
      setReadyMediaUrl(latestRef.current.sourceUrl);
    }
  }, [clearBufferingOverlay]);

  const onWaiting = useCallback(() => {
    if (latestRef.current.isPlaying) {
      scheduleBufferingOverlay();
    }
  }, [scheduleBufferingOverlay]);

  const onPlaying = useCallback(() => {
    clearBufferingOverlay();
  }, [clearBufferingOverlay]);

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
      clearBufferingOverlay();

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
    [
      advanceOrFinishFromSegment,
      clearBufferingOverlay,
      effectiveResolutionSource?.format,
      pauseInternal,
    ],
  );

  const onImageLoad = useCallback(() => {
    if (latestRef.current.sourceUrl) {
      setLoadedImageUrl(latestRef.current.sourceUrl);
    }
    clearBufferingOverlay();
  }, [clearBufferingOverlay]);

  const onImageError = useCallback(() => {
    const cur = latestRef.current;
    const seg = cur.activeSegment;
    const err: MediaRuntimeError = {
      kind: "error",
      title: "Image Load Failed",
      message: "Image could not be loaded from local storage. Click Retry to reload.",
    };
    clearBufferingOverlay();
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
  }, [advanceOrFinishFromSegment, clearBufferingOverlay, pauseInternal]);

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
    segmentTransitionNonce,
    globalTimeUs,
    playbackClock: playbackClockRef.current,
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
    mediaHandlers,
  };
}
