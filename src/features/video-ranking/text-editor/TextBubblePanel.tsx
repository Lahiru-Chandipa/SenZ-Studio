import { AlignCenter, AlignLeft, AlignRight, RotateCcw } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import { sanitizePreviewHexColor } from "../../../lib/composition/rankingComposition";
import {
  BUBBLE_STYLE_PRESETS,
  type BubbleStylePreset,
} from "../../../lib/composition/textPresets";
import type {
  ClipTextBackground,
  HeaderAlignment,
  TextBackgroundStyle,
} from "../../../lib/schemas/ranking";

const BUBBLE_COLOR_SWATCHES = [
  "#000000",
  "#181B24",
  "#FFFFFF",
  "#FACC15",
  "#3B5BFF",
  "#EF4444",
] as const;

const BUBBLE_LAYOUT_OPTIONS: readonly { value: TextBackgroundStyle; label: string }[] = [
  { value: "box", label: "Box" },
  { value: "pill", label: "Pill" },
  { value: "line", label: "Per-Line" },
];

const ALIGNMENT_OPTIONS: readonly {
  value: HeaderAlignment;
  label: string;
  Icon: typeof AlignLeft;
}[] = [
  { value: "left", label: "left", Icon: AlignLeft },
  { value: "center", label: "center", Icon: AlignCenter },
  { value: "right", label: "right", Icon: AlignRight },
];

export interface TextBubblePanelProps {
  ariaScope: string;
  disabled: boolean;
  background: ClipTextBackground | null | undefined;
  alignment: HeaderAlignment;
  onBackgroundChange: (
    patch: Partial<ClipTextBackground>,
    coalesceTag?: string,
    optionalTextColor?: string,
  ) => void;
  onAlignmentChange: (alignment: HeaderAlignment) => void;
  onResetBubble: () => void;
}

/**
 * Shared, context-agnostic Bubble & Pill Backdrop editor reusing `BUBBLE_STYLE_PRESETS`.
 */
