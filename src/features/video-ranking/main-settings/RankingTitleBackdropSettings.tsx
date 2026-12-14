import { memo } from "react";
import { RotateCcw } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { sanitizePreviewHexColor } from "../../../lib/composition/rankingComposition";
import {
  DEFAULT_RANKING_HEADER_STYLE,
  type RankingHeaderStyle,
} from "../../../lib/schemas/ranking";

export interface RankingTitleBackdropSettingsProps {
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  backgroundColor: string;
  backgroundOpacity: number;
  blurPx: number;
  cornerRadiusPx: number;
  headerEnabled: boolean;
  disabled: boolean;
  onPatchBackdrop: (patch: Partial<RankingHeaderStyle>, coalesceTag?: string) => void;
  onResetBackdrop: () => void;
}

/**
 * Organized Title Backdrop & Geometry control group separated cleanly from Title Fill and Stroke.
 * Geometry coordinates use normalized canvas percentages (`x_percent` horizontal center `0..100%`,
 * `y_percent` top offset `0..100%`, `width_percent` `20..100%`, `height_percent` `5..40%`).
 */
export const RankingTitleBackdropSettings = memo(function RankingTitleBackdropSettings({
  xPercent,
  yPercent,
  widthPercent,
  heightPercent,
  backgroundColor,
  backgroundOpacity,
  blurPx,
  cornerRadiusPx,
  headerEnabled,
  disabled,
  onPatchBackdrop,
  onResetBackdrop,
}: RankingTitleBackdropSettingsProps) {
  const safeBgColor = sanitizePreviewHexColor(backgroundColor, "#000000");
  const isDefault =
    xPercent === DEFAULT_RANKING_HEADER_STYLE.x_percent &&
    yPercent === DEFAULT_RANKING_HEADER_STYLE.y_percent &&
    widthPercent === DEFAULT_RANKING_HEADER_STYLE.width_percent &&
    heightPercent === DEFAULT_RANKING_HEADER_STYLE.height_percent &&
    safeBgColor === DEFAULT_RANKING_HEADER_STYLE.background_color &&
    backgroundOpacity === DEFAULT_RANKING_HEADER_STYLE.background_opacity &&
    blurPx === DEFAULT_RANKING_HEADER_STYLE.blur_px &&
    cornerRadiusPx === DEFAULT_RANKING_HEADER_STYLE.corner_radius_px;

  return (
    <div
      aria-label="Title Backdrop & Geometry"
      className={[
        "mt-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 transition-opacity",
        headerEnabled ? "opacity-100" : "opacity-75",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--text-primary)]">
            Backdrop &amp; Geometry
          </span>
          {!headerEnabled ? (
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-muted)]">
              Header Bar Off
            </span>
          ) : null}
        </div>
        <button
          type="button"
          disabled={disabled || isDefault}
          aria-label="Reset title backdrop and geometry"
          title="Reset title backdrop and geometry to default"
          onClick={onResetBackdrop}
          className="inline-flex h-5.5 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.8} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* Geometry Sub-Row: X, Y, Width, Height */}
      <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">X</span>
          <NumericStepper
            compact
            ariaLabel="Ranking header X position"
            value={xPercent}
            min={0}
            max={100}
            step={2}
            unit="%"
            disabled={disabled}
            onChange={(x_percent) => onPatchBackdrop({ x_percent }, "header-x")}
          />
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">Y</span>
          <NumericStepper
            compact
            ariaLabel="Ranking header Y position"
            value={yPercent}
            min={0}
            max={100}
            step={2}
            unit="%"
            disabled={disabled}
            onChange={(y_percent) => onPatchBackdrop({ y_percent }, "header-y")}
          />
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">Width</span>
          <NumericStepper
            compact
            ariaLabel="Ranking header width"
            value={widthPercent}
            min={20}
            max={100}
            step={2}
            unit="%"
            disabled={disabled}
            onChange={(width_percent) => onPatchBackdrop({ width_percent }, "header-w")}
          />
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">Height</span>
          <NumericStepper
            compact
            ariaLabel="Ranking header height"
            value={heightPercent}
            min={5}
            max={40}
            step={1}
            unit="%"
            disabled={disabled}
            onChange={(height_percent) => onPatchBackdrop({ height_percent }, "header-h")}
          />
        </div>
      </div>

      {/* Backdrop Surface Sub-Rows: Color, Opacity, Blur, Radius */}
      <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Backdrop Color
          </span>
          <label className="inline-flex h-7 cursor-pointer items-center gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5">
            <span
              style={{ backgroundColor: safeBgColor }}
              className="relative inline-flex h-3.5 w-3.5 shrink-0 overflow-hidden rounded-full border border-white/40"
            >
              <input
                type="color"
                disabled={disabled}
                aria-label="Ranking header background color"
                value={safeBgColor}
                onChange={(event) =>
                  onPatchBackdrop(
                    { background_color: sanitizePreviewHexColor(event.target.value, "#000000") },
                    "header-bg",
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </span>
            <span className="font-mono-code text-[10.5px] text-[var(--text-secondary)]">
              {safeBgColor}
            </span>
          </label>
        </div>

        <div className="flex items-center gap-3">
          <span className="w-[68px] shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
            Opacity
          </span>
          <div className="min-w-[100px] flex-1">
            <SliderBar
              ariaLabel="Ranking header opacity slider"
              min={0}
              max={100}
              step={1}
              value={backgroundOpacity}
              disabled={disabled}
              onChange={(val) =>
                onPatchBackdrop({ background_opacity: Math.round(val) }, "header-opacity")
              }
            />
          </div>
          <NumericStepper
            compact
            ariaLabel="Ranking header opacity"
            value={backgroundOpacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(background_opacity) =>
              onPatchBackdrop({ background_opacity }, "header-opacity")
            }
          />
        </div>

        <div className="flex items-center gap-3">
          <span className="w-[68px] shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
            Blur
          </span>
          <div className="min-w-[100px] flex-1">
            <SliderBar
              ariaLabel="Ranking header blur slider"
              min={0}
              max={32}
              step={1}
              value={blurPx}
              disabled={disabled}
              onChange={(val) => onPatchBackdrop({ blur_px: Math.round(val) }, "header-blur")}
            />
          </div>
          <NumericStepper
            compact
            ariaLabel="Ranking header blur"
            value={blurPx}
            min={0}
            max={32}
            step={2}
            unit="px"
            disabled={disabled}
            onChange={(blur_px) => onPatchBackdrop({ blur_px }, "header-blur")}
          />
        </div>

        <div className="flex items-center gap-3">
          <span className="w-[68px] shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
            Radius
          </span>
          <div className="min-w-[100px] flex-1">
            <SliderBar
              ariaLabel="Ranking header corner radius slider"
              min={0}
              max={32}
              step={1}
              value={cornerRadiusPx}
              disabled={disabled}
              onChange={(val) =>
                onPatchBackdrop({ corner_radius_px: Math.round(val) }, "header-radius")
              }
            />
          </div>
          <NumericStepper
            compact
            ariaLabel="Ranking header corner radius"
            value={cornerRadiusPx}
            min={0}
            max={32}
            step={2}
            unit="px"
            disabled={disabled}
            onChange={(corner_radius_px) =>
              onPatchBackdrop({ corner_radius_px }, "header-radius")
            }
          />
        </div>
      </div>
    </div>
  );
});
