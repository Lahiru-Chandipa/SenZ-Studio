import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import {
  AlertTriangle,
  Clapperboard,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize,
  Music,
  Pause,
  Play,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import {
  formatMediaAssetSummary,
  formatTimecodeUs,
  type MediaAsset,
} from "../../lib/schemas/media";
import {
  clampSeekTargetToTrimRangeUs,
  computeEffectiveTrimRangeUs,
  evaluatePlaybackTrimBoundsUs,
} from "../../lib/time/trimTime";
import { usePlaybackStore } from "../../stores/playbackStore";
import type { ClipSelectedMedia } from "./ClipImportSection";
import { useMediaPlaybackSource } from "./useMediaPlaybackSource";

const DEFAULT_IMAGE_DURATION_US = 3_000_000;

function MonitorKindIcon({ kind }: { kind: MediaAsset["kind"] }) {
  if (kind === "video") {
    return (
      <Film
        className="h-5 w-5 text-[var(--accent-primary-bright)]"
        strokeWidth={1.65}
        aria-hidden="true"
      />
    );
  }
  if (kind === "image") {
    return (
      <ImageIcon
        className="h-5 w-5 text-[var(--track-ranking)]"
        strokeWidth={1.65}
        aria-hidden="true"
      />
    );
  }
  return (
    <Music className="h-5 w-5 text-[var(--track-audio)]" strokeWidth={1.65} aria-hidden="true" />
  );
}

interface MediaRuntimeError {
  kind: "unsupported" | "error";
  title: string;
  message: string;
}

function classifyHtmlMediaError(
  mediaError: MediaError | null,
  format: string | undefined,
): MediaRuntimeError {
  const code = mediaError?.code ?? 0;
  if (code === 4) {
    if (format === "webm" || format === "mkv") {
      return {
        kind: "unsupported",
        title: "Preview Format Unsupported",
        message:
          "macOS WKWebView cannot natively decode this container or codec. Media metadata is saved and local FFmpeg export remains supported.",
      };
    }
    return {
      kind: "error",
      title: "Unable to Load Media",
      message:
        "Playback source could not be loaded (unsupported codec, missing file, or expired playback grant). Click Retry to reload.",
    };
  }
  if (code === 2) {
    return {
      kind: "error",
      title: "Stream Interrupted",
      message:
        "Local playback stream was interrupted or its authorization was revoked. Click Retry to reload.",
    };
  }
  if (code === 3) {
    return {
      kind: "error",
      title: "Decode Error",
      message:
        "macOS WKWebView encountered a decode error for this stream. Metadata remains saved for local FFmpeg export.",
    };
  }
  if (code === 1) {
    return {
      kind: "error",
      title: "Playback Aborted",
      message: "Media loading was interrupted before completion. Click Retry to reload.",
    };
  }
  return {
    kind: "error",
    title: "Playback Error",
    message: "An unexpected playback error occurred. Click Retry to reload.",
  };
}

function clampPreviewVolume(volumePercent: number): number {
  if (!Number.isFinite(volumePercent)) {
    return 1;
  }
  return Math.max(0, Math.min(1, volumePercent / 100));
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  return "name" in err && (err as { name?: unknown }).name === "AbortError";
}

function hasFutureMediaData(el: HTMLMediaElement | null): boolean {
  if (!el) {
    return false;
  }
  const haveFutureData =
    typeof HTMLMediaElement !== "undefined" && typeof HTMLMediaElement.HAVE_FUTURE_DATA === "number"
      ? HTMLMediaElement.HAVE_FUTURE_DATA
      : 3;
  return el.readyState >= haveFutureData;
}

export interface ClipMonitorPlayerProps {
  rankNumber: number;
  clipId: string | null;
  isSelected: boolean;
  isTemporarySession: boolean;
  projectId: string | null;
  assignedAsset: MediaAsset | null;
  fallbackSelectedMedia?: ClipSelectedMedia | null;
  /** Integer microseconds */
  startUs: number;
  /** Integer microseconds */
  endUs: number;
  /** Slot volume percentage (strictly 0–100%) */
  volumePercent: number;
  /** Optional controlled mute state synchronized with RankingClipCard's Volume row */
  isMuted?: boolean;
  onToggleMute?: () => void;
  onSelectSlot?: () => void;
  onPlayheadChange?: (currentTimeUs: number) => void;
  onSourceDurationDetected?: (durationUs: number) => void;
  seekHandlerRef?: MutableRefObject<((targetUs: number) => void) | null>;
}

export function ClipMonitorPlayer({
  rankNumber,
  clipId,
  isSelected,
  isTemporarySession,
  projectId,
  assignedAsset,
  fallbackSelectedMedia = null,
  startUs,
  endUs,
  volumePercent,
  isMuted: controlledMuted,
  onToggleMute,
  onSelectSlot,
  onPlayheadChange,
  onSourceDurationDetected,
  seekHandlerRef,
}: ClipMonitorPlayerProps) {
  const activePlaybackClipId = usePlaybackStore((s) => s.activePlaybackClipId);
  const pendingPlayRequest = usePlaybackStore((s) => s.pendingPlayRequest);
  const requestPlayForClip = usePlaybackStore((s) => s.requestPlayForClip);
  const clearPendingPlay = usePlaybackStore((s) => s.clearPendingPlay);
  const setActivePlaybackClip = usePlaybackStore((s) => s.setActivePlaybackClip);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastImageFrameTimeRef = useRef<number | null>(null);
  const currentTimeUsRef = useRef<number>(Math.max(0, startUs));
  const isMountedRef = useRef<boolean>(true);
  const playAttemptSeqRef = useRef<number>(0);
  const prevAssetIdRef = useRef<string | null>(assignedAsset?.id ?? null);
  const prevSourceUrlRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [localIsMuted, setLocalIsMuted] = useState(false);
  const isMuted = controlledMuted ?? localIsMuted;
  const [currentTimeUs, setCurrentTimeUs] = useState<number>(() => Math.max(0, startUs));
  const [loadedDurationUs, setLoadedDurationUs] = useState<number | null>(null);
  const [hasLoadedMetadata, setHasLoadedMetadata] = useState(false);
  const [isPlayableMediaReady, setIsPlayableMediaReady] = useState(false);
  const [runtimeError, setRuntimeError] = useState<MediaRuntimeError | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);

  const shouldResolve = isSelected && assignedAsset !== null;
  const resolution = useMediaPlaybackSource({
    asset: assignedAsset,
    isTemporarySession,
    projectId,
    enabled: shouldResolve,
  });

  const resolvedSource = resolution.source;
  const sourceUrl = resolution.status === "ready" ? (resolvedSource?.url ?? null) : null;
  const mediaKind = assignedAsset?.kind ?? null;

  const activePendingRequest =
    isSelected &&
    clipId !== null &&
    assignedAsset !== null &&
    pendingPlayRequest !== null &&
    pendingPlayRequest.clipId === clipId &&
    pendingPlayRequest.assetId === assignedAsset.id
      ? pendingPlayRequest
      : null;

  const latestContextRef = useRef({
    isSelected,
    clipId,
    assignedAssetId: assignedAsset?.id ?? null,
    sourceUrl,
  });
  latestContextRef.current = {
    isSelected,
    clipId,
    assignedAssetId: assignedAsset?.id ?? null,
    sourceUrl,
  };

  const effectiveDurationUs = (() => {
    if (!assignedAsset) {
      return fallbackSelectedMedia?.duration_us ?? 0;
    }
    if (assignedAsset.kind === "image") {
      return Math.max(endUs, DEFAULT_IMAGE_DURATION_US);
    }
    if (assignedAsset.duration_us !== null && assignedAsset.duration_us > 0) {
      return assignedAsset.duration_us;
    }
    if (loadedDurationUs !== null && loadedDurationUs > 0) {
      return loadedDurationUs;
    }
    return Math.max(0, endUs);
  })();

  const { trimStartUs, trimEndUs } = computeEffectiveTrimRangeUs(
    startUs,
    endUs,
    effectiveDurationUs,
  );

  const getActiveMediaElement = useCallback((): HTMLMediaElement | null => {
    if (mediaKind === "video") {
      return videoRef.current;
    }
    if (mediaKind === "audio") {
      return audioRef.current;
    }
    return null;
  }, [mediaKind]);

  const stopRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    lastImageFrameTimeRef.current = null;
  }, []);

  const reportTimeUs = useCallback(
    (nextUs: number) => {
      const clamped = Math.max(0, Math.round(nextUs));
      currentTimeUsRef.current = clamped;
      setCurrentTimeUs(clamped);
      onPlayheadChange?.(clamped);
    },
    [onPlayheadChange],
  );

  const pauseActivePlaybackAtUs = useCallback(
    (targetUs: number) => {
      const safeUs = Math.max(0, Math.round(targetUs));
      const el = getActiveMediaElement();
      if (el) {
        try {
          if (typeof el.pause === "function") {
            el.pause();
          }
          el.currentTime = safeUs / 1_000_000;
        } catch {
          // Safe guard for teardown or unready elements.
        }
      }
      stopRaf();
      setIsPlaying(false);
      if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
        setActivePlaybackClip(null);
      }
      reportTimeUs(safeUs);
    },
    [clipId, getActiveMediaElement, reportTimeUs, setActivePlaybackClip, stopRaf],
  );

  // Track mounted lifecycle and invalidate any in-flight or pending playback on unmount.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      playAttemptSeqRef.current += 1;
      const currentPending = usePlaybackStore.getState().pendingPlayRequest;
      if (clipId && currentPending && currentPending.clipId === clipId) {
        usePlaybackStore.getState().clearPendingPlay(currentPending.requestId);
      }
    };
  }, [clipId]);

  // Invalidate pending Play requests if the slot's assigned asset is replaced or removed.
  useEffect(() => {
    const nextAssetId = assignedAsset?.id ?? null;
    if (prevAssetIdRef.current !== nextAssetId) {
      prevAssetIdRef.current = nextAssetId;
      playAttemptSeqRef.current += 1;
      const currentPending = usePlaybackStore.getState().pendingPlayRequest;
      if (
        clipId &&
        currentPending &&
        currentPending.clipId === clipId &&
        currentPending.assetId !== nextAssetId
      ) {
        clearPendingPlay(currentPending.requestId);
      }
    }
  }, [assignedAsset?.id, clearPendingPlay, clipId]);

  // Invalidate pending Play requests if an already-resolved playback source URL is replaced/cleared.
  useEffect(() => {
    const prevUrl = prevSourceUrlRef.current;
    prevSourceUrlRef.current = sourceUrl;
    if (prevUrl !== null && prevUrl !== sourceUrl) {
      playAttemptSeqRef.current += 1;
      const currentPending = usePlaybackStore.getState().pendingPlayRequest;
      if (clipId && currentPending && currentPending.clipId === clipId) {
        clearPendingPlay(currentPending.requestId);
      }
    }
  }, [clearPendingPlay, clipId, sourceUrl]);

  // Invalidate pending Play requests when resolution enters a non-playable or error state.
  useEffect(() => {
    const isResolutionFailed =
      resolution.status === "missing" ||
      resolution.status === "replaced" ||
      resolution.status === "unsupported_preview" ||
      resolution.status === "error" ||
      resolution.status === "unavailable";
    if (isResolutionFailed || runtimeError !== null) {
      playAttemptSeqRef.current += 1;
      const currentPending = usePlaybackStore.getState().pendingPlayRequest;
      if (clipId && currentPending && currentPending.clipId === clipId) {
        clearPendingPlay(currentPending.requestId);
      }
    }
  }, [clearPendingPlay, clipId, resolution.status, runtimeError]);

  // Cleanup active media element decoders & buffers whenever source URL changes,
  // slot becomes unselected, or component unmounts.
  useEffect(() => {
    setIsPlaying(false);
    setIsBuffering(false);
    setLoadedDurationUs(null);
    setHasLoadedMetadata(false);
    setIsPlayableMediaReady(false);
    setRuntimeError(null);
    setImageLoaded(false);
    reportTimeUs(trimStartUs);

    const videoEl = videoRef.current;
    const audioEl = audioRef.current;

    return () => {
      playAttemptSeqRef.current += 1;
      stopRaf();
      for (const el of [videoEl, audioEl]) {
        if (!el) {
          continue;
        }
        try {
          if (typeof el.pause === "function") {
            el.pause();
          }
          el.removeAttribute("src");
          if (typeof el.load === "function") {
            el.load();
          }
        } catch {
          // Safe cleanup guard for test environments without full media playback stubs.
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceUrl, assignedAsset?.id, isSelected]);

  // Detect already-buffered elements whose readyState is synchronously >= HAVE_FUTURE_DATA.
  useEffect(() => {
    if (!sourceUrl || mediaKind === "image") {
      return;
    }
    const el = getActiveMediaElement();
    if (hasFutureMediaData(el)) {
      setIsPlayableMediaReady(true);
    }
  }, [getActiveMediaElement, mediaKind, sourceUrl]);

  // Keep native HTMLMediaElement volume and muted state synchronized with slot volume slider.
  useEffect(() => {
    const el = getActiveMediaElement();
    if (!el) {
      return;
    }
    const clampedVol = clampPreviewVolume(volumePercent);
    el.volume = clampedVol;
    el.muted = isMuted || clampedVol === 0;
  }, [getActiveMediaElement, isMuted, sourceUrl, volumePercent]);

  // Enforce single active audio/video stream across slots.
  useEffect(() => {
    if (!isPlaying || !clipId) {
      return;
    }
    if (activePlaybackClipId !== clipId) {
      const el = getActiveMediaElement();
      if (el) {
        try {
          el.pause();
        } catch {
          // Ignore pause failures during teardown.
        }
      }
      stopRaf();
      setIsPlaying(false);
    }
  }, [activePlaybackClipId, clipId, getActiveMediaElement, isPlaying, stopRaf]);

  // Virtual playback timer for still images so Play/Pause/Seek works consistently.
  useEffect(() => {
    if (!isPlaying || mediaKind !== "image" || !sourceUrl) {
      return;
    }
    const targetEndUs = trimEndUs > trimStartUs ? trimEndUs : DEFAULT_IMAGE_DURATION_US;

    const tick = (nowMs: number) => {
      const prevMs = lastImageFrameTimeRef.current ?? nowMs;
      lastImageFrameTimeRef.current = nowMs;
      const deltaUs = Math.max(0, Math.round((nowMs - prevMs) * 1000));

      setCurrentTimeUs((prevUs) => {
        const nextUs = prevUs + deltaUs;
        if (nextUs >= targetEndUs) {
          stopRaf();
          setIsPlaying(false);
          if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
            setActivePlaybackClip(null);
          }
          currentTimeUsRef.current = targetEndUs;
          onPlayheadChange?.(targetEndUs);
          return targetEndUs;
        }
        currentTimeUsRef.current = nextUs;
        onPlayheadChange?.(nextUs);
        return nextUs;
      });

      if (rafIdRef.current !== null) {
        rafIdRef.current = requestAnimationFrame(tick);
      }
    };

    lastImageFrameTimeRef.current = performance.now();
    rafIdRef.current = requestAnimationFrame(tick);

    return () => {
      stopRaf();
    };
  }, [
    clipId,
    isPlaying,
    mediaKind,
    onPlayheadChange,
    setActivePlaybackClip,
    sourceUrl,
    stopRaf,
    trimEndUs,
    trimStartUs,
  ]);

  const seekToUs = useCallback(
    (targetUs: number) => {
      const clampedUs = clampSeekTargetToTrimRangeUs(targetUs, trimStartUs, trimEndUs);

      // If user scrubs all the way to the trim-out point during active playback,
      // pause cleanly at trimEndUs so playback never escapes past End at.
      if (isPlaying && trimEndUs > trimStartUs && clampedUs >= trimEndUs) {
        pauseActivePlaybackAtUs(trimEndUs);
        return;
      }

      reportTimeUs(clampedUs);

      const el = getActiveMediaElement();
      if (el && sourceUrl) {
        try {
          el.currentTime = clampedUs / 1_000_000;
        } catch {
          // Element may not have loaded metadata yet.
        }
      }
    },
    [
      getActiveMediaElement,
      isPlaying,
      pauseActivePlaybackAtUs,
      reportTimeUs,
      sourceUrl,
      trimEndUs,
      trimStartUs,
    ],
  );

  // Expose seek callback to parent RankingClipCard so clicking/dragging the trimming timeline seeks cleanly.
  useEffect(() => {
    if (!seekHandlerRef) {
      return;
    }
    seekHandlerRef.current = isSelected && sourceUrl ? seekToUs : null;
    return () => {
      seekHandlerRef.current = null;
    };
  }, [isSelected, seekHandlerRef, seekToUs, sourceUrl]);

  // Enforce updated Start at / End at bounds immediately whether paused OR actively playing,
  // avoiding unnecessary pauses or jumps when the playhead is already inside the updated range.
  useEffect(() => {
    if (!sourceUrl) {
      return;
    }
    const el = getActiveMediaElement();
    const liveCurrentUs =
      el && Number.isFinite(el.currentTime) && el.currentTime > 0
        ? Math.round(el.currentTime * 1_000_000)
        : currentTimeUsRef.current;

    const decision = evaluatePlaybackTrimBoundsUs(liveCurrentUs, trimStartUs, trimEndUs);
    if (decision.action === "keep") {
      return;
    }
    if (decision.action === "seek_to_start") {
      reportTimeUs(decision.targetUs);
      if (el) {
        try {
          el.currentTime = decision.targetUs / 1_000_000;
        } catch {
          // Element may not have loaded metadata yet.
        }
      }
      return;
    }
    // decision.action === "pause_at_end": clamp to trimEndUs and pause if playing
    if (isPlaying || (el !== null && !el.paused)) {
      pauseActivePlaybackAtUs(decision.targetUs);
    } else {
      reportTimeUs(decision.targetUs);
      if (el) {
        try {
          el.currentTime = decision.targetUs / 1_000_000;
        } catch {
          // Element may not have loaded metadata yet.
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimStartUs, trimEndUs]);

  const isAttemptStillValid = useCallback(
    (attemptSeq: number, expectedAssetId: string, expectedSourceUrl: string): boolean => {
      if (!isMountedRef.current || playAttemptSeqRef.current !== attemptSeq) {
        return false;
      }
      const ctx = latestContextRef.current;
      if (
        !ctx.isSelected ||
        ctx.assignedAssetId !== expectedAssetId ||
        ctx.sourceUrl !== expectedSourceUrl
      ) {
        return false;
      }
      const storeSelectedId = usePlaybackStore.getState().selectedClipId;
      if (ctx.clipId !== null && storeSelectedId !== null && storeSelectedId !== ctx.clipId) {
        return false;
      }
      return true;
    },
    [],
  );

  const startMediaPlayback = useCallback(
    async ({
      expectedAssetId,
      expectedSourceUrl,
      forceApplyTrimStart,
    }: {
      expectedAssetId: string;
      expectedSourceUrl: string;
      forceApplyTrimStart: boolean;
    }) => {
      const attemptSeq = ++playAttemptSeqRef.current;
      if (!isAttemptStillValid(attemptSeq, expectedAssetId, expectedSourceUrl)) {
        return;
      }

      if (mediaKind === "image") {
        const targetEndUs = trimEndUs > trimStartUs ? trimEndUs : DEFAULT_IMAGE_DURATION_US;
        if (
          forceApplyTrimStart ||
          currentTimeUsRef.current < trimStartUs ||
          currentTimeUsRef.current >= targetEndUs
        ) {
          reportTimeUs(trimStartUs);
        }
        if (clipId) {
          setActivePlaybackClip(clipId);
        }
        setIsPlaying(true);
        setRuntimeError(null);
        return;
      }

      const el = getActiveMediaElement();
      if (!el) {
        return;
      }

      const liveUs = currentTimeUsRef.current;
      const restartAtStart =
        forceApplyTrimStart ||
        liveUs < trimStartUs ||
        (trimEndUs > trimStartUs && liveUs >= trimEndUs);

      if (restartAtStart) {
        reportTimeUs(trimStartUs);
        const targetSec = trimStartUs / 1_000_000;
        const currentElUs = Number.isFinite(el.currentTime)
          ? Math.round(el.currentTime * 1_000_000)
          : -1;
        if (currentElUs !== trimStartUs) {
          try {
            el.currentTime = targetSec;
          } catch {
            // Safe fallback if element defers seek.
          }
        }
      }

      if (clipId) {
        setActivePlaybackClip(clipId);
      }

      try {
        const playPromise = el.play();
        if (playPromise && typeof playPromise.then === "function") {
          await playPromise;
        }
        if (!isAttemptStillValid(attemptSeq, expectedAssetId, expectedSourceUrl)) {
          try {
            if (typeof el.pause === "function") {
              el.pause();
            }
          } catch {
            // Ignore pause error on stale/unmounted element.
          }
          if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
            setActivePlaybackClip(null);
          }
          return;
        }
        setIsPlaying(true);
        setRuntimeError(null);
      } catch (err: unknown) {
        const cancelledOrStale =
          !isAttemptStillValid(attemptSeq, expectedAssetId, expectedSourceUrl) || isAbortError(err);
        if (cancelledOrStale) {
          if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
            setActivePlaybackClip(null);
          }
          if (isMountedRef.current) {
            setIsPlaying(false);
          }
          return;
        }
        setIsPlaying(false);
        if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
          setActivePlaybackClip(null);
        }
        const currentPending = usePlaybackStore.getState().pendingPlayRequest;
        if (clipId && currentPending && currentPending.clipId === clipId) {
          clearPendingPlay(currentPending.requestId);
        }
        setRuntimeError({
          kind: "error",
          title: "Playback Blocked",
          message:
            "Unable to start playback for this clip. Click Retry to reload the media source.",
        });
      }
    },
    [
      clearPendingPlay,
      clipId,
      getActiveMediaElement,
      isAttemptStillValid,
      mediaKind,
      reportTimeUs,
      setActivePlaybackClip,
      trimEndUs,
      trimStartUs,
    ],
  );

  // Fulfill a single pending Play request ONLY once the source is resolved and playable data
  // is ready (`canplay` / `HAVE_FUTURE_DATA` for video/audio, `onLoad` for images), never
  // merely on `loadedmetadata` or plain slot selection.
  const readyForPendingPlay = mediaKind === "image" ? imageLoaded : isPlayableMediaReady;

  useEffect(() => {
    if (!activePendingRequest || !sourceUrl || runtimeError !== null || !readyForPendingPlay) {
      return;
    }

    const store = usePlaybackStore.getState();
    if (
      !isMountedRef.current ||
      !isSelected ||
      store.pendingPlayRequest?.requestId !== activePendingRequest.requestId ||
      (clipId !== null && store.selectedClipId !== null && store.selectedClipId !== clipId)
    ) {
      return;
    }

    clearPendingPlay(activePendingRequest.requestId);
    void startMediaPlayback({
      expectedAssetId: activePendingRequest.assetId,
      expectedSourceUrl: sourceUrl,
      forceApplyTrimStart: true,
    });
  }, [
    activePendingRequest,
    clearPendingPlay,
    clipId,
    isSelected,
    readyForPendingPlay,
    runtimeError,
    sourceUrl,
    startMediaPlayback,
  ]);

  const handleTogglePlay = async () => {
    if (!assignedAsset || assignedAsset.is_missing) {
      return;
    }

    // Pressing Pause/transport while Play is pending cancels the pending Play cleanly.
    if (activePendingRequest) {
      playAttemptSeqRef.current += 1;
      clearPendingPlay(activePendingRequest.requestId);
      return;
    }

    // Clicking Play on an unselected slot selects it AND preserves the user's Play intention.
    if (!isSelected) {
      onSelectSlot?.();
      if (clipId) {
        requestPlayForClip(clipId, assignedAsset.id);
      }
      return;
    }

    if (runtimeError) {
      return;
    }

    if (!sourceUrl) {
      if (resolution.status === "loading" && clipId) {
        requestPlayForClip(clipId, assignedAsset.id);
      }
      return;
    }

    if (mediaKind === "image") {
      if (isPlaying) {
        playAttemptSeqRef.current += 1;
        stopRaf();
        setIsPlaying(false);
        if (clipId && activePlaybackClipId === clipId) {
          setActivePlaybackClip(null);
        }
        return;
      }
      if (!imageLoaded && clipId) {
        requestPlayForClip(clipId, assignedAsset.id);
        return;
      }
      await startMediaPlayback({
        expectedAssetId: assignedAsset.id,
        expectedSourceUrl: sourceUrl,
        forceApplyTrimStart: false,
      });
      return;
    }

    const el = getActiveMediaElement();
    if (!el) {
      return;
    }

    if (isPlaying || !el.paused) {
      playAttemptSeqRef.current += 1;
      el.pause();
      setIsPlaying(false);
      if (clipId && activePlaybackClipId === clipId) {
        setActivePlaybackClip(null);
      }
      return;
    }

    // If neither metadata nor playable data has arrived yet on a freshly mounted element,
    // defer playback cleanly until `canplay` / `HAVE_FUTURE_DATA`.
    if (!hasLoadedMetadata && !isPlayableMediaReady && !hasFutureMediaData(el)) {
      if (clipId) {
        requestPlayForClip(clipId, assignedAsset.id);
      }
      return;
    }

    await startMediaPlayback({
      expectedAssetId: assignedAsset.id,
      expectedSourceUrl: sourceUrl,
      forceApplyTrimStart: false,
    });
  };

  const handleMediaTimeUpdate = (el: HTMLMediaElement) => {
    const rawSec = el.currentTime;
    if (!Number.isFinite(rawSec) || rawSec < 0) {
      return;
    }
    const nextUs = Math.round(rawSec * 1_000_000);
    const decision = evaluatePlaybackTrimBoundsUs(nextUs, trimStartUs, trimEndUs);

    if (decision.action === "pause_at_end") {
      if (!el.paused || isPlaying) {
        pauseActivePlaybackAtUs(decision.targetUs);
      } else {
        reportTimeUs(decision.targetUs);
      }
      return;
    }

    if (decision.action === "seek_to_start") {
      try {
        el.currentTime = decision.targetUs / 1_000_000;
      } catch {
        // Ignore seek errors during transition.
      }
      reportTimeUs(decision.targetUs);
      return;
    }

    reportTimeUs(decision.targetUs);
  };

  const handleLoadedMetadata = (el: HTMLMediaElement) => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      const probedUs = Math.round(el.duration * 1_000_000);
      setLoadedDurationUs(probedUs);
      onSourceDurationDetected?.(probedUs);
    }
    const clampedVol = clampPreviewVolume(volumePercent);
    el.volume = clampedVol;
    el.muted = isMuted || clampedVol === 0;
    if (trimStartUs > 0) {
      try {
        el.currentTime = trimStartUs / 1_000_000;
      } catch {
        // Safe fallback if browser defers initial seek.
      }
    }
    setHasLoadedMetadata(true);
    if (hasFutureMediaData(el)) {
      setIsPlayableMediaReady(true);
    }
    setIsBuffering(false);
  };

  const handleCanPlay = () => {
    setIsBuffering(false);
    setIsPlayableMediaReady(true);
  };

  const handleToggleFullscreen = () => {
    const el = containerRef.current;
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
  };

  const handleRetry = () => {
    setRuntimeError(null);
    setIsPlaying(false);
    setIsBuffering(false);
    resolution.retry();
  };

  const isPlayableReady =
    isSelected &&
    assignedAsset !== null &&
    resolution.status === "ready" &&
    sourceUrl !== null &&
    runtimeError === null;

  const isTerminalNonPlayable =
    assignedAsset === null ||
    assignedAsset.is_missing ||
    resolution.status === "missing" ||
    resolution.status === "replaced" ||
    resolution.status === "unsupported_preview" ||
    resolution.status === "error" ||
    resolution.status === "unavailable" ||
    runtimeError !== null;

  const isPendingPlay = activePendingRequest !== null;
  const showPauseControl = isPlaying || isPendingPlay;
  const isTransportButtonDisabled =
    !isPendingPlay &&
    (isTerminalNonPlayable || (isSelected && !isPlayableReady && resolution.status !== "loading"));

  const isAudioMutedVisual = isMuted || volumePercent <= 0;
  const clampedSeekUs = clampSeekTargetToTrimRangeUs(currentTimeUs, trimStartUs, trimEndUs);
  const seekPercent =
    effectiveDurationUs > 0 ? Math.min(100, (clampedSeekUs / effectiveDurationUs) * 100) : 0;
  const trimRangeStartPercent =
    effectiveDurationUs > 0 ? Math.min(100, (trimStartUs / effectiveDurationUs) * 100) : 0;
  const trimRangeEndPercent =
    effectiveDurationUs > 0
      ? Math.max(trimRangeStartPercent, Math.min(100, (trimEndUs / effectiveDurationUs) * 100))
      : 100;

  const monitorTimecode =
    assignedAsset || fallbackSelectedMedia?.duration_us
      ? `${formatTimecodeUs(clampedSeekUs)} / ${formatTimecodeUs(effectiveDurationUs)}`
      : "0:00 / 0:00";

  return (
    <div
      ref={containerRef}
      aria-label={`Video Rank ${rankNumber} clip monitor`}
      onClick={() => {
        if (!isSelected && onSelectSlot) {
          onSelectSlot();
        }
      }}
      className={[
        "relative mx-auto flex aspect-[16/10] w-full max-w-[300px] flex-col justify-between overflow-hidden rounded-[8px] border bg-[#06080f] shadow-inner transition-colors",
        assignedAsset?.is_missing || resolution.status === "missing" || resolution.status === "replaced"
          ? "border-[var(--track-ranking-border)]"
          : isSelected
            ? "border-[var(--accent-primary-border)]"
            : "border-[var(--border-subtle)]",
      ].join(" ")}
    >
      {/* Main Media Viewport */}
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden bg-[var(--bg-canvas-matte)]">
        {!assignedAsset && !fallbackSelectedMedia ? (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <Clapperboard
              className="h-5 w-5 text-[var(--text-muted)]"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-secondary)]">
              No clip loaded
            </span>
            <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
              Clip info · — × —
            </span>
          </div>
        ) : !assignedAsset && fallbackSelectedMedia ? (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <Clapperboard
              className="h-5 w-5 text-[var(--accent-primary-bright)]"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-secondary)]">
              {fallbackSelectedMedia.display_name}
            </span>
            <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
              {fallbackSelectedMedia.summary}
            </span>
          </div>
        ) : assignedAsset && !isSelected ? (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            {assignedAsset.is_missing ? (
              <AlertTriangle
                className="h-5 w-5 text-[var(--track-ranking)]"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            ) : (
              <MonitorKindIcon kind={assignedAsset.kind} />
            )}
            <span className="max-w-full truncate text-[11.5px] font-medium text-[var(--text-primary)]">
              {assignedAsset.display_name}
            </span>
            {assignedAsset.is_missing ? (
              <Badge tone="ranking">Missing File</Badge>
            ) : (
              <span className="font-mono-code max-w-full truncate text-[10px] text-[var(--text-secondary)]">
                {formatMediaAssetSummary(assignedAsset)}
              </span>
            )}
          </div>
        ) : assignedAsset && resolution.status === "loading" ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center justify-center gap-1.5 px-4 text-center"
          >
            <Loader2
              className="h-5 w-5 animate-spin text-[var(--accent-primary-bright)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
              {assignedAsset.display_name}
            </span>
            <span className="text-[10px] text-[var(--text-secondary)]">Loading media...</span>
          </div>
        ) : assignedAsset && resolution.status === "missing" ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <AlertTriangle
              className="h-5 w-5 text-[var(--track-ranking)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
              {assignedAsset.display_name}
            </span>
            <Badge tone="ranking">Missing File</Badge>
            <span className="line-clamp-2 text-[9.5px] leading-tight text-[var(--text-secondary)]">
              {resolution.errorMessage ?? "Original file is missing on disk. Relink to restore."}
            </span>
          </div>
        ) : assignedAsset && resolution.status === "replaced" ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-1 px-3 text-center">
            <AlertTriangle
              className="h-4 w-4 text-[var(--track-ranking)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
              {assignedAsset.display_name}
            </span>
            <Badge tone="ranking">File Changed</Badge>
            <span className="line-clamp-2 text-[9.5px] leading-tight text-[var(--text-secondary)]">
              {resolution.errorMessage ?? "File changed on disk since import."}
            </span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                handleRetry();
              }}
              className="mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <RotateCw className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : assignedAsset &&
          (resolution.status === "unsupported_preview" || runtimeError?.kind === "unsupported") ? (
          <div role="status" className="flex flex-col items-center justify-center gap-1 px-3 text-center">
            <Film
              className="h-4 w-4 text-[var(--track-ranking)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
              {assignedAsset.display_name}
            </span>
            <Badge tone="ranking">Preview Unsupported</Badge>
            <span className="line-clamp-3 text-[9.5px] leading-tight text-[var(--text-secondary)]">
              {runtimeError?.message ??
                resolution.errorMessage ??
                "This container or codec cannot be previewed natively in macOS WKWebView. Metadata is saved and FFmpeg export remains supported."}
            </span>
          </div>
        ) : assignedAsset &&
          (resolution.status === "error" ||
            resolution.status === "unavailable" ||
            runtimeError?.kind === "error") ? (
          <div role="alert" className="flex flex-col items-center justify-center gap-1 px-3 text-center">
            <AlertTriangle
              className="h-4 w-4 text-[var(--status-danger)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
              {assignedAsset.display_name}
            </span>
            <span className="line-clamp-2 text-[9.5px] leading-tight text-[var(--text-secondary)]">
              {runtimeError?.message ??
                resolution.errorMessage ??
                "Unable to play local media."}
            </span>
            {resolution.status !== "unavailable" ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  handleRetry();
                }}
                className="mt-0.5 inline-flex cursor-pointer items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RotateCw className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            ) : null}
          </div>
        ) : assignedAsset && sourceUrl ? (
          <>
            {assignedAsset.kind === "video" ? (
              <video
                ref={videoRef}
                src={sourceUrl}
                playsInline
                preload={isPendingPlay ? "auto" : "metadata"}
                aria-label={`Video Rank ${rankNumber} video player`}
                className="h-full w-full bg-black object-contain"
                onLoadedMetadata={(event) => handleLoadedMetadata(event.currentTarget)}
                onLoadedData={() => setIsBuffering(false)}
                onCanPlay={handleCanPlay}
                onWaiting={() => setIsBuffering(true)}
                onPlaying={() => {
                  setIsPlaying(true);
                  setIsBuffering(false);
                }}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={(event) => handleMediaTimeUpdate(event.currentTarget)}
                onEnded={() => {
                  setIsPlaying(false);
                  if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
                    setActivePlaybackClip(null);
                  }
                }}
                onError={(event) => {
                  setIsPlaying(false);
                  setIsBuffering(false);
                  setRuntimeError(
                    classifyHtmlMediaError(event.currentTarget.error, resolvedSource?.format),
                  );
                }}
              />
            ) : assignedAsset.kind === "image" ? (
              <>
                <img
                  src={sourceUrl}
                  alt={assignedAsset.display_name}
                  className="h-full w-full bg-black object-contain"
                  onLoad={() => setImageLoaded(true)}
                  onError={() =>
                    setRuntimeError({
                      kind: "error",
                      title: "Image Load Failed",
                      message:
                        "Image could not be loaded from local storage. Click Retry to reload.",
                    })
                  }
                />
                {!imageLoaded ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50">
                    <Loader2
                      className="h-4 w-4 animate-spin text-[var(--accent-primary-bright)]"
                      aria-hidden="true"
                    />
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
                <MonitorKindIcon kind="audio" />
                <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
                  {assignedAsset.display_name}
                </span>
                <span className="font-mono-code max-w-full truncate text-[9.5px] text-[var(--text-secondary)]">
                  {formatMediaAssetSummary(assignedAsset)}
                </span>
                <audio
                  ref={audioRef}
                  src={sourceUrl}
                  preload={isPendingPlay ? "auto" : "metadata"}
                  aria-label={`Video Rank ${rankNumber} audio player`}
                  onLoadedMetadata={(event) => handleLoadedMetadata(event.currentTarget)}
                  onCanPlay={handleCanPlay}
                  onWaiting={() => setIsBuffering(true)}
                  onPlaying={() => {
                    setIsPlaying(true);
                    setIsBuffering(false);
                  }}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={(event) => handleMediaTimeUpdate(event.currentTarget)}
                  onEnded={() => {
                    setIsPlaying(false);
                    if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
                      setActivePlaybackClip(null);
                    }
                  }}
                  onError={(event) => {
                    setIsPlaying(false);
                    setIsBuffering(false);
                    setRuntimeError(
                      classifyHtmlMediaError(event.currentTarget.error, resolvedSource?.format),
                    );
                  }}
                />
              </div>
            )}

            {/* Subtle top filename chip so clip identity remains scannable */}
            <div className="pointer-events-none absolute top-1.5 right-2 left-2 flex items-center justify-between gap-1.5">
              <span className="max-w-[78%] truncate rounded bg-black/60 px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-primary)] backdrop-blur-xs">
                {assignedAsset.display_name}
              </span>
            </div>

            {isBuffering ? (
              <div
                role="status"
                aria-label="Buffering"
                className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35"
              >
                <Loader2
                  className="h-5 w-5 animate-spin text-white"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Embedded Bottom Transport Bar matching Screenshot 5 */}
      <div className="shrink-0 bg-black/75 px-2.5 pt-1.5 pb-1.5 text-[var(--text-secondary)]">
        {/* Interactive Full-Duration Seek Bar (clamped to active trim range) */}
        <div className="relative mb-1 flex h-2.5 items-center">
          <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/15">
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 rounded-full bg-white/30"
              style={{
                left: `${trimRangeStartPercent}%`,
                width: `${Math.max(0, trimRangeEndPercent - trimRangeStartPercent)}%`,
              }}
            />
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 rounded-full bg-[var(--accent-primary-bright)]"
              style={{
                left: `${trimRangeStartPercent}%`,
                width: `${Math.max(0, seekPercent - trimRangeStartPercent)}%`,
              }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, effectiveDurationUs)}
            step={50_000}
            value={clampedSeekUs}
            disabled={!isPlayableReady || effectiveDurationUs <= 0}
            aria-label={`Seek Video Rank ${rankNumber}`}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => seekToUs(Number(event.target.value))}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isTransportButtonDisabled}
              aria-label={
                showPauseControl
                  ? `Pause Video Rank ${rankNumber}`
                  : `Play Video Rank ${rankNumber}`
              }
              onClick={(event) => {
                event.stopPropagation();
                void handleTogglePlay();
              }}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-primary)] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {showPauseControl ? (
                <Pause className="h-3 w-3 fill-current" strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3 fill-current" strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>

            <span
              data-testid={`clip-monitor-timecode-${rankNumber}`}
              className="font-mono-code text-[10px] text-[var(--text-primary)]"
            >
              {monitorTimecode}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!isPlayableReady || mediaKind === "image"}
              aria-label={
                isAudioMutedVisual
                  ? `Unmute Video Rank ${rankNumber}`
                  : `Mute Video Rank ${rankNumber}`
              }
              aria-pressed={isAudioMutedVisual}
              onClick={(event) => {
                event.stopPropagation();
                if (onToggleMute) {
                  onToggleMute();
                } else {
                  setLocalIsMuted((prev) => !prev);
                }
              }}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-white/10 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isAudioMutedVisual ? (
                <VolumeX className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Volume2 className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              disabled={!isPlayableReady}
              aria-label={`Fullscreen Video Rank ${rankNumber}`}
              onClick={(event) => {
                event.stopPropagation();
                handleToggleFullscreen();
              }}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] transition-colors hover:bg-white/10 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Maximize className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