export function TextBubblePanel({
  ariaScope,
  disabled,
  background,
  alignment,
  onBackgroundChange,
  onAlignmentChange,
  onResetBubble,
}: TextBubblePanelProps) {
  const enabled = background?.enabled ?? false;
  const style: TextBackgroundStyle = background?.style ?? "pill";
  const color = sanitizePreviewHexColor(background?.color ?? "#000000", "#000000");
  const opacity = background?.opacity ?? 85;
  const radius = background?.corner_radius_px ?? 12;
  const padX = background?.padding_x_px ?? 14;
  const padY = background?.padding_y_px ?? 6;
  const offsetX = background?.offset_x_px ?? 0;
  const offsetY = background?.offset_y_px ?? 0;

  const handleApplyPreset = (preset: BubbleStylePreset) => {
    onBackgroundChange(preset.background, undefined, preset.textColor);
  };

  return (
    <div className="space-y-2.5">
      {/* Header Enable + Reset */}
      <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="block text-[11.5px] font-medium text-[var(--text-primary)]">
              Text Bubble &amp; Pill Backdrop
            </span>
            <span className="block text-[10px] text-[var(--text-muted)]">
              Synced with Effects → Background
            </span>
          </div>
          <div className="flex items-center gap-2">
            {enabled ? (
              <button
                type="button"
                disabled={disabled}
                aria-label={`Reset ${ariaScope} text bubble`}
                onClick={onResetBubble}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : null}
            <ToggleSwitch
              checked={enabled}
              disabled={disabled}
              ariaLabel={`Enable ${ariaScope} text bubble`}
              onChange={(checked) => onBackgroundChange({ enabled: checked })}
            />
          </div>
        </div>

        {/* Visual Bubble Presets */}
        <div className="mt-3">
          <span className="mb-1.5 block text-[10.5px] font-medium text-[var(--text-secondary)]">
            Bubble Presets
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {BUBBLE_STYLE_PRESETS.map((preset) => {
              const isSelected =
                enabled &&
                style === preset.background.style &&
                color.toUpperCase() === (preset.background.color ?? "#000000").toUpperCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={disabled}
                  aria-label={`Apply ${ariaScope} bubble preset ${preset.label}`}
                  aria-pressed={isSelected}
                  onClick={() => handleApplyPreset(preset)}
                  className={[
                    "flex h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-[7px] border bg-[var(--bg-panel)] px-2 transition-colors disabled:opacity-50",
                    isSelected
                      ? "border-[var(--accent-primary-bright)] ring-1 ring-[var(--accent-primary-bright)]/50"
                      : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
                  ].join(" ")}
                >
                  <span
                    style={{
                      backgroundColor: preset.background.color,
                      color: preset.textColor ?? "#FFFFFF",
                      borderRadius: `${Math.min(10, preset.background.corner_radius_px ?? 8)}px`,
                    }}
                    className="px-2 py-0.5 text-[10px] font-bold leading-none"
                  >
                    Aa
                  </span>
                  <span className="text-[9.5px] text-[var(--text-muted)]">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Detailed Bubble Styling Controls */}
      <div
        className={[
          "space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 transition-opacity",
          enabled ? "opacity-100" : "opacity-65",
        ].join(" ")}
      >
        {/* Shape Mode */}
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Style</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            {BUBBLE_LAYOUT_OPTIONS.map((opt) => {
              const active = style === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  aria-label={`Set ${ariaScope} bubble style ${opt.label}`}
                  aria-pressed={active}
                  onClick={() => onBackgroundChange({ enabled: true, style: opt.value })}
                  className={[
                    "h-6 cursor-pointer rounded-[4px] px-2.5 text-[11px] font-medium transition-colors disabled:opacity-50",
                    active
                      ? "bg-[var(--accent-primary)] text-white"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                  ].join(" ")}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Color */}
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {BUBBLE_COLOR_SWATCHES.map((hex) => {
              const active = color === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  disabled={disabled}
                  aria-label={`Set ${ariaScope} bubble color ${hex}`}
                  aria-pressed={active}
                  onClick={() => onBackgroundChange({ enabled: true, color: hex })}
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
              title="Custom bubble color"
              style={{ backgroundColor: color }}
              className="relative ml-auto inline-flex h-5 w-7 shrink-0 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={disabled}
                aria-label={`${ariaScope} bubble custom color`}
                value={color}
                onChange={(event) =>
                  onBackgroundChange(
                    {
                      enabled: true,
                      color: sanitizePreviewHexColor(event.target.value, "#000000"),
                    },
                    "bubble-color",
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
          </div>
        </div>

        {/* Opacity */}
        <div className="grid grid-cols-[88px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Opacity</span>
          <SliderBar
            ariaLabel={`${ariaScope} bubble opacity`}
            min={0}
            max={100}
            step={1}
            value={opacity}
            disabled={disabled}
            onChange={(val) =>
              onBackgroundChange({ enabled: true, opacity: Math.round(val) }, "bubble-opacity")
            }
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} bubble opacity value`}
            value={opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(val) => onBackgroundChange({ enabled: true, opacity: val }, "bubble-opacity")}
          />
        </div>

        {/* Rounded Corners */}
        <div className="grid grid-cols-[88px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Radius</span>
          <SliderBar
            ariaLabel={`${ariaScope} bubble corner radius`}
            min={0}
            max={64}
            step={1}
            value={radius}
            disabled={disabled}
            onChange={(val) =>
              onBackgroundChange(
                { enabled: true, corner_radius_px: Math.round(val) },
                "bubble-radius",
              )
            }
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} bubble corner radius value`}
            value={radius}
            min={0}
            max={64}
            step={2}
            unit="px"
            disabled={disabled}
            onChange={(val) =>
              onBackgroundChange({ enabled: true, corner_radius_px: val }, "bubble-radius")
            }
          />
        </div>

        {/* Horizontal & Vertical Padding */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pad X</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} bubble horizontal padding`}
              value={padX}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(val) =>
                onBackgroundChange({ enabled: true, padding_x_px: val }, "bubble-padx")
              }
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pad Y</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} bubble vertical padding`}
              value={padY}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(val) =>
                onBackgroundChange({ enabled: true, padding_y_px: val }, "bubble-pady")
              }
            />
          </div>
        </div>

        {/* X & Y Offset */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Offset X</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} bubble X offset`}
              value={offsetX}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(val) =>
                onBackgroundChange({ enabled: true, offset_x_px: val }, "bubble-offx")
              }
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Offset Y</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} bubble Y offset`}
              value={offsetY}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(val) =>
                onBackgroundChange({ enabled: true, offset_y_px: val }, "bubble-offy")
              }
            />
          </div>
        </div>

        {/* Alignment inside Bubble */}
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Align</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            {ALIGNMENT_OPTIONS.map(({ value, label, Icon }) => {
              const active = alignment === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-label={`Align ${ariaScope} bubble text ${label}`}
                  aria-pressed={active}
                  onClick={() => onAlignmentChange(value)}
                  className={[
                    "inline-flex h-6 w-8 cursor-pointer items-center justify-center rounded-[4px] transition-colors disabled:opacity-50",
                    active
                      ? "bg-[var(--accent-primary)] text-white"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                  ].join(" ")}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
