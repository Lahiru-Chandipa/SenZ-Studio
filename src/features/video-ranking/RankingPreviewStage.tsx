import { memo, useMemo, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import {
  AlertTriangle,
  Clapperboard,
  Film,
  Loader2,
  Music,
  RotateCw,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { RichTextDisplay } from "../../components/ui/RichTextDisplay";
import {
  PREVIEW_FONT_SCALE,
  hexColorToRgba,
  resolvePreviewTextStrokeStyle,
  resolveRankingFrameComposition,
  scalePreviewRankNumberPx,
} from "../../lib/composition/rankingComposition";
import type {
  RankingPreviewSegment,
  RankingPreviewSequence,
} from "../../lib/composition/rankingPreviewSequence";
import { formatMediaAssetSummary } from "../../lib/schemas/media";
import { formatAspectLabel } from "../../lib/schemas/project";
import type { ProjectSettings, RankingHeaderStyle } from "../../lib/schemas/ranking";
import { BlurredCanvasBackground } from "./BlurredCanvasBackground";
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
  projectSettings?: Partial<ProjectSettings> | null;
  sequence: RankingPreviewSequence;
  activeSegment: RankingPreviewSegment | null;
  segmentTransitionNonce?: number;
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
 * Stage 2D-5A composition resolver (`rankingComposition.ts`).
 *
 * Canonical Composition Layer Order (bottom -> top):
 * 1. Canvas Base Matte (`main-ranking-preview-stage`, aspect-locked 9:16 / 16:9 / 1:1)
 * 2. Canvas Background Layer (`BlurredCanvasBackground`, `z-0`: blurred single-decoder canvas/image, solid, or original)
 * 3. Sharp Foreground Media Layer (`preview-media-viewport` / non-blocking empty hint, `z-[5]`, `object-contain`)
 * 4. Ranking Header / Title Bar (`preview-ranking-header-bar`, `z-10`)
 * 5. Independent Ranking-Number Panel (`preview-ranking-number-panel`, `z-10`, all configured slots 1..N)
 * 6. Independent Active Clip Label (`preview-active-clip-title`, `z-10`, multiline RichTextDocument)
 * 7. Status & Transport Overlays (`preview-skipped-notice` `z-10`, buffering spinner `z-20`, bottom transport bar `z-30`)
 */
export const RankingPreviewStage = memo(function RankingPreviewStage({
  width,
  height,
  fpsLabel,
  backgroundColor,
  videoHeightPercent,
  rankingTitle,
  headerStyle = null,
  projectSettings = null,
  sequence,
  activeSegment,
  segmentTransitionNonce = 0,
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
        projectSettings,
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
      projectSettings,
      rankingTitle,
      sequence.compositionSlots,
      videoHeightPercent,
      width,
    ],
  );

  const {
    canvas,
    canvasBackground,
    videoViewport,
    videoTransform,
    clipAnimation,
    headerBar,
    rankNumberLayer,
    activeClipLabel,
  } = composition;
  const isCompletelyEmpty = sequence.assignedSlotCount === 0;
  const hasOnlyUnplayableAssigned =
    sequence.assignedSlotCount > 0 && sequence.segments.length === 0;
  const hasAnyMissingAssigned = sequence.skippedSlots.some((slot) => slot.reason === "missing");
  const isHorizontalOrSquare = canvas.width >= canvas.height;
  const headerJustifyContent =
    headerBar.alignment === "left"
      ? "flex-start"
      : headerBar.alignment === "right"
        ? "flex-end"
        : "center";
  const panelAlignItems =
    rankNumberLayer.panel.horizontalAlign === "center"
      ? "center"
      : rankNumberLayer.panel.horizontalAlign === "right"
        ? "flex-end"
        : "flex-start";
  const panelJustifyContent =
    rankNumberLayer.panel.verticalAlign === "center"
      ? "center"
      : rankNumberLayer.panel.verticalAlign === "bottom"
        ? "flex-end"
        : "flex-start";

  const videoTransformCss =
    videoTransform.scaleXPercent !== 100 ||
    videoTransform.scaleYPercent !== 100 ||
    videoTransform.rotationDeg !== 0
      ? `scale(${videoTransform.scaleXPercent / 100}, ${videoTransform.scaleYPercent / 100}) rotate(${videoTransform.rotationDeg}deg)`
      : undefined;

  const entranceAnimationCss =
    clipAnimation.enterAnimation !== "none"
      ? `senz-enter-${clipAnimation.enterAnimation.replace("_", "-")} ${clipAnimation.durationMs}ms cubic-bezier(0.22, 1, 0.36, 1) ${clipAnimation.delayMs}ms both`
      : undefined;

  const headerTitleTransformParts: string[] = [];
  if (
    headerBar.transform.scaleXPercent !== 100 ||
    headerBar.transform.scaleYPercent !== 100
  ) {
    headerTitleTransformParts.push(
      `scale(${headerBar.transform.scaleXPercent / 100}, ${headerBar.transform.scaleYPercent / 100})`,
    );
  }
  if (headerBar.transform.rotationDeg !== 0) {
    headerTitleTransformParts.push(`rotate(${headerBar.transform.rotationDeg}deg)`);
  }
  const headerNeedsVisibleOverflow =
    headerTitleTransformParts.length > 0 ||
    headerBar.curve.enabled ||
    headerBar.glow.enabled ||
    headerBar.shadow.enabled;

  const clipLabelTransformParts = ["translate(-50%, -50%)"];
  if (
    activeClipLabel.transform.scaleXPercent !== 100 ||
    activeClipLabel.transform.scaleYPercent !== 100
  ) {
    clipLabelTransformParts.push(
      `scale(${activeClipLabel.transform.scaleXPercent / 100}, ${activeClipLabel.transform.scaleYPercent / 100})`,
    );
  }
  if (activeClipLabel.transform.rotationDeg !== 0) {
    clipLabelTransformParts.push(`rotate(${activeClipLabel.transform.rotationDeg}deg)`);
  }

  const stageBaseColor =
    canvasBackground.mode === "original"
      ? "#000000"
      : isCompletelyEmpty && !headerBar.visible && canvasBackground.mode === "solid"
        ? canvasBackground.solidColor
        : canvasBackground.solidColor;

  return (
    <div
      ref={stageContainerRef}
      data-testid="main-ranking-preview-stage"
      data-aspect-ratio={`${canvas.width}:${canvas.height}`}
      style={{
        aspectRatio: `${canvas.width} / ${canvas.height}`,
        backgroundColor: stageBaseColor,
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
        {/* Layer 2: Canvas Background (Blurred single-decoder mirror / Solid / Original) */}
        <BlurredCanvasBackground
          canvasWidth={canvas.width}
          canvasHeight={canvas.height}
          background={canvasBackground}
          isCompletelyEmpty={isCompletelyEmpty}
          activeClipId={activeSegment?.clipId ?? null}
          segmentTransitionNonce={segmentTransitionNonce}
          mediaKind={activeSegment?.asset.kind ?? null}
          sourceUrl={sourceUrl}
          resolutionStatus={resolutionStatus}
          hasRuntimeError={runtimeError !== null}
          isPlaying={isPlaying}
          videoRef={videoRef}
          stageContainerRef={stageContainerRef}
        />

        {/* Layer 3: Sharp Foreground Media (or non-blocking empty/status layer) */}
        {isCompletelyEmpty ? (
          /* Non-blocking Empty Import Hint (keeps Layers 4 & 5 Header Bar + Ranking Numbers clearly visible) */
          <div className="pointer-events-none relative z-[5] flex h-full w-full flex-col items-center justify-center px-6 text-center">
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
            className="relative z-[5] flex h-full w-full flex-col items-center justify-center gap-2 px-6 text-center"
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
            {/* Positioned Sharp Foreground Video Viewport (symmetric top/bottom against full canvas; strict object-contain) */}
            <div
              data-testid="preview-media-viewport"
              data-enter-animation={clipAnimation.enterAnimation}
              data-video-scale-x={videoTransform.scaleXPercent}
              data-video-scale-y={videoTransform.scaleYPercent}
              data-video-rotation={videoTransform.rotationDeg}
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
                animation: entranceAnimationCss,
              }}
              className="z-[5] flex items-center justify-center overflow-hidden"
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
                    preload={isPlaying || canvasBackground.mode === "blurred" ? "auto" : "metadata"}
                    aria-label={`Main preview video player for Video Rank ${activeSegment.rankNumber}`}
                    style={{ transform: videoTransformCss }}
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
                      style={{ transform: videoTransformCss }}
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
          {/* 1. Configurable Multi-Line Rich-Text Ranking Header Bar (independent X/Y/W/minH/radius/font + Basic/Bubble/Effects; never alters video viewport or clip labels) */}
          {headerBar.visible ? (
            <div
              data-testid="preview-ranking-header-bar"
              style={{
                position: "absolute",
                left: `${headerBar.leftPercent}%`,
                top: `${headerBar.topPercent}%`,
                width: `${headerBar.widthPercent}%`,
                minHeight: `${headerBar.heightPercent}%`,
                borderRadius: `${headerBar.cornerRadiusPx}px`,
                backgroundColor: headerBar.backgroundRgba,
                backdropFilter: headerBar.blurPx > 0 ? `blur(${headerBar.blurPx}px)` : undefined,
                WebkitBackdropFilter:
                  headerBar.blurPx > 0 ? `blur(${headerBar.blurPx}px)` : undefined,
                display: "flex",
                alignItems: "center",
                justifyContent: headerJustifyContent,
                textAlign: headerBar.alignment,
                overflow: headerNeedsVisibleOverflow ? "visible" : "hidden",
                mixBlendMode: headerBar.blend.enabled ? headerBar.blend.mode : undefined,
                opacity: headerBar.blend.enabled ? headerBar.blend.opacity / 100 : undefined,
              }}
              className="px-3 py-1.5"
            >
              <div
                data-testid="preview-ranking-title-transform"
                style={{
                  width: "100%",
                  transform:
                    headerTitleTransformParts.length > 0
                      ? headerTitleTransformParts.join(" ")
                      : undefined,
                  transformOrigin: "center center",
                }}
              >
                <RichTextDisplay
                  testId="preview-ranking-title"
                  doc={headerBar.richText}
                  baseColor={headerBar.textColor}
                  baseBold={headerBar.bold}
                  baseItalic={headerBar.italic}
                  baseUnderline={headerBar.underline}
                  baseFontSizePx={headerBar.fontSizePx}
                  baseFontFamily={headerBar.fontFamily}
                  fontScale={PREVIEW_FONT_SCALE}
                  letterSpacingPx={headerBar.letterSpacingPx}
                  lineHeightPercent={headerBar.lineHeightPercent}
                  strokeColor={headerBar.strokeColor}
                  strokeWidthPx={headerBar.strokeWidthPx}
                  alignment={headerBar.alignment}
                  singleLine={false}
                  background={headerBar.background}
                  glow={headerBar.glow}
                  shadow={headerBar.shadow}
                  curve={headerBar.curve}
                />
              </div>
            </div>
          ) : null}

          {/* Layer 5: Independent Ranking-Number Panel (all configured slots 1..N, panel geometry, global inheritance, per-clip overrides & optional active-rank highlight) */}
          {rankNumberLayer.enabled && rankNumberLayer.items.length > 0 ? (
            <div
              data-testid="preview-ranking-number-panel"
              data-panel-overridden={rankNumberLayer.panel.isPanelOverridden ? "true" : "false"}
              data-horizontal-align={rankNumberLayer.panel.horizontalAlign}
              data-vertical-align={rankNumberLayer.panel.verticalAlign}
              style={{
                position: "absolute",
                left: `${rankNumberLayer.panel.xPercent}%`,
                top: `${rankNumberLayer.panel.yPercent}%`,
                width: `${rankNumberLayer.panel.widthPercent}%`,
                height: `${rankNumberLayer.panel.heightPercent}%`,
                display: "flex",
                flexDirection: "column",
                alignItems: panelAlignItems,
                justifyContent: panelJustifyContent,
                overflow: "hidden",
              }}
            >
              <ol
                aria-label="Ranking numbers"
                data-testid="preview-ranking-ladder"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: panelAlignItems,
                  gap: `${rankNumberLayer.panel.rowSpacingPx}px`,
                }}
                className="m-0 list-none p-0"
              >
                {rankNumberLayer.items.map((item) => {
                  const scaledFontPx = scalePreviewRankNumberPx(item.sizePercent);
                  const numberStroke = resolvePreviewTextStrokeStyle(
                    item.strokeColor,
                    item.strokeWidthPx,
                  );
                  const isHighlighted =
                    item.isActive && item.activeHighlightMode !== "none";
                  const resolvedColor =
                    isHighlighted && item.activeHighlightMode === "color"
                      ? item.activeHighlightColor
                      : item.color;
                  const highlightStyles: CSSProperties =
                    isHighlighted && item.activeHighlightMode === "glow"
                      ? {
                          filter: `drop-shadow(0 0 8px ${item.activeHighlightColor})`,
                        }
                      : isHighlighted && item.activeHighlightMode === "pill"
                        ? {
                            backgroundColor: hexColorToRgba(item.activeHighlightColor, 22),
                            border: `1px solid ${item.activeHighlightColor}`,
                            borderRadius: "6px",
                            padding: "2px 6px",
                          }
                        : {};

                  return (
                    <li
                      key={item.clipId}
                      data-testid={`preview-ladder-rank-${item.rankNumber}`}
                      data-rank-number={item.rankNumber}
                      data-assigned={item.isAssigned ? "true" : "false"}
                      data-overridden={item.isOverridden ? "true" : "false"}
                      data-active-highlight={item.activeHighlightMode}
                      data-highlighted={isHighlighted ? "true" : undefined}
                      data-stroke-width={item.strokeWidthPx}
                      data-stroke-color={item.strokeColor}
                      style={{
                        fontFamily: item.fontFamilyCss,
                        color: resolvedColor,
                        fontSize: `${scaledFontPx}px`,
                        fontWeight: item.bold ? 900 : 500,
                        WebkitTextStroke: numberStroke.webkitTextStroke,
                        paintOrder: numberStroke.paintOrder,
                        textShadow: "none",
                        ...highlightStyles,
                      }}
                      className="font-mono-code leading-none whitespace-nowrap select-none"
                    >
                      {item.label}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}

          {/* Layer 6: Independent Active Segment Rich-Text Clip Label (multi-line, per-word formatting & full text effects) */}
          {activeClipLabel.visible ? (
            <div
              data-testid="preview-active-clip-title"
              data-clip-id={activeClipLabel.clipId ?? undefined}
              data-rank-number={activeClipLabel.rankNumber ?? undefined}
              data-stroke-width={activeClipLabel.strokeWidthPx}
              data-stroke-color={activeClipLabel.strokeColor}
              data-blend-mode={activeClipLabel.blend.enabled ? activeClipLabel.blend.mode : "normal"}
              data-blend-opacity={activeClipLabel.blend.enabled ? activeClipLabel.blend.opacity : 100}
              style={{
                position: "absolute",
                left: `${activeClipLabel.xPercent}%`,
                top: `${activeClipLabel.yPercent}%`,
                transform: clipLabelTransformParts.join(" "),
                maxWidth: "90%",
                textShadow: "none",
                opacity: activeClipLabel.blend.enabled ? activeClipLabel.blend.opacity / 100 : 1,
                mixBlendMode: activeClipLabel.blend.enabled
                  ? activeClipLabel.blend.mode
                  : undefined,
              }}
              className="pointer-events-none"
            >
              <RichTextDisplay
                doc={activeClipLabel.richText}
                baseColor={activeClipLabel.color}
                baseBold={activeClipLabel.bold}
                baseItalic={activeClipLabel.italic}
                baseUnderline={activeClipLabel.underline}
                baseFontSizePx={activeClipLabel.fontSizePx}
                baseFontFamily={activeClipLabel.fontFamily}
                fontScale={PREVIEW_FONT_SCALE}
                letterSpacingPx={activeClipLabel.letterSpacingPx}
                lineHeightPercent={activeClipLabel.lineHeightPercent}
                strokeColor={activeClipLabel.strokeColor}
                strokeWidthPx={activeClipLabel.strokeWidthPx}
                alignment={activeClipLabel.alignment}
                background={activeClipLabel.background}
                glow={activeClipLabel.glow}
                shadow={activeClipLabel.shadow}
                curve={activeClipLabel.curve}
                singleLine={false}
              />
            </div>
          ) : null}

          {/* Layer 7a: Non-Blocking Skipped-Clip Status Notice */}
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

      {/* Layer 7b: Embedded Bottom Transport Bar Slot (overlays full canvas cleanly, never steals layout height) */}
      {children}
    </div>
  );
});
