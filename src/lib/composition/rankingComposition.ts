import {
  ACTIVE_HIGHLIGHT_MODE_OPTIONS,
  BACKGROUND_FILL_MODE_OPTIONS,
  BACKGROUND_MODE_OPTIONS,
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  ENTER_ANIMATION_PRESETS,
  HEADER_ALIGNMENT_OPTIONS,
  HEADER_FONT_FAMILY_OPTIONS,
  ProjectSettingsSchema,
  RankingHeaderStyleSchema,
  TEXT_BACKGROUND_STYLE_OPTIONS,
  TEXT_BLEND_MODE_OPTIONS,
  TEXT_CURVE_STYLE_OPTIONS,
  TEXT_GLOW_PRESET_OPTIONS,
  TRANSITION_KIND_PRESETS,
  VERTICAL_ALIGNMENT_OPTIONS,
  type ActiveHighlightMode,
  type BackgroundFillMode,
  type BackgroundMode,
  type CanvasBackgroundSettings,
  type ClipAnimationTransition,
  type ClipBackgroundOverride,
  type ClipPositionOffsets,
  type ClipTitleStyle,
  type ClipVideoTransform,
  type HeaderAlignment,
  type HeaderFontFamily,
  type ProjectSettings,
  type RankNumberAppearance,
  type RankingClipProperties,
  type RankingHeaderStyle,
  type RankingNumberGlobalSettings,
  type RankingNumberPanelLayout,
  type RichTextDocument,
  type TextBackgroundStyle,
  type TextBlendMode,
  type TextCurveStyle,
  type TextGlowPreset,
  type VerticalAlignment,
} from "../schemas/ranking";
import {
  isRichTextEmpty,
  normalizeRichTextDocument,
  resolveRichTextDocument,
  richTextFromPlainText,
  richTextToPlainText,
} from "./richText";

export const DEFAULT_PREVIEW_BACKGROUND_COLOR = "#2B2A2A";
export const MIN_VIDEO_HEIGHT_PERCENT = 10;
export const MAX_VIDEO_HEIGHT_PERCENT = 100;
/** Uniform stage scale multiplier for canonical canvas font sizes (no artificial mid-range ceiling). */
export const PREVIEW_FONT_SCALE = 0.55;
/**
 * Normalized Gaussian blur ratio against canvas short side (`min(width, height)`).
 * At `blur_intensity = 100` on 1080x1920, canonical sigma = `0.045 * 1080 = 48.6px`
 * (shared between WKWebView CSS `blur()` and future Milestone 6 FFmpeg `gblur`).
 */
export const MAX_CANVAS_BLUR_SIGMA_RATIO = 0.045;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Scales a canonical canvas font size (`12..120px`) smoothly for the compact preview stage
 * with NO artificial mid-range ceiling cap so every stepper value visibly scales up to `max`.
 */
export function scalePreviewFontSizePx(canonicalPx: number): number {
  const safe = Number.isFinite(canonicalPx) ? canonicalPx : 28;
  return Math.max(8, Math.round(safe * PREVIEW_FONT_SCALE));
}

/**
 * Scales a ranking number size percentage (`25..200%`) smoothly for the compact preview stage
 * with NO artificial mid-range ceiling cap (`25% -> 5px`, `100% -> 20px`, `200% -> 40px`).
 */
export function scalePreviewRankNumberPx(sizePercent: number): number {
  const clamped = clampInt(sizePercent, 25, 200, 100);
  return Math.max(8, Math.round((20 * clamped) / 100));
}

/**
 * Offline macOS-friendly CSS font stacks for the configurable Ranking Header Bar.
 * All stacks degrade cleanly without any external network font requests.
 */
export const HEADER_FONT_STACKS: Record<HeaderFontFamily, string> = {
  "Archivo Black": '"Archivo Black", "Arial Black", "Helvetica Neue", system-ui, sans-serif',
  Inter: '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
  Impact: '"Impact", "Arial Narrow", "Helvetica Neue", sans-serif',
  Montserrat: '"Montserrat", "Avenir Next", "Helvetica Neue", system-ui, sans-serif',
  Georgia: '"Georgia", "Times New Roman", serif',
  Menlo: '"SF Mono", "Menlo", ui-monospace, monospace',
};

export interface PreviewTextStrokeStyle {
  enabled: boolean;
  strokeColor: string;
  strokeWidthPx: number;
  effectiveStrokePx: number;
  webkitTextStroke: string | undefined;
  paintOrder: "stroke fill" | undefined;
}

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
  richText: RichTextDocument;
  fontFamily: HeaderFontFamily;
  fontFamilyCss: string;
  xPercent: number;
  yPercent: number;
  leftPercent: number;
  topPercent: number;
  widthPercent: number;
  heightPercent: number;
  cornerRadiusPx: number;
  alignment: HeaderAlignment;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundRgba: string;
  blurPx: number;
  fontSizePx: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  letterSpacingPx: number;
  lineHeightPercent: number;
  textColor: string;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidthPx: number;
  presetId: string | null;
  transform: ResolvedTextTransform;
  blend: ResolvedTextBlend;
  background: ResolvedTextBackground;
  glow: ResolvedTextGlow;
  shadow: ResolvedTextShadow;
  curve: ResolvedTextCurve;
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
  isAssigned: boolean;
  isActive: boolean;
  isOverridden: boolean;
  fontFamily: HeaderFontFamily;
  fontFamilyCss: string;
  xPercent: number;
  yPercent: number;
  color: string;
  sizePercent: number;
  bold: boolean;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidthPx: number;
  activeHighlightMode: ActiveHighlightMode;
  activeHighlightColor: string;
}

export interface ResolvedRankingNumberPanel {
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  horizontalAlign: HeaderAlignment;
  verticalAlign: VerticalAlignment;
  rowSpacingPx: number;
  proportionalScale: boolean;
  isPanelOverridden: boolean;
}

export interface ResolvedRankingNumberLayer {
  enabled: boolean;
  panel: ResolvedRankingNumberPanel;
  items: readonly ResolvedRankNumberBlock[];
}

export interface ResolvedCanvasBackground {
  mode: BackgroundMode;
  blurIntensity: number;
  canonicalBlurSigmaPx: number;
  solidColor: string;
  fillMode: BackgroundFillMode;
  isOverridden: boolean;
}

export interface BackgroundDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface CompositionActiveClipInput {
  clipId: string;
  rankNumber: number;
  titleText: string;
  properties: RankingClipProperties;
}

export interface ResolvedTextTransform {
  scalePercent: number;
  scaleXPercent: number;
  scaleYPercent: number;
  uniformScale: boolean;
  rotationDeg: number;
}

export interface ResolvedTextBlend {
  enabled: boolean;
  mode: TextBlendMode;
  opacity: number;
}

