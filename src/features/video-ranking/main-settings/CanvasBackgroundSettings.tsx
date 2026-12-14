import { memo } from "react";
import { RotateCcw } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import {
  SegmentedControl,
  type SegmentedOption,
} from "../../../components/ui/SegmentedControl";
import { SliderBar } from "../../../components/ui/SliderBar";
import {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import type { BackgroundMode, CanvasBackgroundSettings } from "../../../lib/schemas/ranking";

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

const BACKGROUND_MODE_OPTIONS: readonly SegmentedOption<BackgroundMode>[] = [
  { value: "blurred", label: "Blurred", testId: "general-bg-mode-blurred" },
  { value: "solid", label: "Solid", testId: "general-bg-mode-solid" },
  { value: "original", label: "Original", testId: "general-bg-mode-original" },
];

const BACKGROUND_COLOR_SWATCHES = [
  "#2B2A2A",
  "#000000",
  "#111827",
  "#1E293B",
  "#1E3A8A",
  "#3F3F46",
  "#FFFFFF",
] as const;

const BLUR_LEVEL_PRESETS: readonly { value: number; label: string; blurPreviewPx: number }[] = [
  { value: 25, label: "25%", blurPreviewPx: 1.5 },
  { value: 50, label: "50%", blurPreviewPx: 3 },
  { value: 75, label: "75%", blurPreviewPx: 5 },
  { value: 100, label: "100%", blurPreviewPx: 8 },
];

export interface GlobalBackgroundColorFieldProps {
  backgroundColor: string;
  disabled?: boolean;
  onBackgroundColorChange: (next: string) => void;
}

/**
 * Global Background hex colour field + native colour picker preview swatch.
 * Controls `project_config.background_color` without modifying per-clip overrides.
 */
export const GlobalBackgroundColorField = memo(function GlobalBackgroundColorField({
  backgroundColor,
  disabled = false,
  onBackgroundColorChange,
}: GlobalBackgroundColorFieldProps) {
  const safeSwatchColor = HEX_COLOR_PATTERN.test(backgroundColor)
    ? backgroundColor.toUpperCase()
    : DEFAULT_PREVIEW_BACKGROUND_COLOR;

  return (
    <div>
      <label
        htmlFor="general-background-color"
        className="block text-[11px] font-medium text-[var(--text-secondary)]"
      >
        Background
      </label>
      <div className="mt-1.5 flex h-9 items-center gap-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 focus-within:border-[var(--border-focus)]">
        <label
          title="Pick canvas background color"
          className="relative inline-flex h-4 w-4 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
          style={{ backgroundColor: safeSwatchColor }}
        >
          <input
            type="color"
            disabled={disabled}
            aria-label="Canvas background color picker"
            value={safeSwatchColor}
            onChange={(event) =>
              onBackgroundColorChange(
                sanitizePreviewHexColor(event.target.value, DEFAULT_PREVIEW_BACKGROUND_COLOR),
              )
            }
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
        </label>
        <input
          id="general-background-color"
          type="text"
          disabled={disabled}
          value={backgroundColor}
          onChange={(event) => onBackgroundColorChange(event.target.value)}
          maxLength={7}
          placeholder="#2B2A2A"
          className="font-mono-code w-full bg-transparent text-[12px] uppercase text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-60"
        />
      </div>
    </div>
  );
});

export interface CanvasBackgroundSettingsPanelProps {
  canvasBackground: CanvasBackgroundSettings;
  backgroundColor: string;
  disabled?: boolean;
  bgControlsDisabled?: boolean;
  onModeChange: (mode: BackgroundMode) => void;
  onBlurIntensityChange: (blurIntensity: number) => void;
  onSelectColorSwatch: (hex: string) => void;
  onReset: () => void;
}

/**
 * Organized global Canvas Background control panel (`Blurred` / `Solid` / `Original`,
 * colour swatches, Reset action, and visual Blur Intensity presets + slider/stepper).
 */
export const CanvasBackgroundSettingsPanel = memo(function CanvasBackgroundSettingsPanel({
  canvasBackground,
  backgroundColor,
  disabled = false,
  bgControlsDisabled = false,
  onModeChange,
  onBlurIntensityChange,
  onSelectColorSwatch,
  onReset,
}: CanvasBackgroundSettingsPanelProps) {
  const safeSwatchColor = HEX_COLOR_PATTERN.test(backgroundColor)
    ? backgroundColor.toUpperCase()
    : DEFAULT_PREVIEW_BACKGROUND_COLOR;

  return (
    <div
      aria-label="Canvas Background"
      className="mt-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--text-primary)]">
            Canvas Background
          </span>
          <SegmentedControl
            ariaLabel="Canvas background mode"
            value={canvasBackground.mode}
            options={BACKGROUND_MODE_OPTIONS}
            disabled={bgControlsDisabled}
            onChange={onModeChange}
          />
        </div>

        <button
          type="button"
          disabled={bgControlsDisabled}
          aria-label="Reset canvas background to default"
          title="Restore default global canvas background without affecting clips"
          onClick={onReset}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {/* Mode Description & Colour Swatches */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Presets</span>
          {BACKGROUND_COLOR_SWATCHES.map((hex) => {
            const active = safeSwatchColor === hex;
            return (
              <button
                key={hex}
                type="button"
                disabled={disabled}
                aria-label={`Set canvas background color ${hex}`}
                aria-pressed={active}
                onClick={() => onSelectColorSwatch(hex)}
                style={{ backgroundColor: hex }}
                className={[
                  "h-4.5 w-4.5 shrink-0 cursor-pointer rounded-[5px] border transition-transform disabled:opacity-50",
                  active
                    ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                    : "border-white/25 hover:border-white/55",
                ].join(" ")}
              />
            );
          })}
        </div>
        <span className="text-[10px] text-[var(--text-muted)]">
          {canvasBackground.mode === "blurred"
            ? "Active clip mirrors blurred behind sharp foreground"
            : canvasBackground.mode === "original"
              ? "Original unmodified dark canvas matte"
              : "Global solid colour fill (clip overrides stay intact)"}
        </span>
      </div>

      {/* Blur Intensity Controls (shown when Blurred mode is active) */}
      {canvasBackground.mode === "blurred" ? (
        <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center gap-3">
            <span className="w-[82px] shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
              Blur Intensity
            </span>
            <div className="min-w-[100px] flex-1">
              <SliderBar
                ariaLabel="Canvas background blur intensity"
                min={0}
                max={100}
                step={1}
                value={canvasBackground.blur_intensity}
                disabled={bgControlsDisabled}
                onChange={(val) => onBlurIntensityChange(Math.round(val))}
              />
            </div>
            <NumericStepper
              compact
              ariaLabel="Canvas background blur intensity value"
              value={canvasBackground.blur_intensity}
              min={0}
              max={100}
              step={5}
              unit="%"
              disabled={bgControlsDisabled}
              onChange={onBlurIntensityChange}
            />
          </div>

          {/* 4 Visual Blur Level Preset Tiles */}
          <div className="grid grid-cols-4 gap-2">
            {BLUR_LEVEL_PRESETS.map(({ value, label, blurPreviewPx }) => {
              const active = canvasBackground.blur_intensity === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={bgControlsDisabled}
                  aria-label={`Set canvas blur intensity to ${label}`}
                  aria-pressed={active}
                  onClick={() => onBlurIntensityChange(value)}
                  className={[
                    "group relative flex h-11 cursor-pointer flex-col items-center justify-end overflow-hidden rounded-[7px] border p-1 transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-50",
                    active
                      ? "border-[var(--accent-primary-bright)] ring-1 ring-[var(--accent-primary-bright)]"
                      : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
                  ].join(" ")}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      background:
                        "radial-gradient(circle at 30% 30%, #5b82ff 0%, #1d253a 55%, #0b0e18 100%)",
                      filter: `blur(${blurPreviewPx}px)`,
                      transform: "scale(1.2)",
                    }}
                    className="pointer-events-none absolute inset-0"
                  />
                  <span className="font-mono-code relative z-10 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
});
