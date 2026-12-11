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
import { usePlaybackStore } from "../../stores/playbackStore";
import type { ClipSelectedMedia } from "./ClipImportSection";
import { useMediaPlaybackSource } from "./useMediaPlaybackSource";

const DEFAULT_IMAGE_DURATION_US = 3_000_000;
const TRIM_END_EPSILON_US = 50_000;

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
  /** Slot volume percentage (0–200 persisted; preview audio clamped cleanly to 0–100%) */
  volumePercent: number;
  onSelectSlot?: () => void;
  onPlayheadChange?: (currentTimeUs: number) => void;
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
  onSelectSlot,
  onPlayheadChange,
  seekHandlerRef,
}: ClipMonitorPlayerProps) {
  const activePlaybackClipId = usePlaybackStore((s) => s.activePlaybackClipId);
  const setActivePlaybackClip = usePlaybackStore((s) => s.setActivePlaybackClip);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastImageFrameTimeRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTimeUs, setCurrentTimeUs] = useState<number>(() => Math.max(0, startUs));
  const [loadedDurationUs, setLoadedDurationUs] = useState<number | null>(null);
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

  const effectiveDurationUs = (() => {
    if (!assignedAsset) {
      return fallbackSelectedMedia?.duration_us ?? 0;
    }
    if (assignedAsset.kind === "image") {
      return Math.max(endUs, DEFAULT_IMAGE_DURATION_US);
    }
    if (loadedDurationUs !== null && loadedDurationUs > 0) {
      return loadedDurationUs;
    }
    if (assignedAsset.duration_us !== null && assignedAsset.duration_us > 0) {
      return assignedAsset.duration_us;
    }
    return Math.max(0, endUs);
  })();

  const trimStartUs = Math.max(0, Math.min(startUs, effectiveDurationUs));
  const trimEndUs =
    endUs > trimStartUs ? Math.min(endUs, effectiveDurationUs || endUs) : effectiveDurationUs;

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
      setCurrentTimeUs(clamped);
      onPlayheadChange?.(clamped);
    },
    [onPlayheadChange],
  );

  // Cleanup active media element decoders & buffers whenever source URL changes,
  // slot becomes unselected, or component unmounts.
  useEffect(() => {
    setIsPlaying(false);
    setIsBuffering(false);
    setLoadedDurationUs(null);
    setRuntimeError(null);
    setImageLoaded(false);
    reportTimeUs(trimStartUs);

    const videoEl = videoRef.current;
    const audioEl = audioRef.current;

    return () => {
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
          onPlayheadChange?.(targetEndUs);
          return targetEndUs;
        }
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
      const maxUs = effectiveDurationUs;
      const clampedUs = Math.max(0, Math.min(maxUs, Math.round(targetUs)));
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
    [effectiveDurationUs, getActiveMediaElement, reportTimeUs, sourceUrl],
  );

  // Expose seek callback to parent RankingClipCard so clicking the trimming timeline seeks cleanly.
  useEffect(() => {
    if (!seekHandlerRef) {
      return;
    }
    seekHandlerRef.current = isSelected && sourceUrl ? seekToUs : null;
    return () => {
      seekHandlerRef.current = null;
    };
  }, [isSelected, seekHandlerRef, seekToUs, sourceUrl]);

  // Keep playhead within updated trim bounds when user edits Start at / End at while paused.
  useEffect(() => {
    if (isPlaying || !sourceUrl) {
      return;
    }
    if (currentTimeUs < trimStartUs) {
      seekToUs(trimStartUs);
    } else if (trimEndUs > trimStartUs && currentTimeUs > trimEndUs) {
      seekToUs(trimEndUs);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimStartUs, trimEndUs]);

  const handleTogglePlay = async () => {
    if (!assignedAsset) {
      return;
    }
    if (!isSelected) {
      onSelectSlot?.();
      return;
    }
    if (!sourceUrl || runtimeError) {
      return;
    }

    if (mediaKind === "image") {
      if (isPlaying) {
        stopRaf();
        setIsPlaying(false);
        if (clipId && activePlaybackClipId === clipId) {
          setActivePlaybackClip(null);
        }
        return;
      }
      const targetEndUs = trimEndUs > trimStartUs ? trimEndUs : DEFAULT_IMAGE_DURATION_US;
      if (currentTimeUs < trimStartUs || currentTimeUs >= targetEndUs - TRIM_END_EPSILON_US) {
        reportTimeUs(trimStartUs);
      }
      if (clipId) {
        setActivePlaybackClip(clipId);
      }
      setIsPlaying(true);
      return;
    }

    const el = getActiveMediaElement();
    if (!el) {
      return;
    }

    if (isPlaying || !el.paused) {
      el.pause();
      setIsPlaying(false);
      if (clipId && activePlaybackClipId === clipId) {
        setActivePlaybackClip(null);
      }
      return;
    }

    const restartAtStart =
      currentTimeUs < trimStartUs ||
      (trimEndUs > trimStartUs && currentTimeUs >= trimEndUs - TRIM_END_EPSILON_US);
    if (restartAtStart) {
      seekToUs(trimStartUs);
    }

    if (clipId) {
      setActivePlaybackClip(clipId);
    }

    try {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === "function") {
        await playPromise;
      }
      setIsPlaying(true);
      setRuntimeError(null);
    } catch {
      setIsPlaying(false);
      if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
        setActivePlaybackClip(null);
      }
      setRuntimeError({
        kind: "error",
        title: "Playback Blocked",
        message: "Unable to start playback for this clip. Click Retry to reload the media source.",
      });
    }
  };

  const handleMediaTimeUpdate = (el: HTMLMediaElement) => {
    const rawSec = el.currentTime;
    if (!Number.isFinite(rawSec) || rawSec < 0) {
      return;
    }
    const nextUs = Math.round(rawSec * 1_000_000);
    if (trimEndUs > trimStartUs && nextUs >= trimEndUs && !el.paused) {
      el.pause();
      try {
        el.currentTime = trimEndUs / 1_000_000;
      } catch {
        // Ignore seek errors during pause.
      }
      setIsPlaying(false);
      if (clipId && usePlaybackStore.getState().activePlaybackClipId === clipId) {
        setActivePlaybackClip(null);
      }
      reportTimeUs(trimEndUs);
      return;
    }
    reportTimeUs(nextUs);
  };

  const handleLoadedMetadata = (el: HTMLMediaElement) => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setLoadedDurationUs(Math.round(el.duration * 1_000_000));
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
    setIsBuffering(false);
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

  const isAudioMutedVisual = isMuted || volumePercent <= 0;
  const clampedSeekUs = Math.max(0, Math.min(effectiveDurationUs, currentTimeUs));
  const seekPercent =
    effectiveDurationUs > 0 ? Math.min(100, (clampedSeekUs / effectiveDurationUs) * 100) : 0;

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
                preload="metadata"
                aria-label={`Video Rank ${rankNumber} video player`}
                className="h-full w-full bg-black object-contain"
                onLoadedMetadata={(event) => handleLoadedMetadata(event.currentTarget)}
                onLoadedData={() => setIsBuffering(false)}
                onCanPlay={() => setIsBuffering(false)}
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
                  preload="metadata"
                  aria-label={`Video Rank ${rankNumber} audio player`}
                  onLoadedMetadata={(event) => handleLoadedMetadata(event.currentTarget)}
                  onCanPlay={() => setIsBuffering(false)}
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
              {volumePercent > 100 ? (
                <span
                  title="Preview audio is capped at 100% natively; full gain is preserved for export"
                  className="font-mono-code rounded bg-black/65 px-1.5 py-0.5 text-[9px] text-[var(--track-ranking)]"
                >
                  100% max
                </span>
              ) : null}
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
        {/* Interactive Seek Bar */}
        <div className="relative mb-1 flex h-2.5 items-center">
          <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-[var(--accent-primary-bright)]"
              style={{ width: `${seekPercent}%` }}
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
              disabled={!assignedAsset || (isSelected && !isPlayableReady)}
              aria-label={
                isPlaying
                  ? `Pause Video Rank ${rankNumber}`
                  : `Play Video Rank ${rankNumber}`
              }
              onClick={(event) => {
                event.stopPropagation();
                void handleTogglePlay();
              }}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-primary)] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isPlaying ? (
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
                setIsMuted((prev) => !prev);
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