export interface ResolvedTextBackground {
  enabled: boolean;
  style: TextBackgroundStyle;
  color: string;
  opacity: number;
  backgroundRgba: string;
  cornerRadiusPx: number;
  paddingXPx: number;
  paddingYPx: number;
  offsetXPx: number;
  offsetYPx: number;
}

export interface ResolvedTextGlow {
  enabled: boolean;
  preset: TextGlowPreset;
  color: string;
  intensity: number;
  rangePx: number;
  offsetXPx: number;
  offsetYPx: number;
}

export interface ResolvedTextShadow {
  enabled: boolean;
  color: string;
  opacity: number;
  blurPx: number;
  distancePx: number;
  angleDeg: number;
  offsetXPx: number;
  offsetYPx: number;
  shadowRgba: string;
}

export interface ResolvedTextCurve {
  enabled: boolean;
  style: TextCurveStyle;
  strengthDeg: number;
}

export interface ResolvedVideoTransform {
  scalePercent: number;
  scaleXPercent: number;
  scaleYPercent: number;
  uniformScale: boolean;
  rotationDeg: number;
}

export interface ResolvedClipAnimationTransition {
  enterAnimation: (typeof ENTER_ANIMATION_PRESETS)[number];
  durationMs: number;
  delayMs: number;
  transitionKind: (typeof TRANSITION_KIND_PRESETS)[number];
  transitionDurationMs: number;
}

export interface ResolvedActiveClipLabel {
  visible: boolean;
  clipId: string | null;
  rankNumber: number | null;
  text: string;
  richText: RichTextDocument;
  fontFamily: HeaderFontFamily;
  fontFamilyCss: string;
  alignment: HeaderAlignment;
  xPercent: number;
  yPercent: number;
  color: string;
  fontSizePx: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  letterSpacingPx: number;
  lineHeightPercent: number;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidthPx: number;
  presetId: string | null;
  transform: ResolvedTextTransform;
  blend: ResolvedTextBlend;
  background: ResolvedTextBackground;
  glow: ResolvedTextGlow;
  shadow: ResolvedTextShadow;
  curve: ResolvedTextCurve;
}

export interface ResolveRankingFrameCompositionInput {
  canvas: CanvasDimensions;
  /** Canonical global solid background color (`project_config.background_color`). */
  backgroundColor: string;
  videoHeightPercent: number;
  rankingTitle: string;
  headerStyle?: Partial<RankingHeaderStyle> | null;
  /** Project-wide canvas background & ranking number layer defaults (`project_config.settings_json`). */
  projectSettings?: Partial<ProjectSettings> | null;
  /** All configured ranking slots in the workspace; every slot produces a ranking number regardless of media assignment. */
  slots: readonly CompositionRankSlotInput[];
  /** Currently playing/displayed ranking segment (drives video position, optional active highlight, optional clip overrides & active clip label). */
  activeClip: CompositionActiveClipInput | null;
}

export interface ResolvedRankingFrameComposition {
  canvas: CanvasDimensions;
  /** Effective solid background color (resolved from canonical global color or active clip override). */
  backgroundColor: string;
  /** Resolved canvas background effect settings (`blurred` | `solid` | `original`, calibrated blur sigma, fill mode). */
  canvasBackground: ResolvedCanvasBackground;
  videoViewport: PreviewMediaBoxStyle;
  /** Resolved per-clip foreground scale & rotation transform (independent of global video height). */
  videoTransform: ResolvedVideoTransform;
  /** Resolved per-clip entrance animation & transition metadata. */
  clipAnimation: ResolvedClipAnimationTransition;
  headerBar: ResolvedRankingHeaderBar;
  /** Independent Ranking Number layer generated from ALL configured slots (`1..N`) with global panel geometry & inheritance. */
  rankNumberLayer: ResolvedRankingNumberLayer;
  /** Convenience flat list of visible ranking numbers (`rankNumberLayer.enabled ? rankNumberLayer.items : []`). */
  rankNumbers: readonly ResolvedRankNumberBlock[];
  /** Active segment's independent editable rich-text clip label (never embedding `#N -`). */
  activeClipLabel: ResolvedActiveClipLabel;
}

export function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Canonical default editable clip label derived from `rankNumber` (`1..N`) WITHOUT
 * embedding the ranking number prefix (`"Rank clip 01"`, `"Rank clip 02"`, `"Rank clip 10"`).
 *
 * Clip labels and ranking numbers (`1.`, `2.`, ...) are strictly independent composition elements.
 */
export function formatDefaultClipLabel(rankNumber: number): string {
  const safeRank = Math.max(1, Math.round(Number.isFinite(rankNumber) ? rankNumber : 1));
  const padded = String(safeRank).padStart(2, "0");
  return `Rank clip ${padded}`;
}

/**
 * UI row-summary label helper for Playback Order lists (`#1 - Rank clip 01`).
 * Not used in video frame composition—clip overlay labels use `formatDefaultClipLabel`
 * and independent editable `RichTextDocument` state.
 */
export function formatGeneratedRankClipLabel(rankNumber: number): string {
  const safeRank = Math.max(1, Math.round(Number.isFinite(rankNumber) ? rankNumber : 1));
  return `#${safeRank} - ${formatDefaultClipLabel(safeRank)}`;
}

/**
 * Generates an unbiased random floating-point value in `[0, 1)` using `crypto.getRandomValues`
 * when available, falling back cleanly to `Math.random()`.
 */
function nextRandomUnit(): number {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    return buf[0]! / 4294967296;
  }
  return Math.random();
}

/**
 * Produces a genuinely random Fisher-Yates permutation of `clipIds` (zero hardcoded seed).
 * When `clipIds.length >= 2`, guarantees the returned order differs from `previousOrder ?? clipIds`
 * so clicking Shuffle always produces a visibly distinct playback sequence.
 */
