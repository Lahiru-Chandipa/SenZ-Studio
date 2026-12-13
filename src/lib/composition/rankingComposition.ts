import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  RankingHeaderStyleSchema,
  type ClipPositionOffsets,
  type HeaderAlignment,
  type RankingClipProperties,
  type RankingHeaderStyle,
} from "../schemas/ranking";

export const DEFAULT_PREVIEW_BACKGROUND_COLOR = "#2B2A2A";
export const MIN_VIDEO_HEIGHT_PERCENT = 10;
export const MAX_VIDEO_HEIGHT_PERCENT = 100;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface CanvasDimensions {
  width: number;
  height: number;
}

export interface PreviewMediaBoxStyle {
  heightPercent: number;
  topPercent: number;
  translateXPercent: number;
  translateYPercent: number;
  objectFit: "contain";
}

export interface ResolvedRankingHeaderBar {
  visible: boolean;
  titleText: string;
  widthPercent: number;
  topPercent: number;
  alignment: HeaderAlignment;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundRgba: string;
  blurPx: number;
  fontSizePx: number;
  bold: boolean;
  italic: boolean;
  textColor: string;
  strokeColor: string;
  strokeWidthPx: number;
}

export interface CompositionRankSlotInput {
  clipId: string;
  rankNumber: number;
  isAssigned: boolean;
  properties: RankingClipProperties;
}

export interface ResolvedRankNumberBlock {
  clipId: string;
  rankNumber: number;
  label: string;
  xPercent: number;
  yPercent: number;
  color: string;
  sizePercent: number;
  bold: boolean;
  strokeColor: string;
  strokeWidthPx: number;
}

export interface CompositionActiveClipInput {
  clipId: string;
  rankNumber: number;
  titleText: string;
  properties: RankingClipProperties;
}

export interface ResolvedActiveClipLabel {
  visible: boolean;
  clipId: string | null;
  rankNumber: number | null;
  text: string;
  xPercent: number;
  yPercent: number;
  color: string;
  fontSizePx: number;
  bold: boolean;
  strokeColor: string;
  strokeWidthPx: number;
}

export interface ResolveRankingFrameCompositionInput {
  canvas: CanvasDimensions;
  backgroundColor: string;
  videoHeightPercent: number;
  rankingTitle: string;
  headerStyle?: Partial<RankingHeaderStyle> | null;
  /** All ranking slots in the workspace; only assigned slots produce persistent number blocks. */
  slots: readonly CompositionRankSlotInput[];
  /** Currently playing/displayed ranking segment (drives ONLY the video position & active clip label). */
  activeClip: CompositionActiveClipInput | null;
}

