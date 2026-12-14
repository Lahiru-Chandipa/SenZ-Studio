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
  ClipTitleStyle,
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

interface ClipTitleBubbleTabProps {
  rankNumber: number;
  isPersisted: boolean;
  titleStyle: ClipTitleStyle;
  onBackgroundChange: (
    patch: Partial<ClipTextBackground>,
    commit: boolean,
    extraStylePatch?: Partial<ClipTitleStyle>,
  ) => void;
  onAlignmentChange: (alignment: HeaderAlignment) => void;
  onResetBubble: () => void;
}

export function ClipTitleBubbleTab({
  rankNumber,
  isPersisted,
  titleStyle,
  onBackgroundChange,
  onAlignmentChange,
  onResetBubble,
}: ClipTitleBubbleTabProps) {
  const bg = titleStyle.background;
  const enabled = bg?.enabled ?? false;
  const style: TextBackgroundStyle = bg?.style ?? "pill";
  const color = sanitizePreviewHexColor(bg?.color ?? "#000000", "#000000");
  const opacity = bg?.opacity ?? 85;
  const radius = bg?.corner_radius_px ?? 12;
  const padX = bg?.padding_x_px ?? 14;
  const padY = bg?.padding_y_px ?? 6;
  const offsetX = bg?.offset_x_px ?? 0;
  const offsetY = bg?.offset_y_px ?? 0;

  const handleApplyPreset = (preset: BubbleStylePreset) => {
    onBackgroundChange(
      preset.background,
      true,
      preset.textColor ? { color: preset.textColor } : undefined,
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Header Enable + Reset */}
      <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="block text-[11.5px] font-medium text-[var(--text-primary)]">
              Text Bubble & Pill Backdrop
            </span>
            <span className="block text-[10px] text-[var(--text-muted)]">
              Synced with Effects → Background
            </span>
          </div>
          <div className="flex items-center gap-2">
            {enabled ? (
              <button
                type="button"
                disabled={!isPersisted}
                aria-label={`Reset Video Rank ${rankNumber} text bubble`}
                onClick={onResetBubble}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : null}
            <ToggleSwitch
              checked={enabled}
              disabled={!isPersisted}
              ariaLabel={`Enable Video Rank ${rankNumber} text bubble`}
              onChange={(checked) => onBackgroundChange({ enabled: checked }, true)}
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
                  disabled={!isPersisted}
                  aria-label={`Apply Video Rank ${rankNumber} bubble preset ${preset.label}`}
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
                  disabled={!isPersisted}
                  aria-label={`Set Video Rank ${rankNumber} bubble style ${opt.label}`}
                  aria-pressed={active}
                  onClick={() =>
                    onBackgroundChange({ enabled: true, style: opt.value }, true)
                  }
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
                  disabled={!isPersisted}
                  aria-label={`Set Video Rank ${rankNumber} bubble color ${hex}`}
                  aria-pressed={active}
                  onClick={() => onBackgroundChange({ enabled: true, color: hex }, true)}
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
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} bubble custom color`}
                value={color}
                onChange={(event) =>
                  onBackgroundChange(
                    {
                      enabled: true,
                      color: sanitizePreviewHexColor(event.target.value, "#000000"),
                    },
                    true,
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
            ariaLabel={`Video Rank ${rankNumber} bubble opacity`}
            min={0}
            max={100}
            step={1}
            value={opacity}
            disabled={!isPersisted}
            onChange={(val) => onBackgroundChange({ enabled: true, opacity: Math.round(val) }, false)}
            onCommit={(val) => onBackgroundChange({ enabled: true, opacity: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} bubble opacity value`}
            value={opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(val) => onBackgroundChange({ enabled: true, opacity: val }, false)}
            onCommit={(val) => onBackgroundChange({ enabled: true, opacity: val }, true)}
          />
        </div>

        {/* Rounded Corners */}
        <div className="grid grid-cols-[88px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Radius</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} bubble corner radius`}
            min={0}
            max={64}
            step={1}
            value={radius}
            disabled={!isPersisted}
            onChange={(val) =>
              onBackgroundChange({ enabled: true, corner_radius_px: Math.round(val) }, false)
            }
            onCommit={(val) =>
              onBackgroundChange({ enabled: true, corner_radius_px: Math.round(val) }, true)
            }
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} bubble corner radius value`}
            value={radius}
            min={0}
            max={64}
            step={2}
            unit="px"
            disabled={!isPersisted}
            onChange={(val) => onBackgroundChange({ enabled: true, corner_radius_px: val }, false)}
            onCommit={(val) => onBackgroundChange({ enabled: true, corner_radius_px: val }, true)}
          />
        </div>

        {/* Horizontal & Vertical Padding */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pad X</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} bubble horizontal padding`}
              value={padX}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(val) => onBackgroundChange({ enabled: true, padding_x_px: val }, false)}
              onCommit={(val) => onBackgroundChange({ enabled: true, padding_x_px: val }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pad Y</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} bubble vertical padding`}
              value={padY}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(val) => onBackgroundChange({ enabled: true, padding_y_px: val }, false)}
              onCommit={(val) => onBackgroundChange({ enabled: true, padding_y_px: val }, true)}
            />
          </div>
        </div>

        {/* X & Y Offset */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Offset X</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} bubble X offset`}
              value={offsetX}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(val) => onBackgroundChange({ enabled: true, offset_x_px: val }, false)}
              onCommit={(val) => onBackgroundChange({ enabled: true, offset_x_px: val }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Offset Y</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} bubble Y offset`}
              value={offsetY}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(val) => onBackgroundChange({ enabled: true, offset_y_px: val }, false)}
              onCommit={(val) => onBackgroundChange({ enabled: true, offset_y_px: val }, true)}
            />
          </div>
        </div>

        {/* Text Alignment inside Bubble */}
        <div className="grid grid-cols-[88px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Align</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            {ALIGNMENT_OPTIONS.map(({ value, label, Icon }) => {
              const active = titleStyle.alignment === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={!isPersisted}
                  aria-label={`Align Video Rank ${rankNumber} bubble text ${label}`}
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
