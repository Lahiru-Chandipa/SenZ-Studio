import { memo } from "react";
import { RotateCcw } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { sanitizePreviewHexColor } from "../../../lib/composition/rankingComposition";
import { DEFAULT_RANKING_HEADER_STYLE } from "../../../lib/schemas/ranking";

const STROKE_SWATCHES = ["#000000", "#FFFFFF", "#EF4444", "#FACC15", "#1E3A8A"] as const;

export interface RankingTitleStrokeSettingsProps {
  strokeColor: string;
  strokeWidth: number;
  disabled: boolean;
  onStrokeColorChange: (hex: string, coalesceTag?: string) => void;
  onStrokeWidthChange: (width: number, coalesceTag?: string) => void;
  onResetStroke: () => void;
}

/**
 * Organized Title Stroke control group (Color picker + swatches, Slider + Numeric Stepper, Reset).
 */
export const RankingTitleStrokeSettings = memo(function RankingTitleStrokeSettings({
  strokeColor,
  strokeWidth,
  disabled,
  onStrokeColorChange,
  onStrokeWidthChange,
  onResetStroke,
}: RankingTitleStrokeSettingsProps) {
  const safeStrokeColor = sanitizePreviewHexColor(strokeColor, "#000000");
  const isDefault =
    safeStrokeColor === DEFAULT_RANKING_HEADER_STYLE.stroke_color &&
    strokeWidth === DEFAULT_RANKING_HEADER_STYLE.stroke_width;

  return (
    <div
      aria-label="Title Stroke"
      className="mt-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--text-primary)]">Title Stroke</span>
        <button
          type="button"
          disabled={disabled || isDefault}
          aria-label="Reset title stroke"
          title="Reset title stroke to default"
          onClick={onResetStroke}
          className="inline-flex h-5.5 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.8} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* Stroke Color Row */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
        <div className="flex items-center gap-1.5">
          {STROKE_SWATCHES.map((hex) => {
            const active = safeStrokeColor === hex;
            return (
              <button
                key={hex}
                type="button"
                disabled={disabled}
                aria-label={`Set ranking title stroke color ${hex}`}
                aria-pressed={active}
                onClick={() => onStrokeColorChange(hex)}
                style={{ backgroundColor: hex }}
                className={[
                  "h-4 w-4 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                  active
                    ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                    : "border-white/30",
                ].join(" ")}
              />
            );
          })}
          <label
            title="Custom title stroke color"
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2"
          >
            <span
              className="relative inline-flex h-3.5 w-3.5 shrink-0 overflow-hidden rounded-full border border-white/40"
              style={{ backgroundColor: safeStrokeColor }}
            >
              <input
                type="color"
                disabled={disabled}
                aria-label="Ranking title stroke color"
                value={safeStrokeColor}
                onChange={(event) =>
                  onStrokeColorChange(
                    sanitizePreviewHexColor(event.target.value, "#000000"),
                    "stroke-color",
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </span>
            <span className="font-mono-code text-[10px] text-[var(--text-secondary)]">
              {safeStrokeColor}
            </span>
          </label>
        </div>
      </div>

      {/* Stroke Thickness Row (Slider + Numeric Stepper) */}
      <div className="mt-2.5 flex items-center gap-3">
        <span className="w-[68px] shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
          Thickness
        </span>
        <div className="min-w-[100px] flex-1">
          <SliderBar
            ariaLabel="Ranking title stroke slider"
            min={0}
            max={12}
            step={1}
            value={strokeWidth}
            disabled={disabled}
            onChange={(val) => onStrokeWidthChange(Math.round(val), "stroke-width")}
          />
        </div>
        <NumericStepper
          compact
          ariaLabel="Ranking title stroke thickness"
          value={strokeWidth}
          min={0}
          max={12}
          step={1}
          unit="px"
          disabled={disabled}
          onChange={(val) => onStrokeWidthChange(val, "stroke-width")}
        />
      </div>
    </div>
  );
});
