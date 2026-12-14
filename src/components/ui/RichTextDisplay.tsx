import { memo, useId, type CSSProperties } from "react";
import {
  HEADER_FONT_STACKS,
  hexColorToRgba,
  resolvePreviewTextStrokeStyle,
  type ResolvedTextBackground,
  type ResolvedTextCurve,
  type ResolvedTextGlow,
  type ResolvedTextShadow,
} from "../../lib/composition/rankingComposition";
import { normalizeRichTextDocument } from "../../lib/composition/richText";
import type {
  HeaderAlignment,
  HeaderFontFamily,
  RichTextDocument,
} from "../../lib/schemas/ranking";

export interface RichTextDisplayProps {
  doc: RichTextDocument;
  baseColor: string;
  baseBold: boolean;
  baseItalic: boolean;
  baseUnderline?: boolean;
  baseFontSizePx: number;
  baseFontFamily: HeaderFontFamily;
  /** Scale multiplier applied uniformly to base and per-run font sizes (e.g. 0.55 on compact preview stage). */
  fontScale?: number;
  letterSpacingPx?: number;
  lineHeightPercent?: number;
  strokeColor?: string;
  strokeWidthPx?: number;
  alignment?: HeaderAlignment;
  singleLine?: boolean;
  background?: ResolvedTextBackground;
  glow?: ResolvedTextGlow;
  shadow?: ResolvedTextShadow;
  curve?: ResolvedTextCurve;
  className?: string;
  testId?: string;
  clipId?: string | null;
  rankNumber?: number | null;
}

function buildTextEffectsFilter(
  glow: ResolvedTextGlow | undefined,
  shadow: ResolvedTextShadow | undefined,
  fontScale: number,
): string | undefined {
  const filters: string[] = [];

  if (glow?.enabled && glow.intensity > 0 && glow.rangePx > 0) {
    const blur1 = Number(Math.max(1, glow.rangePx * fontScale * 0.45).toFixed(2));
    const blur2 = Number(Math.max(2, glow.rangePx * fontScale).toFixed(2));
    const ox = Number((glow.offsetXPx * fontScale).toFixed(2));
    const oy = Number((glow.offsetYPx * fontScale).toFixed(2));
    const alphaPrimary = Math.min(100, Math.round(glow.intensity));
    const alphaOuter = Math.min(100, Math.round(glow.intensity * (glow.preset === "neon" ? 0.9 : 0.55)));
    const primaryRgba = hexColorToRgba(glow.color, alphaPrimary);
    const outerRgba = hexColorToRgba(glow.color, alphaOuter);

    filters.push(`drop-shadow(${ox}px ${oy}px ${blur1}px ${primaryRgba})`);
    if (glow.preset === "neon" || glow.preset === "halo") {
      filters.push(`drop-shadow(${ox}px ${oy}px ${blur2}px ${outerRgba})`);
    }
  }

  if (shadow?.enabled && shadow.opacity > 0) {
    const ox = Number((shadow.offsetXPx * fontScale).toFixed(2));
    const oy = Number((shadow.offsetYPx * fontScale).toFixed(2));
    const blur = Number((shadow.blurPx * fontScale).toFixed(2));
    filters.push(`drop-shadow(${ox}px ${oy}px ${blur}px ${shadow.shadowRgba})`);
  }

  return filters.length > 0 ? filters.join(" ") : undefined;
}

/**
 * Shared safe declarative rich-text renderer used identically by Main Ranking Preview
 * and future Milestone 5/6 SVG rasterization & FFmpeg export.
 *
 * Security & rendering invariants:
 * - Renders strictly escaped React DOM or SVG `<tspan>` nodes (ZERO `dangerouslySetInnerHTML`).
 * - Applies crisp native `-webkit-text-stroke` + `paint-order: stroke fill` with `textShadow: "none"`.
 * - Renders independent Glow, Shadow, Bubble/Background (`box`/`pill`/`line`), Underline,
 *   Character/Line spacing, and real SVG `<textPath>` curved text when enabled.
 */