export function createRandomShuffledClipOrder(
  clipIds: readonly string[],
  previousOrder?: readonly string[],
): string[] {
  const result = [...clipIds];
  if (result.length <= 1) {
    return result;
  }

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRandomUnit() * (i + 1));
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }

  const compareOrder = previousOrder ?? clipIds;
  if (
    compareOrder.length === result.length &&
    result.every((id, index) => id === compareOrder[index])
  ) {
    // Rotate by 1 so Shuffle with >= 2 clips always produces a distinct order.
    const first = result.shift()!;
    result.push(first);
  }

  return result;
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
  const safeFontFamily = HEADER_FONT_FAMILY_OPTIONS.includes(merged.font_family)
    ? merged.font_family
    : DEFAULT_RANKING_HEADER_STYLE.font_family;
  const parsed = RankingHeaderStyleSchema.safeParse({
    ...merged,
    font_family: safeFontFamily,
    background_color: sanitizePreviewHexColor(
      merged.background_color,
      DEFAULT_RANKING_HEADER_STYLE.background_color,
    ),
    background_opacity: clampInt(merged.background_opacity, 0, 100, 75),
    blur_px: clampInt(merged.blur_px, 0, 32, 8),
    x_percent: clampInt(merged.x_percent, 0, 100, 50),
    y_percent: clampInt(merged.y_percent, 0, 100, 0),
    width_percent: clampInt(merged.width_percent, 20, 100, 100),
    height_percent: clampInt(merged.height_percent, 5, 40, 10),
    corner_radius_px: clampInt(merged.corner_radius_px, 0, 32, 0),
    font_size: clampInt(merged.font_size, 14, 96, 28),
    ...(merged.letter_spacing_px !== undefined
      ? { letter_spacing_px: clampInt(merged.letter_spacing_px, -4, 24, 0) }
      : {}),
    ...(merged.line_height_percent !== undefined
      ? { line_height_percent: clampInt(merged.line_height_percent, 80, 220, 120) }
      : {}),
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
 * Normalizes partial or untrusted `ProjectSettings` against `ProjectSettingsSchema` defaults.
 */
export function normalizeProjectSettings(
  input?: Partial<ProjectSettings> | null,
): ProjectSettings {
  if (!input) {
    return DEFAULT_PROJECT_SETTINGS;
  }
  const rawBg: Partial<CanvasBackgroundSettings> = input.canvas_background ?? {};
  const rawNumbers: Partial<RankingNumberGlobalSettings> = input.ranking_numbers ?? {};
  const rawPanel: Partial<RankingNumberPanelLayout> = rawNumbers.panel ?? {};

  const safeMode: BackgroundMode =
    rawBg.mode && BACKGROUND_MODE_OPTIONS.includes(rawBg.mode)
      ? rawBg.mode
      : DEFAULT_PROJECT_SETTINGS.canvas_background.mode;
  const safeFillMode: BackgroundFillMode =
    rawBg.fill_mode && BACKGROUND_FILL_MODE_OPTIONS.includes(rawBg.fill_mode)
      ? rawBg.fill_mode
      : DEFAULT_PROJECT_SETTINGS.canvas_background.fill_mode;
  const safeFontFamily: HeaderFontFamily =
    rawNumbers.font_family && HEADER_FONT_FAMILY_OPTIONS.includes(rawNumbers.font_family)
      ? rawNumbers.font_family
      : DEFAULT_PROJECT_SETTINGS.ranking_numbers.font_family;
  const safeHAlign: HeaderAlignment =
    rawPanel.horizontal_align && HEADER_ALIGNMENT_OPTIONS.includes(rawPanel.horizontal_align)
      ? rawPanel.horizontal_align
      : DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.horizontal_align;
  const safeVAlign: VerticalAlignment =
    rawPanel.vertical_align && VERTICAL_ALIGNMENT_OPTIONS.includes(rawPanel.vertical_align)
      ? rawPanel.vertical_align
      : DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.vertical_align;
  const safeHighlightMode: ActiveHighlightMode =
    rawNumbers.active_highlight_mode &&
    ACTIVE_HIGHLIGHT_MODE_OPTIONS.includes(rawNumbers.active_highlight_mode)
      ? rawNumbers.active_highlight_mode
      : DEFAULT_PROJECT_SETTINGS.ranking_numbers.active_highlight_mode;

  const parsed = ProjectSettingsSchema.safeParse({
    schemaVersion: 1,
    canvas_background: {
      mode: safeMode,
      blur_intensity: clampInt(
        rawBg.blur_intensity ?? DEFAULT_PROJECT_SETTINGS.canvas_background.blur_intensity,
        0,
        100,
        DEFAULT_PROJECT_SETTINGS.canvas_background.blur_intensity,
      ),
      fill_mode: safeFillMode,
    },
    ranking_numbers: {
      enabled:
        rawNumbers.enabled ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.enabled,
      font_family: safeFontFamily,
      size_percent: clampInt(
        rawNumbers.size_percent ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.size_percent,
        25,
        200,
        DEFAULT_PROJECT_SETTINGS.ranking_numbers.size_percent,
      ),
      color: sanitizePreviewHexColor(
        rawNumbers.color ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.color,
        DEFAULT_PROJECT_SETTINGS.ranking_numbers.color,
      ),
      bold: rawNumbers.bold ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.bold,
      stroke_enabled:
        rawNumbers.stroke_enabled ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.stroke_enabled,
      stroke_color: sanitizePreviewHexColor(
        rawNumbers.stroke_color ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.stroke_color,
        DEFAULT_PROJECT_SETTINGS.ranking_numbers.stroke_color,
      ),
      stroke_width: clampInt(
        rawNumbers.stroke_width ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.stroke_width,
        0,
        12,
        DEFAULT_PROJECT_SETTINGS.ranking_numbers.stroke_width,
      ),
      panel: {
        x_percent: clampInt(
          rawPanel.x_percent ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.x_percent,
          0,
          100,
          DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.x_percent,
        ),
        y_percent: clampInt(
          rawPanel.y_percent ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.y_percent,
          0,
          100,
          DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.y_percent,
        ),
        width_percent: clampInt(
          rawPanel.width_percent ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.width_percent,
          8,
          100,
          DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.width_percent,
        ),
        height_percent: clampInt(
          rawPanel.height_percent ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.height_percent,
          8,
          100,
          DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.height_percent,
        ),
        horizontal_align: safeHAlign,
        vertical_align: safeVAlign,
        row_spacing_px: clampInt(
          rawPanel.row_spacing_px ?? DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.row_spacing_px,
          0,
          48,
          DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.row_spacing_px,
        ),
        proportional_scale: Boolean(
          rawPanel.proportional_scale ??
            DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel.proportional_scale,
        ),
      },
      active_highlight_mode: safeHighlightMode,
      active_highlight_color: sanitizePreviewHexColor(
        rawNumbers.active_highlight_color ??
          DEFAULT_PROJECT_SETTINGS.ranking_numbers.active_highlight_color,
        DEFAULT_PROJECT_SETTINGS.ranking_numbers.active_highlight_color,
      ),
    },
  });

  return parsed.success ? parsed.data : DEFAULT_PROJECT_SETTINGS;
}

/**
 * Computes canonical Gaussian blur standard deviation (`sigma` in canvas pixels) from normalized
 * `blurIntensity` (`0..100`) and project canvas dimensions. Shared by WKWebView preview CSS blur
 * and future Milestone 6 FFmpeg `gblur` export.
 */
export function computeCanonicalBlurSigmaPx(
  blurIntensity: number,
  canvasWidth: number,
  canvasHeight: number,
): number {
  const intensity = clampInt(blurIntensity, 0, 100, 0);
  if (intensity <= 0) {
    return 0;
  }
  const shortSide = Math.max(160, Math.min(canvasWidth, canvasHeight));
  return Number(((intensity / 100) * MAX_CANVAS_BLUR_SIGMA_RATIO * shortSide).toFixed(2));
}

/**
 * Scales canonical canvas blur sigma proportionally to the rendered preview stage width.
 */
export function scaleBlurSigmaForPreview(
  canonicalSigmaPx: number,
  stageWidthPx: number,
  canvasWidth: number,
): number {
  if (!Number.isFinite(canonicalSigmaPx) || canonicalSigmaPx <= 0) {
    return 0;
  }
  if (!Number.isFinite(stageWidthPx) || stageWidthPx <= 0 || !Number.isFinite(canvasWidth) || canvasWidth <= 0) {
    return Number((canonicalSigmaPx * 0.3).toFixed(2));
  }
  return Number((canonicalSigmaPx * (stageWidthPx / canvasWidth)).toFixed(2));
}

/**
 * Resolves the effective canvas background for the current frame by combining the canonical
 * global background color (`project_config.background_color`), global `CanvasBackgroundSettings`,
 * and an optional active clip `ClipBackgroundOverride`.
 */
export function resolveCanvasBackground(input: {
  canvas: CanvasDimensions;
  globalBackgroundColor: string;
  globalBackground?: Partial<CanvasBackgroundSettings> | null | undefined;
  clipOverride?: ClipBackgroundOverride | null | undefined;
}): ResolvedCanvasBackground {
  const globalNormalized = normalizeProjectSettings({
    canvas_background: {
      ...DEFAULT_PROJECT_SETTINGS.canvas_background,
      ...input.globalBackground,
    },
  }).canvas_background;
  const globalColor = sanitizePreviewHexColor(
    input.globalBackgroundColor,
    DEFAULT_PREVIEW_BACKGROUND_COLOR,
  );

  const override = input.clipOverride;
  const isOverridden = Boolean(override && !override.inherit_global);

  const mode: BackgroundMode =
    isOverridden && override?.mode && BACKGROUND_MODE_OPTIONS.includes(override.mode)
      ? override.mode
      : globalNormalized.mode;
  const blurIntensity =
    isOverridden && override?.blur_intensity !== undefined
      ? clampInt(override.blur_intensity, 0, 100, globalNormalized.blur_intensity)
      : globalNormalized.blur_intensity;
  const solidColor =
    isOverridden && override?.solid_color
      ? sanitizePreviewHexColor(override.solid_color, globalColor)
      : globalColor;
  const fillMode: BackgroundFillMode =
    isOverridden && override?.fill_mode && BACKGROUND_FILL_MODE_OPTIONS.includes(override.fill_mode)
      ? override.fill_mode
      : globalNormalized.fill_mode;

  const canonicalBlurSigmaPx =
    mode === "blurred"
      ? computeCanonicalBlurSigmaPx(blurIntensity, input.canvas.width, input.canvas.height)
      : 0;

  return {
    mode,
    blurIntensity,
    canonicalBlurSigmaPx,
    solidColor,
    fillMode,
    isOverridden,
  };
}

/**
 * Pure deterministic geometry helper computing source crop `(sx, sy, sw, sh)` and destination
 * rectangle `(dx, dy, dw, dh)` for drawing background media into a target canvas under
 * `cover`, `contain`, or `stretch` fill behavior.
 */
export function computeBackgroundDrawRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  fillMode: BackgroundFillMode = "cover",
): BackgroundDrawRect | null {
  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    !Number.isFinite(targetWidth) ||
    !Number.isFinite(targetHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    targetWidth <= 0 ||
    targetHeight <= 0
  ) {
    return null;
  }

  if (fillMode === "stretch") {
    return {
      sx: 0,
      sy: 0,
      sw: sourceWidth,
      sh: sourceHeight,
      dx: 0,
      dy: 0,
      dw: targetWidth,
      dh: targetHeight,
    };
  }

  const srcAspect = sourceWidth / sourceHeight;
  const dstAspect = targetWidth / targetHeight;

  if (fillMode === "contain") {
    if (srcAspect > dstAspect) {
      const dw = targetWidth;
      const dh = targetWidth / srcAspect;
      return {
        sx: 0,
        sy: 0,
        sw: sourceWidth,
        sh: sourceHeight,
        dx: 0,
        dy: Number(((targetHeight - dh) / 2).toFixed(4)),
        dw: Number(dw.toFixed(4)),
        dh: Number(dh.toFixed(4)),
      };
    }
    const dh = targetHeight;
    const dw = targetHeight * srcAspect;
    return {
      sx: 0,
      sy: 0,
      sw: sourceWidth,
      sh: sourceHeight,
      dx: Number(((targetWidth - dw) / 2).toFixed(4)),
      dy: 0,
      dw: Number(dw.toFixed(4)),
      dh: Number(dh.toFixed(4)),
    };
  }

  // "cover": center-crop source to match target aspect ratio so it fills 100% of target bounds.
  if (srcAspect > dstAspect) {
    const sw = sourceHeight * dstAspect;
    const sx = (sourceWidth - sw) / 2;
    return {
      sx: Number(sx.toFixed(4)),
      sy: 0,
      sw: Number(sw.toFixed(4)),
      sh: sourceHeight,
      dx: 0,
      dy: 0,
      dw: targetWidth,
      dh: targetHeight,
    };
  }

  const sh = sourceWidth / dstAspect;
  const sy = (sourceHeight - sh) / 2;
  return {
    sx: 0,
    sy: Number(sy.toFixed(4)),
    sw: sourceWidth,
    sh: Number(sh.toFixed(4)),
    dx: 0,
    dy: 0,
    dw: targetWidth,
    dh: targetHeight,
  };
}

/**
 * Pure helper detecting whether a legacy `RankNumberAppearance` (lacking explicit `inherit_global`)
 * contains user-customized values that must be preserved instead of silently reset to global defaults.
 */
export function isLegacyCustomNumberAppearance(appearance: RankNumberAppearance): boolean {
  if (appearance.inherit_global !== undefined) {
    return !appearance.inherit_global;
  }
  const legacyDefaults = DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance;
  return (
    sanitizePreviewHexColor(appearance.color, legacyDefaults.color) !==
      legacyDefaults.color.toUpperCase() ||
    appearance.size_percent !== legacyDefaults.size_percent ||
    appearance.bold !== legacyDefaults.bold ||
    sanitizePreviewHexColor(appearance.stroke_color, legacyDefaults.stroke_color) !==
      legacyDefaults.stroke_color.toUpperCase() ||
    appearance.stroke_width !== legacyDefaults.stroke_width ||
    appearance.x_percent !== legacyDefaults.x_percent ||
    appearance.y_percent !== null ||
    appearance.font_family !== undefined ||
    appearance.stroke_enabled !== undefined ||
    appearance.panel_override != null
  );
}

/**
 * Pure helper resetting a clip's per-clip background override back to global inheritance.
 */
export function resetClipBackgroundOverride(
  properties: RankingClipProperties,
): RankingClipProperties {
  return {
    ...properties,
    background_override: undefined,
  };
}

/**
 * Pure helper resetting a clip's per-clip ranking number typography & panel overrides back to global inheritance.
 */
export function resetClipNumberAppearanceOverride(
  properties: RankingClipProperties,
): RankingClipProperties {
  return {
    ...properties,
    number_appearance: {
      ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
      inherit_global: true,
      panel_override: undefined,
    },
  };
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

function resolveSharedTextEffects(style: {
  stroke_enabled?: boolean | undefined;
  stroke_width: number;
  transform?: ClipTitleStyle["transform"];
  blend?: ClipTitleStyle["blend"];
  background?: ClipTitleStyle["background"];
  glow?: ClipTitleStyle["glow"];
  shadow?: ClipTitleStyle["shadow"];
  curve?: ClipTitleStyle["curve"];
}) {
  const rawStrokeWidth = clampInt(style.stroke_width, 0, 12, 2);
  const strokeEnabled =
    style.stroke_enabled !== undefined ? style.stroke_enabled : rawStrokeWidth > 0;
  const effectiveStrokeWidth = strokeEnabled ? rawStrokeWidth : 0;

  const uniformScale = style.transform?.uniform_scale ?? true;
  const scalePercent = clampInt(style.transform?.scale_percent ?? 100, 25, 300, 100);
  const transform: ResolvedTextTransform = {
    scalePercent,
    scaleXPercent: uniformScale
      ? scalePercent
      : clampInt(style.transform?.scale_x_percent ?? scalePercent, 25, 300, scalePercent),
    scaleYPercent: uniformScale
      ? scalePercent
      : clampInt(style.transform?.scale_y_percent ?? scalePercent, 25, 300, scalePercent),
    uniformScale,
    rotationDeg: clampInt(style.transform?.rotation_deg ?? 0, -180, 180, 0),
  };

  const blendMode =
    style.blend?.mode && TEXT_BLEND_MODE_OPTIONS.includes(style.blend.mode)
      ? style.blend.mode
      : "normal";
  const blend: ResolvedTextBlend = {
    enabled: Boolean(style.blend?.enabled),
    mode: blendMode,
    opacity: clampInt(style.blend?.opacity ?? 100, 0, 100, 100),
  };

  const bgStyle =
    style.background?.style && TEXT_BACKGROUND_STYLE_OPTIONS.includes(style.background.style)
      ? style.background.style
      : "box";
  const bgColor = sanitizePreviewHexColor(style.background?.color ?? "#000000", "#000000");
  const bgOpacity = clampInt(style.background?.opacity ?? 85, 0, 100, 85);
  const background: ResolvedTextBackground = {
    enabled: Boolean(style.background?.enabled),
    style: bgStyle,
    color: bgColor,
    opacity: bgOpacity,
    backgroundRgba: hexColorToRgba(bgColor, bgOpacity),
    cornerRadiusPx: clampInt(style.background?.corner_radius_px ?? 8, 0, 64, 8),
    paddingXPx: clampInt(style.background?.padding_x_px ?? 12, 0, 80, 12),
    paddingYPx: clampInt(style.background?.padding_y_px ?? 6, 0, 80, 6),
    offsetXPx: clampInt(style.background?.offset_x_px ?? 0, -100, 100, 0),
    offsetYPx: clampInt(style.background?.offset_y_px ?? 0, -100, 100, 0),
  };

  const glowPreset =
    style.glow?.preset && TEXT_GLOW_PRESET_OPTIONS.includes(style.glow.preset)
      ? style.glow.preset
      : "soft";
  const glow: ResolvedTextGlow = {
    enabled: Boolean(style.glow?.enabled),
    preset: glowPreset,
    color: sanitizePreviewHexColor(style.glow?.color ?? "#FFFFFF", "#FFFFFF"),
    intensity: clampInt(style.glow?.intensity ?? 50, 0, 100, 50),
    rangePx: clampInt(style.glow?.range_px ?? 20, 0, 60, 20),
    offsetXPx: clampInt(style.glow?.offset_x_px ?? 0, -40, 40, 0),
    offsetYPx: clampInt(style.glow?.offset_y_px ?? 0, -40, 40, 0),
  };

  const shadowColor = sanitizePreviewHexColor(style.shadow?.color ?? "#000000", "#000000");
  const shadowOpacity = clampInt(style.shadow?.opacity ?? 90, 0, 100, 90);
  const shadowDistance = clampInt(style.shadow?.distance_px ?? 5, 0, 40, 5);
  const shadowAngle = clampInt(style.shadow?.angle_deg ?? -45, -180, 180, -45);
  const rad = (shadowAngle * Math.PI) / 180;
  const shadow: ResolvedTextShadow = {
    enabled: Boolean(style.shadow?.enabled),
    color: shadowColor,
    opacity: shadowOpacity,
    blurPx: clampInt(style.shadow?.blur_px ?? 8, 0, 40, 8),
    distancePx: shadowDistance,
    angleDeg: shadowAngle,
    offsetXPx: Number((Math.cos(rad) * shadowDistance).toFixed(2)),
    offsetYPx: Number((-Math.sin(rad) * shadowDistance).toFixed(2)),
    shadowRgba: hexColorToRgba(shadowColor, shadowOpacity),
  };

  const curveStyle =
    style.curve?.style && TEXT_CURVE_STYLE_OPTIONS.includes(style.curve.style)
      ? style.curve.style
      : "arc_up";
  const curve: ResolvedTextCurve = {
    enabled: Boolean(style.curve?.enabled),
    style: curveStyle,
    strengthDeg: clampInt(style.curve?.strength_deg ?? 45, -120, 120, 45),
  };

  return {
    strokeEnabled,
    effectiveStrokeWidth,
    transform,
    blend,
    background,
    glow,
    shadow,
    curve,
  };
}

/**
 * Resolves the configurable Ranking Header Bar overlay strictly from `rankingTitle`
 * and `RankingHeaderStyle` (never reading project name and never modifying video geometry).
 *
 * Defaults (`x=50%`, `y=0%`, `width=100%`, `height=10%`, `cornerRadius=0px`) sit flush inside
 * the top edge of the canvas with zero accidental top gap and zero inherited container rounding.
 */
export function resolveRankingHeaderBar(
  rankingTitle: string,
  headerStyle?: Partial<RankingHeaderStyle> | null,
): ResolvedRankingHeaderBar {
  const normalized = normalizeRankingHeaderStyle(headerStyle);
  const trimmedTitle = rankingTitle.trim();
  const richText = resolveRichTextDocument(normalized.rich_text, rankingTitle);
  const leftPercent = Number((normalized.x_percent - normalized.width_percent / 2).toFixed(4));
  const effects = resolveSharedTextEffects(normalized);

  return {
    visible: normalized.enabled && !isRichTextEmpty(richText),
    titleText: trimmedTitle,
    richText,
    fontFamily: normalized.font_family,
    fontFamilyCss: HEADER_FONT_STACKS[normalized.font_family],
    xPercent: normalized.x_percent,
    yPercent: normalized.y_percent,
    leftPercent,
    topPercent: normalized.y_percent,
    widthPercent: normalized.width_percent,
    heightPercent: normalized.height_percent,
    cornerRadiusPx: normalized.corner_radius_px,
    alignment: normalized.alignment,
    backgroundColor: normalized.background_color,
    backgroundOpacity: normalized.background_opacity,
    backgroundRgba: hexColorToRgba(normalized.background_color, normalized.background_opacity),
    blurPx: normalized.blur_px,
    fontSizePx: normalized.font_size,
    bold: normalized.bold,
    italic: normalized.italic,
    underline: Boolean(normalized.underline),
    letterSpacingPx: clampInt(normalized.letter_spacing_px ?? 0, -4, 24, 0),
    lineHeightPercent: clampInt(normalized.line_height_percent ?? 120, 80, 220, 120),
    textColor: normalized.text_color,
    strokeEnabled: effects.strokeEnabled,
    strokeColor: normalized.stroke_color,
    strokeWidthPx: effects.effectiveStrokeWidth,
    presetId: normalized.preset_id ?? null,
    transform: effects.transform,
    blend: effects.blend,
    background: effects.background,
    glow: effects.glow,
    shadow: effects.shadow,
    curve: effects.curve,
  };
}

/**
 * Resolves the complete independent Ranking Number layer from ALL configured ranking slots
 * sorted strictly by permanent `rankNumber ASC`.
 *
 * Invariants:
 * - NEVER filters by `isAssigned`: 4 configured slots always produce `1., 2., 3., 4.` whether
 *   0, 1, or all 4 slots contain media.
 * - Label identity is ALWAYS derived strictly from immutable `slot.rankNumber` (`"1."`, `"2."`, ...).
 *   Legacy `label_override` fields are preserved safely in storage but NEVER replace or suppress
 *   the canonical ranking number.
 * - Completely independent of playback order, shuffle state, or clip-label editing/visibility.
 * - Global panel geometry (`panel`) is strictly separated from individual number typography
 *   (`color`, `sizePercent`, `bold`, `stroke`); optional per-clip `panel_override` applies ONLY
 *   when explicitly configured on the active clip (never causing implicit panel movement).
 * - Legacy clips with customized `number_appearance` (and omitted `inherit_global`) preserve
 *   their custom styling without silent reset.
 */
export function resolveRankingNumberLayer(
  slots: readonly CompositionRankSlotInput[],
  globalSettings?: Partial<RankingNumberGlobalSettings> | null,
  activeClip?: CompositionActiveClipInput | null,
): ResolvedRankingNumberLayer {
  const normalizedGlobal = normalizeProjectSettings({
    ranking_numbers: {
      ...DEFAULT_PROJECT_SETTINGS.ranking_numbers,
      ...globalSettings,
      panel: {
        ...DEFAULT_PROJECT_SETTINGS.ranking_numbers.panel,
        ...(globalSettings?.panel ?? {}),
      },
    },
  }).ranking_numbers;

  const activePanelOverride = activeClip?.properties.number_appearance.panel_override ?? null;
  const hasPanelOverride = Boolean(
    activePanelOverride &&
      (activePanelOverride.x_percent !== undefined ||
        activePanelOverride.y_percent !== undefined ||
        activePanelOverride.width_percent !== undefined ||
        activePanelOverride.height_percent !== undefined),
  );

  const rawWidth = hasPanelOverride && activePanelOverride?.width_percent !== undefined
    ? clampInt(activePanelOverride.width_percent, 8, 100, normalizedGlobal.panel.width_percent)
    : normalizedGlobal.panel.width_percent;
  const rawHeight = hasPanelOverride && activePanelOverride?.height_percent !== undefined
    ? clampInt(activePanelOverride.height_percent, 8, 100, normalizedGlobal.panel.height_percent)
    : normalizedGlobal.panel.height_percent;
  const rawX = hasPanelOverride && activePanelOverride?.x_percent !== undefined
    ? clampInt(activePanelOverride.x_percent, 0, 100, normalizedGlobal.panel.x_percent)
    : normalizedGlobal.panel.x_percent;
  const rawY = hasPanelOverride && activePanelOverride?.y_percent !== undefined
    ? clampInt(activePanelOverride.y_percent, 0, 100, normalizedGlobal.panel.y_percent)
    : normalizedGlobal.panel.y_percent;

  const panel: ResolvedRankingNumberPanel = {
    xPercent: Math.min(rawX, Math.max(0, 100 - rawWidth)),
    yPercent: Math.min(rawY, Math.max(0, 100 - rawHeight)),
    widthPercent: rawWidth,
    heightPercent: rawHeight,
    horizontalAlign: normalizedGlobal.panel.horizontal_align,
    verticalAlign: normalizedGlobal.panel.vertical_align,
    rowSpacingPx: normalizedGlobal.panel.row_spacing_px,
    proportionalScale: normalizedGlobal.panel.proportional_scale,
    isPanelOverridden: hasPanelOverride,
  };

  const allSlotsByRank = [...slots].sort((a, b) => a.rankNumber - b.rankNumber);

  const items: ResolvedRankNumberBlock[] = allSlotsByRank.map((slot, index) => {
    const appearance = slot.properties.number_appearance;
    const safeRank = Math.max(1, Math.round(Number.isFinite(slot.rankNumber) ? slot.rankNumber : 1));
    const isOverridden = isLegacyCustomNumberAppearance(appearance);
    const isActive = Boolean(activeClip && activeClip.clipId === slot.clipId);

    const defaultY = computeDefaultRankNumberYPercent(index, allSlotsByRank.length);
    const resolvedX = isOverridden
      ? clampInt(appearance.x_percent, 0, 100, panel.xPercent)
      : panel.xPercent;
    const resolvedY =
      isOverridden && appearance.y_percent !== null && appearance.y_percent !== undefined
        ? clampInt(appearance.y_percent, 0, 100, defaultY)
        : defaultY;

    const fontFamily: HeaderFontFamily =
      isOverridden &&
      appearance.font_family &&
      HEADER_FONT_FAMILY_OPTIONS.includes(appearance.font_family)
        ? appearance.font_family
        : normalizedGlobal.font_family;

    const color = isOverridden
      ? sanitizePreviewHexColor(appearance.color, normalizedGlobal.color)
      : normalizedGlobal.color;
    const sizePercent = isOverridden
      ? clampInt(appearance.size_percent, 25, 200, normalizedGlobal.size_percent)
      : normalizedGlobal.size_percent;
    const bold = isOverridden ? Boolean(appearance.bold) : normalizedGlobal.bold;

    const strokeEnabled = isOverridden
      ? appearance.stroke_enabled !== undefined
        ? Boolean(appearance.stroke_enabled)
        : appearance.stroke_width > 0
      : normalizedGlobal.stroke_enabled;
    const strokeColor = isOverridden
      ? sanitizePreviewHexColor(appearance.stroke_color, normalizedGlobal.stroke_color)
      : normalizedGlobal.stroke_color;
    const rawStrokeWidth = isOverridden
      ? clampInt(appearance.stroke_width, 0, 12, normalizedGlobal.stroke_width)
      : normalizedGlobal.stroke_width;

    return {
      clipId: slot.clipId,
      rankNumber: safeRank,
      label: `${safeRank}.`,
      isAssigned: slot.isAssigned,
      isActive,
      isOverridden,
      fontFamily,
      fontFamilyCss: HEADER_FONT_STACKS[fontFamily],
      xPercent: resolvedX,
      yPercent: resolvedY,
      color,
      sizePercent,
      bold,
      strokeEnabled,
      strokeColor,
      strokeWidthPx: strokeEnabled ? rawStrokeWidth : 0,
      activeHighlightMode: isActive ? normalizedGlobal.active_highlight_mode : "none",
      activeHighlightColor: normalizedGlobal.active_highlight_color,
    };
  });

  return {
    enabled: normalizedGlobal.enabled,
    panel,
    items,
  };
}

/**
 * Convenience helper returning the visible ranking number blocks from ALL configured slots
 * sorted by `rankNumber ASC` (never filtering out unassigned slots).
 */
export function resolvePersistentRankNumbers(
  slots: readonly CompositionRankSlotInput[],
  globalSettings?: Partial<RankingNumberGlobalSettings> | null,
  activeClip?: CompositionActiveClipInput | null,
): ResolvedRankNumberBlock[] {
  const layer = resolveRankingNumberLayer(slots, globalSettings, activeClip);
  return layer.enabled ? [...layer.items] : [];
}

/**
 * Resolves the active clip's independent editable rich-text clip label.
 *
 * Invariants:
 * - Never embeds `#N - ` into the clip label; default editable text is `Rank clip 01`, `Rank clip 02`, etc.
 * - Preserves full multi-line and per-word `RichTextDocument` styling when present.
 * - Clearing (`rich_text` with empty content) or disabling (`enabled: false`) hides ONLY the clip label
 *   and never affects the independent ranking-number layer.
 * - Non-active slots never produce a visible clip label.
 */
const DEFAULT_RESOLVED_TEXT_TRANSFORM: ResolvedTextTransform = {
  scalePercent: 100,
  scaleXPercent: 100,
  scaleYPercent: 100,
  uniformScale: true,
  rotationDeg: 0,
};

const DEFAULT_RESOLVED_TEXT_BLEND: ResolvedTextBlend = {
  enabled: false,
  mode: "normal",
  opacity: 100,
};

const DEFAULT_RESOLVED_TEXT_BACKGROUND: ResolvedTextBackground = {
  enabled: false,
  style: "box",
  color: "#000000",
  opacity: 85,
  backgroundRgba: hexColorToRgba("#000000", 85),
  cornerRadiusPx: 8,
  paddingXPx: 12,
  paddingYPx: 6,
  offsetXPx: 0,
  offsetYPx: 0,
};

const DEFAULT_RESOLVED_TEXT_GLOW: ResolvedTextGlow = {
  enabled: false,
  preset: "soft",
  color: "#FFFFFF",
  intensity: 50,
  rangePx: 20,
  offsetXPx: 0,
  offsetYPx: 0,
};

const DEFAULT_RESOLVED_TEXT_SHADOW: ResolvedTextShadow = {
  enabled: false,
  color: "#000000",
  opacity: 90,
  blurPx: 8,
  distancePx: 5,
  angleDeg: -45,
  offsetXPx: 4,
  offsetYPx: 4,
  shadowRgba: hexColorToRgba("#000000", 90),
};

const DEFAULT_RESOLVED_TEXT_CURVE: ResolvedTextCurve = {
  enabled: false,
  style: "arc_up",
  strengthDeg: 45,
};

export function resolveClipVideoTransform(
  transform?: ClipVideoTransform | null,
): ResolvedVideoTransform {
  const uniformScale = transform?.uniform_scale ?? true;
  const scalePercent = clampInt(transform?.scale_percent ?? 100, 25, 300, 100);
  const scaleXPercent = uniformScale
    ? scalePercent
    : clampInt(transform?.scale_x_percent ?? scalePercent, 25, 300, scalePercent);
  const scaleYPercent = uniformScale
    ? scalePercent
    : clampInt(transform?.scale_y_percent ?? scalePercent, 25, 300, scalePercent);
  const rotationDeg = clampInt(transform?.rotation_deg ?? 0, -180, 180, 0);
  return {
    scalePercent,
    scaleXPercent,
    scaleYPercent,
    uniformScale,
    rotationDeg,
  };
}

export function resolveClipAnimationTransition(
  anim?: ClipAnimationTransition | null,
): ResolvedClipAnimationTransition {
  const enterAnimation =
    anim && ENTER_ANIMATION_PRESETS.includes(anim.enter_animation)
      ? anim.enter_animation
      : "none";
  const transitionKind =
    anim && TRANSITION_KIND_PRESETS.includes(anim.transition_kind)
      ? anim.transition_kind
      : "none";
  return {
    enterAnimation,
    durationMs: clampInt(anim?.duration_ms ?? 450, 100, 2000, 450),
    delayMs: clampInt(anim?.delay_ms ?? 0, 0, 2000, 0),
    transitionKind,
    transitionDurationMs: clampInt(anim?.transition_duration_ms ?? 400, 100, 2000, 400),
  };
}

export function resolveActiveClipLabel(
  activeClip: CompositionActiveClipInput | null,
): ResolvedActiveClipLabel {
  if (!activeClip) {
    return {
      visible: false,
      clipId: null,
      rankNumber: null,
      text: "",
      richText: richTextFromPlainText(""),
      fontFamily: DEFAULT_RANKING_CLIP_PROPERTIES.title_style.font_family,
      fontFamilyCss: HEADER_FONT_STACKS[DEFAULT_RANKING_CLIP_PROPERTIES.title_style.font_family],
      alignment: DEFAULT_RANKING_CLIP_PROPERTIES.title_style.alignment,
      xPercent: 50,
      yPercent: 78,
      color: DEFAULT_RANKING_CLIP_PROPERTIES.title_style.color,
      fontSizePx: DEFAULT_RANKING_CLIP_PROPERTIES.title_style.font_size,
      bold: true,
      italic: false,
      underline: false,
      letterSpacingPx: 0,
      lineHeightPercent: 120,
      strokeEnabled: true,
      strokeColor: "#000000",
      strokeWidthPx: 2,
      presetId: null,
      transform: DEFAULT_RESOLVED_TEXT_TRANSFORM,
      blend: DEFAULT_RESOLVED_TEXT_BLEND,
      background: DEFAULT_RESOLVED_TEXT_BACKGROUND,
      glow: DEFAULT_RESOLVED_TEXT_GLOW,
      shadow: DEFAULT_RESOLVED_TEXT_SHADOW,
      curve: DEFAULT_RESOLVED_TEXT_CURVE,
    };
  }

  const style = activeClip.properties.title_style;
  let richText: RichTextDocument;
  if (style.rich_text !== undefined && style.rich_text !== null) {
    richText = normalizeRichTextDocument(style.rich_text);
  } else if (activeClip.titleText.trim().length > 0) {
    richText = richTextFromPlainText(activeClip.titleText);
  } else {
    richText = richTextFromPlainText(formatDefaultClipLabel(activeClip.rankNumber));
  }

  const plainText = richTextToPlainText(richText);
  const safeFontFamily = HEADER_FONT_FAMILY_OPTIONS.includes(style.font_family)
    ? style.font_family
    : DEFAULT_RANKING_CLIP_PROPERTIES.title_style.font_family;
  const safeAlignment = HEADER_ALIGNMENT_OPTIONS.includes(style.alignment)
    ? style.alignment
    : DEFAULT_RANKING_CLIP_PROPERTIES.title_style.alignment;
  const enabled = style.enabled !== false;

  const effects = resolveSharedTextEffects(style);

  return {
    visible: enabled && !isRichTextEmpty(richText),
    clipId: activeClip.clipId,
    rankNumber: activeClip.rankNumber,
    text: plainText,
    richText,
    fontFamily: safeFontFamily,
    fontFamilyCss: HEADER_FONT_STACKS[safeFontFamily],
    alignment: safeAlignment,
    xPercent: clampInt(style.x_percent, 0, 100, 50),
    yPercent: clampInt(style.y_percent, 0, 100, 78),
    color: sanitizePreviewHexColor(style.color, DEFAULT_RANKING_CLIP_PROPERTIES.title_style.color),
    fontSizePx: clampInt(style.font_size, 12, 120, 28),
    bold: Boolean(style.bold),
    italic: Boolean(style.italic),
    underline: Boolean(style.underline),
    letterSpacingPx: clampInt(style.letter_spacing_px ?? 0, -4, 24, 0),
    lineHeightPercent: clampInt(style.line_height_percent ?? 120, 80, 220, 120),
    strokeEnabled: effects.strokeEnabled,
    strokeColor: sanitizePreviewHexColor(style.stroke_color, "#000000"),
    strokeWidthPx: effects.effectiveStrokeWidth,
    presetId: style.preset_id ?? null,
    transform: effects.transform,
    blend: effects.blend,
    background: effects.background,
    glow: effects.glow,
    shadow: effects.shadow,
    curve: effects.curve,
  };
}

/**
 * Resolves a single crisp, antialiased native CSS text outline (`-webkit-text-stroke` +
 * `paint-order: stroke fill`) for macOS WKWebView preview rendering, eliminating blocky
 * multi-copy `text-shadow` square artifacts and duplicated outlines.
 *
 * - Stroke thickness `0` cleanly disables the stroke (`enabled: false`, `webkitTextStroke: undefined`).
 * - Raw canonical `(strokeColor, strokeWidthPx)` remain intact on the composition model for
 *   future Milestone 5/6 SVG rasterization & FFmpeg export (never claiming unverified pixel parity).
 */
export function resolvePreviewTextStrokeStyle(
  strokeColor: string,
  strokeWidthPx: number,
): PreviewTextStrokeStyle {
  const w = clampInt(strokeWidthPx, 0, 12, 0);
  const color = sanitizePreviewHexColor(strokeColor, "#000000");
  if (w <= 0) {
    return {
      enabled: false,
      strokeColor: color,
      strokeWidthPx: 0,
      effectiveStrokePx: 0,
      webkitTextStroke: undefined,
      paintOrder: undefined,
    };
  }

  // Smooth proportional preview stroke width (thin 1-2 -> ~0.6-1.1px, medium 5-6 -> ~2.7-3.3px,
  // thick 9-12 -> ~5.0-6.6px) rendered behind the fill via `paint-order: stroke fill`.
  const effectiveStrokePx = Number((w * 0.55).toFixed(2));
  return {
    enabled: true,
    strokeColor: color,
    strokeWidthPx: w,
    effectiveStrokePx,
    webkitTextStroke: `${effectiveStrokePx}px ${color}`,
    paintOrder: "stroke fill",
  };
}

/**
 * Legacy-compatible helper returning the resolved CSS `-webkit-text-stroke` value
 * (or `"none"` when disabled). Prefer `resolvePreviewTextStrokeStyle` for full metadata.
 */
export function buildTextStrokeShadow(strokeColor: string, strokeWidthPx: number): string {
  const resolved = resolvePreviewTextStrokeStyle(strokeColor, strokeWidthPx);
  return resolved.webkitTextStroke ?? "none";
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

  const normalizedSettings = normalizeProjectSettings(input.projectSettings);
  const canvasBackground = resolveCanvasBackground({
    canvas: safeCanvas,
    globalBackgroundColor: input.backgroundColor,
    globalBackground: normalizedSettings.canvas_background,
    clipOverride: input.activeClip?.properties.background_override ?? null,
  });
  const rankNumberLayer = resolveRankingNumberLayer(
    input.slots,
    normalizedSettings.ranking_numbers,
    input.activeClip,
  );

  return {
    canvas: safeCanvas,
    backgroundColor: canvasBackground.solidColor,
    canvasBackground,
    videoViewport: computePreviewMediaBoxStyle(
      input.videoHeightPercent,
      input.activeClip?.properties.position ?? DEFAULT_RANKING_CLIP_PROPERTIES.position,
    ),
    videoTransform: resolveClipVideoTransform(input.activeClip?.properties.video_transform),
    clipAnimation: resolveClipAnimationTransition(
      input.activeClip?.properties.animation_transition,
    ),
    headerBar: resolveRankingHeaderBar(input.rankingTitle, input.headerStyle),
    rankNumberLayer,
    rankNumbers: rankNumberLayer.enabled ? rankNumberLayer.items : [],
    activeClipLabel: resolveActiveClipLabel(input.activeClip),
  };
}
