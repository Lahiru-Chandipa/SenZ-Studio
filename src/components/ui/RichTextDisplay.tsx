import { memo } from "react";
import {
  HEADER_FONT_STACKS,
  resolvePreviewTextStrokeStyle,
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
  baseFontSizePx: number;
  baseFontFamily: HeaderFontFamily;
  /** Scale multiplier applied uniformly to base and per-run font sizes (e.g. 0.55 on compact preview stage). */
  fontScale?: number;
  strokeColor?: string;
  strokeWidthPx?: number;
  alignment?: HeaderAlignment;
  singleLine?: boolean;
  className?: string;
  testId?: string;
  clipId?: string | null;
  rankNumber?: number | null;
}

/**
 * Shared safe declarative rich-text renderer used identically by Main Ranking Preview
 * and future Milestone 5/6 composition parity.
 *
 * Security & rendering invariants:
 * - Renders strictly escaped React `<div>` lines and `<span>` runs (ZERO `dangerouslySetInnerHTML`).
 * - Applies crisp native `-webkit-text-stroke` + `paint-order: stroke fill` with `textShadow: "none"`.
 * - Scales base and per-run font sizes proportionally with ZERO artificial mid-range ceiling caps.
 */
export const RichTextDisplay = memo(function RichTextDisplay({
  doc,
  baseColor,
  baseBold,
  baseItalic,
  baseFontSizePx,
  baseFontFamily,
  fontScale = 1,
  strokeColor = "#000000",
  strokeWidthPx = 0,
  alignment = "center",
  singleLine = false,
  className = "",
  testId,
  clipId,
  rankNumber,
}: RichTextDisplayProps) {
  const safeDoc = normalizeRichTextDocument(doc);
  const stroke = resolvePreviewTextStrokeStyle(strokeColor, strokeWidthPx);
  const linesToRender = singleLine ? safeDoc.lines.slice(0, 1) : safeDoc.lines;

  return (
    <div
      data-testid={testId}
      data-clip-id={clipId ?? undefined}
      data-rank-number={rankNumber ?? undefined}
      data-stroke-width={stroke.strokeWidthPx}
      data-stroke-color={stroke.strokeColor}
      data-line-count={linesToRender.length}
      style={{
        textAlign: alignment,
        fontFamily: HEADER_FONT_STACKS[baseFontFamily],
        color: baseColor,
        fontSize: `${Math.max(8, Math.round(baseFontSizePx * fontScale))}px`,
        fontWeight: baseBold ? 800 : 500,
        fontStyle: baseItalic ? "italic" : "normal",
        WebkitTextStroke: stroke.webkitTextStroke,
        paintOrder: stroke.paintOrder,
        textShadow: "none",
      }}
      className={[
        "leading-tight tracking-tight",
        singleLine ? "overflow-hidden text-ellipsis whitespace-nowrap" : "w-full",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {linesToRender.map((line, lineIdx) => (
        <div
          key={lineIdx}
          data-rich-line={lineIdx}
          className={singleLine ? "inline whitespace-nowrap" : "min-h-[1.2em] break-words"}
        >
          {line.runs.length > 0 ? (
            line.runs.map((run, runIdx) => {
              const runColor = run.style?.color ?? baseColor;
              const runBold = run.style?.bold ?? baseBold;
              const runItalic = run.style?.italic ?? baseItalic;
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
            })
          ) : singleLine ? null : (
            <br />
          )}
        </div>
      ))}
    </div>
  );
});