export const RichTextDisplay = memo(function RichTextDisplay({
  doc,
  baseColor,
  baseBold,
  baseItalic,
  baseUnderline = false,
  baseFontSizePx,
  baseFontFamily,
  fontScale = 1,
  letterSpacingPx = 0,
  lineHeightPercent = 120,
  strokeColor = "#000000",
  strokeWidthPx = 0,
  alignment = "center",
  singleLine = false,
  background,
  glow,
  shadow,
  curve,
  className = "",
  testId,
  clipId,
  rankNumber,
}: RichTextDisplayProps) {
  const curveBaseId = useId();
  const safeDoc = normalizeRichTextDocument(doc);
  const stroke = resolvePreviewTextStrokeStyle(strokeColor, strokeWidthPx);
  const linesToRender = singleLine ? safeDoc.lines.slice(0, 1) : safeDoc.lines;

  const scaledBaseFontPx = Math.max(8, Math.round(baseFontSizePx * fontScale));
  const scaledLetterSpacingPx = Number((letterSpacingPx * fontScale).toFixed(2));
  const effectsFilter = buildTextEffectsFilter(glow, shadow, fontScale);

  const bgEnabled = Boolean(background?.enabled);
  const bgStyle = background?.style ?? "box";
  const isContainerBg = bgEnabled && (bgStyle === "box" || bgStyle === "pill");
  const isPerLineBg = bgEnabled && bgStyle === "line";

  const containerBgStyles: CSSProperties = isContainerBg && background
    ? {
        backgroundColor: background.backgroundRgba,
        borderRadius:
          bgStyle === "pill"
            ? `${Math.max(8, Math.round(background.cornerRadiusPx * fontScale))}px`
            : `${Math.round(background.cornerRadiusPx * fontScale)}px`,
        padding: `${Math.round(background.paddingYPx * fontScale)}px ${Math.round(background.paddingXPx * fontScale)}px`,
        transform:
          background.offsetXPx !== 0 || background.offsetYPx !== 0
            ? `translate(${Math.round(background.offsetXPx * fontScale)}px, ${Math.round(background.offsetYPx * fontScale)}px)`
            : undefined,
      }
    : {};

  // Genuine SVG `<textPath>` Curved Text Renderer (shared SVG-ready geometry)
  const isCurved = Boolean(curve?.enabled) && Math.abs(curve?.strengthDeg ?? 0) >= 2 && !singleLine;
  if (isCurved && curve) {
    const signedStrength =
      curve.style === "arc_down" ? -Math.abs(curve.strengthDeg) : Math.abs(curve.strengthDeg);
    const maxLineChars = Math.max(
      6,
      ...linesToRender.map((line) => line.runs.reduce((acc, r) => acc + r.text.length, 0)),
    );
    const svgWidth = Math.max(220, Math.min(440, Math.round(maxLineChars * scaledBaseFontPx * 0.72 + 56)));
    const lineStepPx = Math.max(scaledBaseFontPx + 6, Math.round((scaledBaseFontPx * lineHeightPercent) / 100));
    const arcBendPx = Number(((signedStrength / 100) * (svgWidth * 0.34)).toFixed(2));
    const topPad = Math.max(scaledBaseFontPx + 14, Math.abs(arcBendPx) + scaledBaseFontPx + 10);
    const bottomPad = Math.max(22, Math.abs(arcBendPx) + 18);
    const svgHeight = Math.round(topPad + (linesToRender.length - 1) * lineStepPx + bottomPad);
    const textAnchor = alignment === "left" ? "start" : alignment === "right" ? "end" : "middle";
    const startOffset = alignment === "left" ? "6%" : alignment === "right" ? "94%" : "50%";

    return (
      <div
        data-testid={testId}
        data-clip-id={clipId ?? undefined}
        data-rank-number={rankNumber ?? undefined}
        data-stroke-width={stroke.strokeWidthPx}
        data-stroke-color={stroke.strokeColor}
        data-line-count={linesToRender.length}
        data-curved="true"
        data-curve-strength={curve.strengthDeg}
        data-bg-enabled={bgEnabled ? "true" : "false"}
        data-glow-enabled={glow?.enabled ? "true" : "false"}
        data-shadow-enabled={shadow?.enabled ? "true" : "false"}
        style={{
          ...containerBgStyles,
          textAlign: alignment,
          filter: effectsFilter,
        }}
        className={["inline-block max-w-full", className].filter(Boolean).join(" ")}
      >
        <svg
          data-testid="rich-text-curved-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          width={svgWidth}
          height={svgHeight}
          className="h-auto max-w-full overflow-visible"
        >
          <defs>
            {linesToRender.map((_, lineIdx) => {
              const baselineY = topPad + lineIdx * lineStepPx;
              const ctrlY = baselineY - arcBendPx;
              const d = `M 16 ${baselineY} Q ${svgWidth / 2} ${ctrlY} ${svgWidth - 16} ${baselineY}`;
              return <path key={lineIdx} id={`${curveBaseId}-arc-${lineIdx}`} d={d} fill="none" />;
            })}
          </defs>
          {linesToRender.map((line, lineIdx) => (
            <text
              key={lineIdx}
              data-rich-line={lineIdx}
              textAnchor={textAnchor}
              style={{
                fontFamily: HEADER_FONT_STACKS[baseFontFamily],
                fontSize: `${scaledBaseFontPx}px`,
                fontWeight: baseBold ? 800 : 500,
                fontStyle: baseItalic ? "italic" : "normal",
                letterSpacing: scaledLetterSpacingPx !== 0 ? `${scaledLetterSpacingPx}px` : undefined,
                paintOrder: stroke.enabled ? "stroke fill" : undefined,
              }}
              stroke={stroke.enabled ? stroke.strokeColor : "none"}
              strokeWidth={stroke.enabled ? stroke.effectiveStrokePx * 2 : 0}
              strokeLinejoin="round"
            >
              <textPath href={`#${curveBaseId}-arc-${lineIdx}`} startOffset={startOffset}>
                {line.runs.map((run, runIdx) => {
                  const runColor = run.style?.color ?? baseColor;
                  const runBold = run.style?.bold ?? baseBold;
                  const runItalic = run.style?.italic ?? baseItalic;
                  const runUnderline = run.style?.underline ?? baseUnderline;
                  const runFontFamily = run.style?.font_family ?? baseFontFamily;
                  const runFontSize = run.style?.font_size ?? baseFontSizePx;
                  const scaledRunPx = Math.max(8, Math.round(runFontSize * fontScale));
                  return (
                    <tspan
                      key={runIdx}
                      data-rich-run={runIdx}
                      fill={runColor}
                      style={{
                        fontWeight: runBold ? 800 : 500,
                        fontStyle: runItalic ? "italic" : "normal",
                        textDecoration: runUnderline ? "underline" : "none",
                        fontFamily: HEADER_FONT_STACKS[runFontFamily],
                        fontSize: `${scaledRunPx}px`,
                      }}
                    >
                      {run.text}
                    </tspan>
                  );
                })}
              </textPath>
            </text>
          ))}
        </svg>
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      data-clip-id={clipId ?? undefined}
      data-rank-number={rankNumber ?? undefined}
      data-stroke-width={stroke.strokeWidthPx}
      data-stroke-color={stroke.strokeColor}
      data-line-count={linesToRender.length}
      data-curved="false"
      data-bg-enabled={bgEnabled ? "true" : "false"}
      data-glow-enabled={glow?.enabled ? "true" : "false"}
      data-shadow-enabled={shadow?.enabled ? "true" : "false"}
      style={{
        ...containerBgStyles,
        textAlign: alignment,
        fontFamily: HEADER_FONT_STACKS[baseFontFamily],
        color: baseColor,
        fontSize: `${scaledBaseFontPx}px`,
        fontWeight: baseBold ? 800 : 500,
        fontStyle: baseItalic ? "italic" : "normal",
        letterSpacing: scaledLetterSpacingPx !== 0 ? `${scaledLetterSpacingPx}px` : undefined,
        lineHeight: `${lineHeightPercent}%`,
        WebkitTextStroke: stroke.webkitTextStroke,
        paintOrder: stroke.paintOrder,
        textShadow: "none",
        filter: effectsFilter,
      }}
      className={[
        "tracking-tight",
        singleLine ? "overflow-hidden text-ellipsis whitespace-nowrap" : "w-full",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {linesToRender.map((line, lineIdx) => {
        const lineBgStyles: CSSProperties =
          isPerLineBg && background
            ? {
                display: "inline-block",
                backgroundColor: background.backgroundRgba,
                borderRadius: `${Math.round(background.cornerRadiusPx * fontScale)}px`,
                padding: `${Math.round(background.paddingYPx * fontScale)}px ${Math.round(background.paddingXPx * fontScale)}px`,
                marginBottom: lineIdx < linesToRender.length - 1 ? "2px" : undefined,
              }
            : {};

        return (
          <div
            key={lineIdx}
            data-rich-line={lineIdx}
            className={singleLine ? "inline whitespace-nowrap" : "min-h-[1.15em] break-words"}
          >
            {line.runs.length > 0 ? (
              <span
                data-rich-line-bg={isPerLineBg ? "true" : undefined}
                style={lineBgStyles}
              >
                {line.runs.map((run, runIdx) => {
                  const runColor = run.style?.color ?? baseColor;
                  const runBold = run.style?.bold ?? baseBold;
                  const runItalic = run.style?.italic ?? baseItalic;
                  const runUnderline = run.style?.underline ?? baseUnderline;
                  const runFontFamily = run.style?.font_family ?? baseFontFamily;
                  const runFontSize = run.style?.font_size ?? baseFontSizePx;
                  const scaledRunPx = Math.max(8, Math.round(runFontSize * fontScale));
                  return (
                    <span
                      key={runIdx}
                      data-rich-run={runIdx}
                      style={{
                        color: runColor,
                        fontWeight: runBold ? 800 : 500,
                        fontStyle: runItalic ? "italic" : "normal",
                        textDecoration: runUnderline ? "underline" : "none",
                        fontFamily: HEADER_FONT_STACKS[runFontFamily],
                        fontSize: `${scaledRunPx}px`,
                        WebkitTextStroke: stroke.webkitTextStroke,
                        paintOrder: stroke.paintOrder,
                        textShadow: "none",
                      }}
                    >
                      {run.text}
                    </span>
                  );
                })}
              </span>
            ) : singleLine ? null : (
              <br />
            )}
          </div>
        );
      })}
    </div>
  );
});
