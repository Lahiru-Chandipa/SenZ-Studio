import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import {
  computeBackgroundDrawRect,
  scaleBlurSigmaForPreview,
  type ResolvedCanvasBackground,
} from "../../lib/composition/rankingComposition";
import type { MediaAsset } from "../../lib/schemas/media";
import type { ResolvedPlaybackStateKind } from "./useMediaPlaybackSource";

const MAX_BLUR_CANVAS_LONG_SIDE = 240;
const BLUR_EDGE_OVERSCAN_SCALE = 1.12;

export interface BlurredCanvasBackingSize {
  width: number;
  height: number;
}

/**
 * Computes a lightweight, aspect-matched internal backing resolution for the blurred
 * background `<canvas>` (long side <= `maxLongSide`, default `240px`).
 *
 * Because the canvas is blurred via GPU CSS `filter: blur(...)`, a small backing buffer
 * (`~135x240` for 9:16 = ~130 KB RGBA) is visually indistinguishable from full 1080x1920
 * while keeping per-frame `drawImage` cost negligible and avoiding GPU texture bloat.
 */
export function computeBlurredCanvasBackingSize(
  canvasWidth: number,
  canvasHeight: number,
  maxLongSide: number = MAX_BLUR_CANVAS_LONG_SIDE,
): BlurredCanvasBackingSize {
  const safeW = Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : 1080;
  const safeH = Number.isFinite(canvasHeight) && canvasHeight > 0 ? canvasHeight : 1920;
  const safeMax = Math.max(64, Math.round(maxLongSide));

  if (safeW >= safeH) {
    const width = safeMax;
    const height = Math.max(32, Math.round((safeH / safeW) * safeMax));
    return { width, height };
  }

  const height = safeMax;
  const width = Math.max(32, Math.round((safeW / safeH) * safeMax));
  return { width, height };
}

export interface BlurredCanvasBackgroundProps {
  canvasWidth: number;
  canvasHeight: number;
  background: ResolvedCanvasBackground;
  isCompletelyEmpty: boolean;
  activeClipId: string | null;
  segmentTransitionNonce?: number;
  mediaKind: MediaAsset["kind"] | null;
  sourceUrl: string | null;
  resolutionStatus: ResolvedPlaybackStateKind;
  hasRuntimeError: boolean;
  isPlaying: boolean;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  stageContainerRef: MutableRefObject<HTMLDivElement | null>;
}

/**
 * Reusable single-decoder Canvas Background renderer (Layer 2 of `RankingPreviewStage`).
 *
 * Rendering & performance invariants:
 * - Supports `blurred`, `solid`, and `original` modes driven strictly by Stage 2D-5A's
 *   `ResolvedCanvasBackground` model.
 * - **Never creates a second `<video>` element or second media decoder**: in `blurred` mode
 *   for videos, mirrors frames from the active `videoRef` into a small aspect-matched `<canvas>`
 *   using `computeBackgroundDrawRect` + GPU-composited CSS `filter: blur(...)` with `scale(1.12)`
 *   overscan to eliminate edge halo artifacts.
 * - Uses `requestVideoFrameCallback` when available during active playback (falling back to
 *   `requestAnimationFrame`), and stops immediately on pause, source/clip change, or unmount.
 * - Clears the `<canvas>` synchronously whenever the clip, source, or readiness changes so
 *   stale frames from a previous clip can never appear.
 * - For still images, reuses the exact same `sourceUrl` via WebKit's shared decoded image cache
 *   with zero animation loop.
 */
