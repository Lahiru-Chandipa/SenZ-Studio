import { useMemo, type MutableRefObject, type ReactNode } from "react";
import {
  AlertTriangle,
  Clapperboard,
  Film,
  Loader2,
  Music,
  RotateCw,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import {
  buildTextStrokeShadow,
  resolveRankingFrameComposition,
} from "../../lib/composition/rankingComposition";
import type {
  RankingPreviewSegment,
  RankingPreviewSequence,
} from "../../lib/composition/rankingPreviewSequence";
import { formatMediaAssetSummary } from "../../lib/schemas/media";
import { formatAspectLabel } from "../../lib/schemas/project";
import type { RankingHeaderStyle } from "../../lib/schemas/ranking";
import type { MediaRuntimeError } from "./mediaPlaybackHelpers";
import type { ResolvedPlaybackStateKind } from "./useMediaPlaybackSource";
import type { RankingPreviewMediaHandlers } from "./useRankingPreviewPlayer";

export interface RankingPreviewStageProps {
  width: number;
  height: number;
  fpsLabel: string;
  backgroundColor: string;
  videoHeightPercent: number;
  rankingTitle: string;
  headerStyle?: Partial<RankingHeaderStyle> | null;
  sequence: RankingPreviewSequence;
  activeSegment: RankingPreviewSegment | null;
  isPlaying: boolean;
  isBuffering: boolean;
  resolutionStatus: ResolvedPlaybackStateKind;
  sourceUrl: string | null;
  runtimeError: MediaRuntimeError | null;
  resolutionErrorMessage: string | null;
  imageLoaded: boolean;
  skippedNotice: string | null;
  stageContainerRef: MutableRefObject<HTMLDivElement | null>;
  videoRef: MutableRefObject<HTMLVideoElement | null>;
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  mediaHandlers: RankingPreviewMediaHandlers;
  onRetry: () => void;
  /** Embedded bottom transport bar overlaid on the full-bleed canvas frame. */
  children?: ReactNode;
}

/**
 * Full-canvas aspect-locked Main Ranking Preview stage driven by the shared pure
 * composition resolver (`rankingComposition.ts`):
 * - Bottom transport bar overlays the stage cleanly (`absolute`), never reducing canvas height.
 * - Video viewport calculates `height` & symmetric `top` against 100% of the true project canvas,
 *   preserving `object-contain` and original source aspect ratio.
 * - Configurable Ranking Header Bar renders independently without modifying video geometry
 *   and never displays the project name.
 * - All assigned ranking numbers remain persistently visible with identical styling across every
 *   segment (zero active-rank highlighting, scaling, dimming, or color changes).
 * - Only the active segment's clip label renders.
 */
export function RankingPreviewStage({
  width,
  height,
  fpsLabel,
  backgroundColor,
  videoHeightPercent,
  rankingTitle,
  headerStyle = null,
  sequence,
  activeSegment,
  isPlaying,
  isBuffering,
  resolutionStatus,
  sourceUrl,
  runtimeError,
  resolutionErrorMessage,
  imageLoaded,
  skippedNotice,
  stageContainerRef,
  videoRef,
  audioRef,
  mediaHandlers,
  onRetry,
  children,
}: RankingPreviewStageProps) {
  const composition = useMemo(
    () =>
      resolveRankingFrameComposition({
        canvas: { width, height },
        backgroundColor,
        videoHeightPercent,
        rankingTitle,
        headerStyle,
        slots: sequence.compositionSlots,
        activeClip: activeSegment
          ? {
              clipId: activeSegment.clipId,
              rankNumber: activeSegment.rankNumber,
              titleText: activeSegment.titleText,
              properties: activeSegment.properties,
            }
          : null,
      }),
    [
      activeSegment,
      backgroundColor,
      headerStyle,
      height,
      rankingTitle,
      sequence.compositionSlots,
      videoHeightPercent,
      width,
    ],
  );

  const { canvas, videoViewport, headerBar, rankNumbers, activeClipLabel } = composition;
  const isCompletelyEmpty = sequence.assignedSlotCount === 0;
  const hasOnlyUnplayableAssigned =
    sequence.assignedSlotCount > 0 && sequence.segments.length === 0;
  const hasAnyMissingAssigned = sequence.skippedSlots.some((slot) => slot.reason === "missing");
  const isHorizontalOrSquare = canvas.width >= canvas.height;

  const headerFontScalePx = Math.max(12, Math.min(34, Math.round(headerBar.fontSizePx * 0.62)));
  const clipLabelFontScalePx = Math.max(
    11,
    Math.min(32, Math.round(activeClipLabel.fontSizePx * 0.62)),
  );

  return (
    <div
      ref={stageContainerRef}
      data-testid="main-ranking-preview-stage"
      data-aspect-ratio={`${canvas.width}:${canvas.height}`}
      style={{
        aspectRatio: `${canvas.width} / ${canvas.height}`,
        backgroundColor:
          isCompletelyEmpty && !headerBar.visible
            ? "var(--bg-preview-frame)"
            : composition.backgroundColor,
      }}
      className={[
        "relative max-h-[720px] max-w-full overflow-hidden rounded-[14px] border border-[var(--border-strong)] shadow-2xl",
        isHorizontalOrSquare ? "w-full" : "h-full",
      ].join(" ")}
    >
      {/* Full-Bleed Canvas Layer (100% of true project canvas height—never reduced by transport bar) */}
      <div
        data-testid="preview-full-canvas"
        className="absolute inset-0 overflow-hidden"
      >
        {isCompletelyEmpty ? (
          /* Honest Empty State preserving existing navigation & empty-preview contracts */
          <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-white/12 bg-black/25">
              <Clapperboard
                className="h-5 w-5 text-[var(--text-secondary)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
            </div>
            <p className="mt-3.5 text-[13px] font-semibold text-[var(--text-primary)]">
              Preview Empty
            </p>
            <p className="mt-1 text-[11.5px] leading-4 text-[var(--text-secondary)]">
              Import local clips to preview your ranking video and overlays here.
            </p>
            <span className="font-mono-code mt-3.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[10px] text-[var(--text-secondary)]">
              {formatAspectLabel(canvas.width, canvas.height)} · {canvas.width} × {canvas.height} ·{" "}
              {fpsLabel}
            </span>
          </div>
        ) : hasOnlyUnplayableAssigned ? (
          <div
            role="alert"
            className="relative z-10 flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center"
          >
            <AlertTriangle
              className="h-6 w-6 text-[var(--track-ranking)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <p className="text-[13px] font-semibold text-[var(--text-primary)]">
              {hasAnyMissingAssigned ? "Missing Media" : "No Playable Clips"}
            </p>
            <p className="text-[11.5px] leading-4 text-[var(--text-secondary)]">
              {hasAnyMissingAssigned
                ? "Assigned media files are missing from disk. Relink them in Project Media to preview."
                : "Assigned clips have zero playable trim duration. Adjust Start at and End at to preview."}
            </p>
          </div>
        ) : activeSegment ? (
          <>
            {/* Positioned Video Viewport (symmetric top/bottom against full canvas; strict object-contain) */}
            <div
              data-testid="preview-media-viewport"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: `${videoViewport.topPercent}%`,
                height: `${videoViewport.heightPercent}%`,
                transform:
                  videoViewport.translateXPercent !== 0 || videoViewport.translateYPercent !== 0
                    ? `translate(${videoViewport.translateXPercent}%, ${videoViewport.translateYPercent}%)`
                    : undefined,
              }}
              className="flex items-center justify-center overflow-hidden"
            >
              {resolutionStatus === "loading" ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col items-center justify-center gap-2 px-5 text-center"
                >
                  <Loader2
                    className="h-6 w-6 animate-spin text-[var(--accent-primary-bright)]"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <span className="max-w-full truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {activeSegment.asset.display_name}
                  </span>
                  <span className="text-[10.5px] text-[var(--text-secondary)]">
                    Loading preview...
                  </span>
                </div>
              ) : resolutionStatus === "missing" ? (
                <div
                  role="alert"
                  className="flex flex-col items-center justify-center gap-2 px-5 text-center"
                >
                  <AlertTriangle
                    className="h-5 w-5 text-[var(--track-ranking)]"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <Badge tone="ranking">Missing File</Badge>
                  <span className="max-w-full truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {activeSegment.asset.display_name}
                  </span>
                  <span className="text-[10.5px] leading-4 text-[var(--text-secondary)]">
                    {resolutionErrorMessage ??
                      "Original file is missing from disk. Relink it in Project Media to restore playback."}
                  </span>
                </div>
              ) : resolutionStatus === "replaced" ? (
                <div
                  role="alert"
                  className="flex flex-col items-center justify-center gap-2 px-5 text-center"
                >
                  <AlertTriangle
                    className="h-5 w-5 text-[var(--track-ranking)]"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <Badge tone="ranking">File Changed</Badge>
                  <span className="max-w-full truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {activeSegment.asset.display_name}
                  </span>
                  <span className="text-[10.5px] leading-4 text-[var(--text-secondary)]">
                    {resolutionErrorMessage ?? "File changed on disk since import."}
                  </span>
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <RotateCw className="h-3 w-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                </div>
              ) : resolutionStatus === "unsupported_preview" ||
                runtimeError?.kind === "unsupported" ? (
                <div
                  role="status"
                  className="flex flex-col items-center justify-center gap-2 px-5 text-center"
                >
                  <Film
                    className="h-5 w-5 text-[var(--track-ranking)]"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <Badge tone="ranking">Preview Unsupported</Badge>
                  <span className="max-w-full truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {activeSegment.asset.display_name}
                  </span>
                  <span className="text-[10.5px] leading-4 text-[var(--text-secondary)]">
                    {runtimeError?.message ??
                      resolutionErrorMessage ??
                      "This container or codec cannot be previewed natively in macOS WKWebView. Metadata is saved and FFmpeg export remains supported."}
                  </span>
                </div>
              ) : resolutionStatus === "error" ||
                resolutionStatus === "unavailable" ||
                runtimeError?.kind === "error" ? (
                <div
                  role="alert"
                  className="flex flex-col items-center justify-center gap-2 px-5 text-center"
                >
                  <AlertTriangle
                    className="h-5 w-5 text-[var(--status-danger)]"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="max-w-full truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {activeSegment.asset.display_name}
                  </span>
                  <span className="text-[10.5px] leading-4 text-[var(--text-secondary)]">
                    {runtimeError?.message ??
                      resolutionErrorMessage ??
                      "Unable to play local media."}
                  </span>
                  {resolutionStatus !== "unavailable" ? (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <RotateCw className="h-3 w-3" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  ) : null}
                </div>
              ) : sourceUrl ? (
                activeSegment.asset.kind === "video" ? (
                  <video
                    ref={videoRef}
                    src={sourceUrl}
                    playsInline
                    preload={isPlaying ? "auto" : "metadata"}
                    aria-label={`Main preview video player for Video Rank ${activeSegment.rankNumber}`}
                    className="h-full w-full object-contain"
                    onLoadedMetadata={mediaHandlers.onLoadedMetadata}
                    onLoadedData={mediaHandlers.onLoadedData}
                    onCanPlay={mediaHandlers.onCanPlay}
                    onWaiting={mediaHandlers.onWaiting}
                    onPlaying={mediaHandlers.onPlaying}
                    onPause={mediaHandlers.onPause}
                    onTimeUpdate={mediaHandlers.onTimeUpdate}
                    onEnded={mediaHandlers.onEnded}
                    onError={mediaHandlers.onError}
                  />
                ) : activeSegment.asset.kind === "image" ? (
                  <>
                    <img
                      src={sourceUrl}
                      alt={activeSegment.asset.display_name}
                      aria-label={`Main preview image for Video Rank ${activeSegment.rankNumber}`}
                      className="h-full w-full object-contain"
                      onLoad={mediaHandlers.onImageLoad}
                      onError={mediaHandlers.onImageError}
                    />
                    {!imageLoaded ? (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                        <Loader2
                          className="h-5 w-5 animate-spin text-[var(--accent-primary-bright)]"
                          aria-hidden="true"
                        />
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 px-5 text-center">
                    <Music
                      className="h-6 w-6 text-[var(--track-audio)]"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                    <span className="max-w-full truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {activeSegment.asset.display_name}
                    </span>
                    <span className="font-mono-code max-w-full truncate text-[10px] text-[var(--text-secondary)]">
                      {formatMediaAssetSummary(activeSegment.asset)}
                    </span>
                    <audio
                      ref={audioRef}
                      src={sourceUrl}
                      preload={isPlaying ? "auto" : "metadata"}
                      aria-label={`Main preview audio player for Video Rank ${activeSegment.rankNumber}`}
                      onLoadedMetadata={mediaHandlers.onLoadedMetadata}
                      onLoadedData={mediaHandlers.onLoadedData}
                      onCanPlay={mediaHandlers.onCanPlay}
                      onWaiting={mediaHandlers.onWaiting}
                      onPlaying={mediaHandlers.onPlaying}
                      onPause={mediaHandlers.onPause}
                      onTimeUpdate={mediaHandlers.onTimeUpdate}
                      onEnded={mediaHandlers.onEnded}
                      onError={mediaHandlers.onError}
                    />
                  </div>
                )
              ) : null}
            </div>

            {/* Lightweight Buffering Spinner Overlay during clip transitions / range fetch */}
            {isBuffering && resolutionStatus === "ready" ? (
              <div
                role="status"
                aria-label="Buffering preview"
                className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/35"
              >
                <Loader2
                  className="h-6 w-6 animate-spin text-white"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </div>
            ) : null}
          </>
        ) : null}

        {/* Independent Safe Declarative Overlay Layer (strictly escaped React text nodes) */}
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {/* 1. Configurable Ranking Header Bar (strictly rankingTitle, never project name; independent of video viewport) */}
          {headerBar.visible ? (
            <div
              data-testid="preview-ranking-header-bar"
              style={{
                position: "absolute",
                top: `${headerBar.topPercent}%`,
                left: "50%",
                transform: "translateX(-50%)",
                width: `${headerBar.widthPercent}%`,
                backgroundColor: headerBar.backgroundRgba,
                backdropFilter: headerBar.blurPx > 0 ? `blur(${headerBar.blurPx}px)` : undefined,
                WebkitBackdropFilter:
                  headerBar.blurPx > 0 ? `blur(${headerBar.blurPx}px)` : undefined,
                textAlign: headerBar.alignment,
              }}
              className="rounded-[10px] px-3 py-2"
            >
              <p
                data-testid="preview-ranking-title"
                style={{
                  color: headerBar.textColor,
                  fontSize: `${headerFontScalePx}px`,
                  fontWeight: headerBar.bold ? 800 : 500,
                  fontStyle: headerBar.italic ? "italic" : "normal",
                  textShadow: buildTextStrokeShadow(headerBar.strokeColor, headerBar.strokeWidthPx),
                }}
                className="leading-tight tracking-tight break-words"
              >
                {headerBar.titleText}
              </p>
            </div>
          ) : null}

          {/* 2. Persistent Assigned Ranking Numbers (zero active-rank highlighting, independent positions & styles) */}
          {rankNumbers.length > 0 ? (
            <ol
              aria-label="Ranking numbers"
              data-testid="preview-ranking-ladder"
              className="m-0 list-none p-0"
            >
              {rankNumbers.map((item) => {
                const scaledFontPx = Math.max(
                  12,
                  Math.min(34, Math.round((20 * item.sizePercent) / 100)),
                );
                return (
                  <li
                    key={item.clipId}
                    data-testid={`preview-ladder-rank-${item.rankNumber}`}
                    style={{
                      position: "absolute",
                      left: `${item.xPercent}%`,
                      top: `${item.yPercent}%`,
                      color: item.color,
                      fontSize: `${scaledFontPx}px`,
                      fontWeight: item.bold ? 900 : 500,
                      textShadow: buildTextStrokeShadow(item.strokeColor, item.strokeWidthPx),
                    }}
                    className="font-mono-code leading-none select-none"
                  >
                    {item.label}
                  </li>
                );
              })}
            </ol>
          ) : null}

          {/* 3. Active Segment Clip Label (strictly scoped to the currently playing/displayed slot) */}
          {activeClipLabel.visible ? (
            <p
              data-testid="preview-active-clip-title"
              data-clip-id={activeClipLabel.clipId ?? undefined}
              data-rank-number={activeClipLabel.rankNumber ?? undefined}
              style={{
                position: "absolute",
                left: `${activeClipLabel.xPercent}%`,
                top: `${activeClipLabel.yPercent}%`,
                transform: "translate(-50%, -50%)",
                color: activeClipLabel.color,
                fontSize: `${clipLabelFontScalePx}px`,
                fontWeight: activeClipLabel.bold ? 800 : 500,
                textShadow: buildTextStrokeShadow(
                  activeClipLabel.strokeColor,
                  activeClipLabel.strokeWidthPx,
                ),
              }}
              className="max-w-[88%] text-center leading-snug tracking-tight break-words"
            >
              {activeClipLabel.text}
            </p>
          ) : null}

          {/* 4. Non-Blocking Skipped-Clip Status Notice */}
          {skippedNotice ? (
            <div
              role="status"
              aria-live="polite"
              data-testid="preview-skipped-notice"
              className="absolute bottom-[56px] left-1/2 -translate-x-1/2 rounded-full border border-[var(--track-ranking-border)] bg-black/75 px-2.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-[var(--track-ranking)]"
            >
              {skippedNotice}
            </div>
          ) : null}
        </div>
      </div>

      {/* Embedded Bottom Transport Bar Slot (overlays full canvas cleanly, never steals layout height) */}
      {children}
    </div>
  );
}