export interface ResolvedRankingFrameComposition {
  canvas: CanvasDimensions;
  backgroundColor: string;
  videoViewport: PreviewMediaBoxStyle;
  headerBar: ResolvedRankingHeaderBar;
  /** Persistent assigned ranking numbers sorted by `rankNumber ASC`—never altered by active segment or playback order. */
  rankNumbers: readonly ResolvedRankNumberBlock[];
  /** Active segment's clip title label—strictly scoped to `activeClip`. */
  activeClipLabel: ResolvedActiveClipLabel;
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Sanitizes a user-edited hex color string so mid-edit partial strings never break stage styling.
 */
export function sanitizePreviewHexColor(
  raw: string,
  fallback: string = DEFAULT_PREVIEW_BACKGROUND_COLOR,
): string {
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

/**
 * Converts a validated 6-digit hex color and `0..100` opacity percentage into a CSS `rgba(...)` string.
 */
export function hexColorToRgba(hex: string, opacityPercent: number): string {
  const safeHex = sanitizePreviewHexColor(hex, "#000000");
  const alpha = clampInt(opacityPercent, 0, 100, 75) / 100;
  const r = Number.parseInt(safeHex.slice(1, 3), 16);
  const g = Number.parseInt(safeHex.slice(3, 5), 16);
  const b = Number.parseInt(safeHex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Normalizes partial or untrusted header style objects against `RankingHeaderStyleSchema` defaults.
 */
export function normalizeRankingHeaderStyle(
  input?: Partial<RankingHeaderStyle> | null,
): RankingHeaderStyle {
  if (!input) {
    return DEFAULT_RANKING_HEADER_STYLE;
  }
  const merged = { ...DEFAULT_RANKING_HEADER_STYLE, ...input };
  const parsed = RankingHeaderStyleSchema.safeParse({
    ...merged,
    background_color: sanitizePreviewHexColor(
      merged.background_color,
      DEFAULT_RANKING_HEADER_STYLE.background_color,
    ),
    background_opacity: clampInt(merged.background_opacity, 0, 100, 75),
    blur_px: clampInt(merged.blur_px, 0, 32, 8),
    width_percent: clampInt(merged.width_percent, 20, 100, 92),
    font_size: clampInt(merged.font_size, 14, 96, 28),
    text_color: sanitizePreviewHexColor(
      merged.text_color,
      DEFAULT_RANKING_HEADER_STYLE.text_color,
    ),
    stroke_color: sanitizePreviewHexColor(
      merged.stroke_color,
      DEFAULT_RANKING_HEADER_STYLE.stroke_color,
    ),
    stroke_width: clampInt(merged.stroke_width, 0, 12, 2),
  });
  return parsed.success ? parsed.data : DEFAULT_RANKING_HEADER_STYLE;
}

/**
 * Computes deterministic, full-canvas video viewport geometry from global `videoHeightPercent`
 * (`10..100%`) and per-clip `Size & Position` edge offsets (`-100..100`).
 *
 * Invariants:
 * - Completely independent of Ranking Header Bar width or enabled state.
 * - `topPercent = (100 - heightPercent) / 2` guarantees strictly symmetric top & bottom spacing
 *   when `position` offsets are 0 (e.g., `80%` -> `10%` top / `10%` bottom; `100%` -> `0%` top / `0%` bottom).
 * - Preserves `objectFit: "contain"` so original source media aspect ratio is never distorted.
 */
export function computePreviewMediaBoxStyle(
  videoHeightPercent: number,
  position: ClipPositionOffsets = DEFAULT_RANKING_CLIP_PROPERTIES.position,
): PreviewMediaBoxStyle {
  const heightPercent = clampInt(
    videoHeightPercent,
    MIN_VIDEO_HEIGHT_PERCENT,
    MAX_VIDEO_HEIGHT_PERCENT,
    80,
  );
  const topPercent = Number(((100 - heightPercent) / 2).toFixed(4));

  const top = clampInt(position.top, -100, 100, 0);
  const bottom = clampInt(position.bottom, -100, 100, 0);
  const left = clampInt(position.left, -100, 100, 0);
  const right = clampInt(position.right, -100, 100, 0);

  // Net edge delta in [-200, 200] mapped linearly to [-50%, +50%] translation
  const translateXPercent = Number((((left - right) / 200) * 50).toFixed(2));
  const translateYPercent = Number((((top - bottom) / 200) * 50).toFixed(2));

  return {
    heightPercent,
    topPercent,
    translateXPercent,
    translateYPercent,
    objectFit: "contain",
  };
}

/**
 * Computes a deterministic default normalized Y coordinate (`0..100%`) for a ranking number
 * strictly from its canonical rank index (`0..totalAssignedCount-1`), never from playback order.
 */
export function computeDefaultRankNumberYPercent(
  rankIndexZeroBased: number,
  totalAssignedCount: number,
): number {
  const safeCount = Math.max(1, Math.round(totalAssignedCount));
  const safeIndex = Math.max(0, Math.round(rankIndexZeroBased));
  const startY = 22;
  const maxSpan = 56;
  const step = Math.max(6, Math.min(11, Math.floor(maxSpan / Math.max(safeCount, 1))));
  return Math.max(18, Math.min(86, startY + safeIndex * step));
}

/**
 * Resolves the configurable Ranking Header Bar overlay strictly from `rankingTitle`
 * and `RankingHeaderStyle` (never reading project name and never modifying video geometry).
 */
export function resolveRankingHeaderBar(
  rankingTitle: string,
  headerStyle?: Partial<RankingHeaderStyle> | null,
): ResolvedRankingHeaderBar {
  const normalized = normalizeRankingHeaderStyle(headerStyle);
  const trimmedTitle = rankingTitle.trim();

  return {
    visible: normalized.enabled && trimmedTitle.length > 0,
    titleText: trimmedTitle,
    widthPercent: normalized.width_percent,
    topPercent: 3.5,
    alignment: normalized.alignment,
    backgroundColor: normalized.background_color,
    backgroundOpacity: normalized.background_opacity,
    backgroundRgba: hexColorToRgba(normalized.background_color, normalized.background_opacity),
    blurPx: normalized.blur_px,
    fontSizePx: normalized.font_size,
    bold: normalized.bold,
    italic: normalized.italic,
    textColor: normalized.text_color,
    strokeColor: normalized.stroke_color,
    strokeWidthPx: normalized.stroke_width,
  };
}

/**
 * Resolves all persistent assigned ranking number blocks sorted by `rankNumber ASC`.
 *
 * Invariants:
 * - Only assigned slots (`isAssigned === true`) render persistent ranking numbers.
 * - Unassigned slots are excluded.
 * - Completely independent of active segment, playback order, or shuffle state
 *   (zero active-rank highlighting, scaling, dimming, or color changes).
 */
export function resolvePersistentRankNumbers(
  slots: readonly CompositionRankSlotInput[],
): ResolvedRankNumberBlock[] {
  const assignedByRank = [...slots]
    .filter((slot) => slot.isAssigned)
    .sort((a, b) => a.rankNumber - b.rankNumber);

  return assignedByRank.map((slot, index) => {
    const appearance = slot.properties.number_appearance;
    const override = appearance.label_override?.trim() ?? "";
    const defaultY = computeDefaultRankNumberYPercent(index, assignedByRank.length);
    const resolvedY =
      appearance.y_percent !== null && appearance.y_percent !== undefined
        ? clampInt(appearance.y_percent, 0, 100, defaultY)
        : defaultY;

    return {
      clipId: slot.clipId,
      rankNumber: slot.rankNumber,
      label: override.length > 0 ? override : `${slot.rankNumber}.`,
      xPercent: clampInt(appearance.x_percent, 0, 100, 6),
      yPercent: resolvedY,
      color: sanitizePreviewHexColor(
        appearance.color,
        DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance.color,
      ),
      sizePercent: clampInt(appearance.size_percent, 25, 200, 100),
      bold: Boolean(appearance.bold),
      strokeColor: sanitizePreviewHexColor(appearance.stroke_color, "#000000"),
      strokeWidthPx: clampInt(appearance.stroke_width, 0, 12, 2),
    };
  });
}

/**
 * Resolves the active clip's title label strictly from `activeClip`.
 * Non-active slots never produce a visible clip label.
 */
export function resolveActiveClipLabel(
  activeClip: CompositionActiveClipInput | null,
): ResolvedActiveClipLabel {
  if (!activeClip) {
    return {
      visible: false,
      clipId: null,
      rankNumber: null,
      text: "",
      xPercent: 50,
      yPercent: 78,
      color: DEFAULT_RANKING_CLIP_PROPERTIES.title_style.color,
      fontSizePx: DEFAULT_RANKING_CLIP_PROPERTIES.title_style.font_size,
      bold: true,
      strokeColor: "#000000",
      strokeWidthPx: 2,
    };
  }

  const trimmed = activeClip.titleText.trim();
  const style = activeClip.properties.title_style;

  return {
    visible: trimmed.length > 0,
    clipId: activeClip.clipId,
    rankNumber: activeClip.rankNumber,
    text: trimmed,
    xPercent: clampInt(style.x_percent, 0, 100, 50),
    yPercent: clampInt(style.y_percent, 0, 100, 78),
    color: sanitizePreviewHexColor(style.color, DEFAULT_RANKING_CLIP_PROPERTIES.title_style.color),
    fontSizePx: clampInt(style.font_size, 12, 120, 28),
    bold: Boolean(style.bold),
    strokeColor: sanitizePreviewHexColor(style.stroke_color, "#000000"),
    strokeWidthPx: clampInt(style.stroke_width, 0, 12, 2),
  };
}

/**
 * Builds deterministic CSS text-outline shadow matching stroke color & thickness for crisp
 * preview legibility across macOS WKWebView (maps to SVG `stroke` / `stroke-width` in M5/M6).
 */
export function buildTextStrokeShadow(strokeColor: string, strokeWidthPx: number): string {
  const w = clampInt(strokeWidthPx, 0, 12, 0);
  if (w <= 0) {
    return "0 2px 6px rgba(0, 0, 0, 0.85)";
  }
  const color = sanitizePreviewHexColor(strokeColor, "#000000");
  // Scale stroke slightly for compact preview stage while keeping crisp 8-direction outline
  const r = Number(Math.max(0.75, w * 0.6).toFixed(2));
  return [
    `${-r}px ${-r}px 0 ${color}`,
    `0 ${-r}px 0 ${color}`,
    `${r}px ${-r}px 0 ${color}`,
    `${-r}px 0 0 ${color}`,
    `${r}px 0 0 ${color}`,
    `${-r}px ${r}px 0 ${color}`,
    `0 ${r}px 0 ${color}`,
    `${r}px ${r}px 0 ${color}`,
    "0 2px 6px rgba(0, 0, 0, 0.75)",
  ].join(", ");
}

/**
 * Single canonical composition resolver shared by Main Ranking Preview and future
 * Milestone 5 SVG overlay generation / Milestone 6 FFmpeg rendering.
 */
export function resolveRankingFrameComposition(
  input: ResolveRankingFrameCompositionInput,
): ResolvedRankingFrameComposition {
  const safeCanvas: CanvasDimensions = {
    width: Math.max(160, Math.round(input.canvas.width)),
    height: Math.max(160, Math.round(input.canvas.height)),
  };

  return {
    canvas: safeCanvas,
    backgroundColor: sanitizePreviewHexColor(input.backgroundColor),
    videoViewport: computePreviewMediaBoxStyle(
      input.videoHeightPercent,
      input.activeClip?.properties.position ?? DEFAULT_RANKING_CLIP_PROPERTIES.position,
    ),
    headerBar: resolveRankingHeaderBar(input.rankingTitle, input.headerStyle),
    rankNumbers: resolvePersistentRankNumbers(input.slots),
    activeClipLabel: resolveActiveClipLabel(input.activeClip),
  };
}