export const BlurredCanvasBackground = memo(function BlurredCanvasBackground({
  canvasWidth,
  canvasHeight,
  background,
  isCompletelyEmpty,
  activeClipId,
  segmentTransitionNonce = 0,
  mediaKind,
  sourceUrl,
  resolutionStatus,
  hasRuntimeError,
  isPlaying,
  videoRef,
  stageContainerRef,
}: BlurredCanvasBackgroundProps) {
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mountedCanvasElRef = useRef<HTMLCanvasElement | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const [stageWidthPx, setStageWidthPx] = useState<number>(320);

  const backingSize = useMemo(
    () => computeBlurredCanvasBackingSize(canvasWidth, canvasHeight),
    [canvasWidth, canvasHeight],
  );

  // Track rendered stage width to calibrate preview CSS blur proportionally to canonical canvas sigma
  useEffect(() => {
    const stageEl = stageContainerRef.current;
    if (!stageEl) {
      return;
    }

    const measure = () => {
      const rectWidth = stageEl.getBoundingClientRect().width;
      if (Number.isFinite(rectWidth) && rectWidth > 0) {
        setStageWidthPx(rectWidth);
      }
    };
    measure();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entryWidth = entries[0]?.contentRect.width;
      if (entryWidth && Number.isFinite(entryWidth) && entryWidth > 0) {
        setStageWidthPx(entryWidth);
      }
    });
    observer.observe(stageEl);

    return () => {
      observer.disconnect();
    };
  }, [stageContainerRef]);

  const isPlayableBlurredSource =
    background.mode === "blurred" &&
    !isCompletelyEmpty &&
    resolutionStatus === "ready" &&
    sourceUrl !== null &&
    !hasRuntimeError;

  const showVideoCanvas = isPlayableBlurredSource && mediaKind === "video";
  const showImageBackdrop = isPlayableBlurredSource && mediaKind === "image";

  const previewBlurPx = useMemo(
    () =>
      background.mode === "blurred"
        ? scaleBlurSigmaForPreview(background.canonicalBlurSigmaPx, stageWidthPx, canvasWidth)
        : 0,
    [background.canonicalBlurSigmaPx, background.mode, canvasWidth, stageWidthPx],
  );

  // Mirror active `<video>` frames into the downscaled background `<canvas>` with strict lifecycle cleanup
  useEffect(() => {
    const canvasEl = bgCanvasRef.current;
    if (canvasEl) {
      mountedCanvasElRef.current = canvasEl;
    }
    if (!showVideoCanvas || !canvasEl) {
      if (canvasEl) {
        const ctx = canvasEl.getContext("2d");
        ctx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
      }
      return;
    }

    const ctx = canvasEl.getContext("2d");
    if (!ctx) {
      return;
    }

    // Immediately clear any previous segment's pixels so stale frames never appear across cuts
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

    let cancelled = false;
    let rafId: number | null = null;
    let vfcId: number | null = null;

    const drawCurrentVideoFrame = () => {
      if (cancelled) {
        return;
      }
      const video = videoRef.current;
      if (!video) {
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        return;
      }

      // Guard against stale frames if the `<video>` element has not yet switched to `sourceUrl`
      const currentAttrSrc = video.getAttribute("src");
      if (currentAttrSrc !== sourceUrl && video.currentSrc !== sourceUrl) {
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        return;
      }

      const haveCurrentData =
        typeof HTMLMediaElement !== "undefined" &&
        typeof HTMLMediaElement.HAVE_CURRENT_DATA === "number"
          ? HTMLMediaElement.HAVE_CURRENT_DATA
          : 2;

      if (
        video.readyState < haveCurrentData ||
        video.videoWidth <= 0 ||
        video.videoHeight <= 0
      ) {
        return;
      }

      const drawRect = computeBackgroundDrawRect(
        video.videoWidth,
        video.videoHeight,
        canvasEl.width,
        canvasEl.height,
        background.fillMode,
      );
      if (!drawRect) {
        return;
      }

      try {
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        ctx.drawImage(
          video,
          drawRect.sx,
          drawRect.sy,
          drawRect.sw,
          drawRect.sh,
          drawRect.dx,
          drawRect.dy,
          drawRect.dw,
          drawRect.dh,
        );
      } catch {
        // Safe guard if video frame is temporarily unavailable during seek or teardown.
      }
    };

    const stopScheduledLoop = () => {
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      const video = videoRef.current;
      if (vfcId !== null && video && typeof video.cancelVideoFrameCallback === "function") {
        try {
          video.cancelVideoFrameCallback(vfcId);
        } catch {
          // Safe guard during element teardown.
        }
        vfcId = null;
      }
    };

    const scheduleNextFrame = () => {
      if (cancelled || !isPlayingRef.current || rafId !== null || vfcId !== null) {
        return;
      }
      const video = videoRef.current;
      if (video && typeof video.requestVideoFrameCallback === "function") {
        vfcId = video.requestVideoFrameCallback(() => {
          vfcId = null;
          drawCurrentVideoFrame();
          scheduleNextFrame();
        });
        return;
      }
      if (typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          drawCurrentVideoFrame();
          scheduleNextFrame();
        });
      }
    };

    // Paint initial frame immediately if the active `<video>` already has decoded data
    drawCurrentVideoFrame();

    const videoEl = videoRef.current;
    // When switching from Solid -> Blurred while paused on a video loaded with `preload="metadata"`,
    // gently nudge `currentTime` at HAVE_METADATA (1) so macOS WKWebView decodes Frame 0 without `.load()`.
    if (
      videoEl &&
      !isPlayingRef.current &&
      videoEl.readyState === 1 &&
      Number.isFinite(videoEl.currentTime)
    ) {
      try {
        videoEl.currentTime = videoEl.currentTime;
      } catch {
        // Ignore unready seek.
      }
    }

    if (isPlayingRef.current) {
      scheduleNextFrame();
    }

    // Listen to media frame/transition events so clip cuts, seeks, and paused decodes always refresh
    const handleSingleFrameUpdate = () => {
      drawCurrentVideoFrame();
      if (isPlayingRef.current && videoEl && !videoEl.paused) {
        scheduleNextFrame();
      }
    };
    const handleVideoPlaying = () => {
      drawCurrentVideoFrame();
      if (isPlayingRef.current) {
        scheduleNextFrame();
      }
    };
    const handleVideoPause = () => {
      // Only stop the frame loop on a real user pause — never let WebKit's transient `pause`
      // event during a `src` transition strand the next clip's background!
      if (!isPlayingRef.current) {
        stopScheduledLoop();
      }
      drawCurrentVideoFrame();
    };
    const handleVideoEmptied = () => {
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    };

    if (videoEl) {
      videoEl.addEventListener("loadedmetadata", handleSingleFrameUpdate);
      videoEl.addEventListener("loadeddata", handleSingleFrameUpdate);
      videoEl.addEventListener("canplay", handleSingleFrameUpdate);
      videoEl.addEventListener("seeked", handleSingleFrameUpdate);
      videoEl.addEventListener("timeupdate", handleSingleFrameUpdate);
      videoEl.addEventListener("ended", handleSingleFrameUpdate);
      videoEl.addEventListener("playing", handleVideoPlaying);
      videoEl.addEventListener("pause", handleVideoPause);
      videoEl.addEventListener("emptied", handleVideoEmptied);
    }

    return () => {
      cancelled = true;
      stopScheduledLoop();
      if (videoEl) {
        videoEl.removeEventListener("loadedmetadata", handleSingleFrameUpdate);
        videoEl.removeEventListener("loadeddata", handleSingleFrameUpdate);
        videoEl.removeEventListener("canplay", handleSingleFrameUpdate);
        videoEl.removeEventListener("seeked", handleSingleFrameUpdate);
        videoEl.removeEventListener("timeupdate", handleSingleFrameUpdate);
        videoEl.removeEventListener("ended", handleSingleFrameUpdate);
        videoEl.removeEventListener("playing", handleVideoPlaying);
        videoEl.removeEventListener("pause", handleVideoPause);
        videoEl.removeEventListener("emptied", handleVideoEmptied);
      }
    };
  }, [
    activeClipId,
    background.fillMode,
    backingSize.height,
    backingSize.width,
    isPlaying,
    segmentTransitionNonce,
    showVideoCanvas,
    sourceUrl,
    videoRef,
  ]);

  // Deterministically release canvas backing store on unmount (safe across React 19 ref nulling)
  useEffect(() => {
    return () => {
      const canvasEl = mountedCanvasElRef.current ?? bgCanvasRef.current;
      mountedCanvasElRef.current = null;
      if (canvasEl) {
        const ctx = canvasEl.getContext("2d");
        ctx?.clearRect(0, 0, canvasEl.width, canvasEl.height);
        canvasEl.width = 0;
        canvasEl.height = 0;
      }
    };
  }, []);

  const baseFillColor =
    background.mode === "original" ? "#000000" : background.solidColor;

  const imageObjectFitClass =
    background.fillMode === "contain"
      ? "object-contain"
      : background.fillMode === "stretch"
        ? "object-fill"
        : "object-cover";

  const blurFilterStyle = previewBlurPx > 0 ? `blur(${previewBlurPx}px)` : undefined;
  const overscanTransform =
    previewBlurPx > 0 ? `scale(${BLUR_EDGE_OVERSCAN_SCALE})` : undefined;

  return (
    <div
      data-testid="preview-canvas-background"
      data-bg-mode={background.mode}
      data-bg-fill-mode={background.fillMode}
      data-bg-blur-intensity={background.blurIntensity}
      data-bg-blur-px={previewBlurPx}
      data-bg-color={baseFillColor}
      aria-hidden="true"
      style={{ backgroundColor: baseFillColor }}
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      {showVideoCanvas ? (
        <canvas
          ref={bgCanvasRef}
          data-testid="preview-blurred-bg-canvas"
          data-clip-id={activeClipId ?? undefined}
          width={backingSize.width}
          height={backingSize.height}
          style={{
            filter: blurFilterStyle,
            WebkitFilter: blurFilterStyle,
            transform: overscanTransform,
            transformOrigin: "center center",
            willChange: "transform",
          }}
          className="h-full w-full"
        />
      ) : null}

      {showImageBackdrop && sourceUrl ? (
        <img
          key={sourceUrl}
          src={sourceUrl}
          alt=""
          data-testid="preview-blurred-bg-image"
          data-clip-id={activeClipId ?? undefined}
          style={{
            filter: blurFilterStyle,
            WebkitFilter: blurFilterStyle,
            transform: overscanTransform,
            transformOrigin: "center center",
            willChange: "transform",
          }}
          className={`h-full w-full ${imageObjectFitClass}`}
        />
      ) : null}
    </div>
  );
});
