import { RotateCcw } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  resetClipBackgroundOverride,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import type {
  BackgroundMode,
  CanvasBackgroundSettings,
  ClipBackgroundOverride,
  RankingClipProperties,
} from "../../../lib/schemas/ranking";

const CLIP_BACKGROUND_MODES: readonly { value: BackgroundMode; label: string }[] = [
  { value: "blurred", label: "Blurred" },
  { value: "solid", label: "Solid" },
  { value: "original", label: "Original" },
];

const BG_COLOR_SWATCHES = ["#2B2A2A", "#000000", "#111827", "#1E3A8A", "#FFFFFF"] as const;

function formatModeLabel(mode: BackgroundMode): string {
  return mode[0]!.toUpperCase() + mode.slice(1);
}

interface ClipBackgroundPanelProps {
  rankNumber: number;
  isPersisted: boolean;
  properties: RankingClipProperties;
  globalBackground: CanvasBackgroundSettings;
  globalBackgroundColor: string;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onUpdateAndCommitProps: (nextProps: RankingClipProperties) => void;
}

export function ClipBackgroundPanel({
  rankNumber,
  isPersisted,
  properties,
  globalBackground,
  globalBackgroundColor,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipBackgroundPanelProps) {
  const bgOverride = properties.background_override ?? null;
  const inheritsGlobalBackground = bgOverride === null || bgOverride.inherit_global;
  const effectiveOverrideMode: BackgroundMode = bgOverride?.mode ?? globalBackground.mode;
  const effectiveOverrideBlur = bgOverride?.blur_intensity ?? globalBackground.blur_intensity;
  const effectiveOverrideColor = sanitizePreviewHexColor(
    bgOverride?.solid_color ?? globalBackgroundColor,
    DEFAULT_PREVIEW_BACKGROUND_COLOR,
  );

  const patchClipBackgroundOverride = (patch: Partial<ClipBackgroundOverride>, commit: boolean) => {
    const nextOverride: ClipBackgroundOverride = {
      inherit_global: false,
      mode: effectiveOverrideMode,
      blur_intensity: effectiveOverrideBlur,
      solid_color: effectiveOverrideColor,
      fill_mode: bgOverride?.fill_mode ?? globalBackground.fill_mode,
      ...patch,
    };
    const nextProps: RankingClipProperties = {
      ...properties,
      background_override: nextOverride,
    };
    if (commit) {
      onUpdateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  const handleToggleInheritGlobalBackground = (inheritGlobal: boolean) => {
    if (inheritGlobal) {
      onUpdateAndCommitProps(resetClipBackgroundOverride(properties));
      return;
    }
    patchClipBackgroundOverride(
      {
        inherit_global: false,
        mode: globalBackground.mode,
        blur_intensity: globalBackground.blur_intensity,
        solid_color: sanitizePreviewHexColor(
          globalBackgroundColor,
          DEFAULT_PREVIEW_BACKGROUND_COLOR,
        ),
        fill_mode: globalBackground.fill_mode,
      },
      true,
    );
  };

  return (
    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Clip Background Override
          </span>
          <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
            {inheritsGlobalBackground
              ? `Inheriting Global (${formatModeLabel(globalBackground.mode)})`
              : `Custom (${formatModeLabel(effectiveOverrideMode)})`}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {!inheritsGlobalBackground ? (
            <button
              type="button"
              disabled={!isPersisted}
              aria-label={`Reset Video Rank ${rankNumber} background to global`}
              onClick={() => onUpdateAndCommitProps(resetClipBackgroundOverride(properties))}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
              <span>Reset to Global</span>
            </button>
          ) : null}
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Inherit Global</span>
            <ToggleSwitch
              checked={inheritsGlobalBackground}
              disabled={!isPersisted}
              ariaLabel={`Inherit global background for Video Rank ${rankNumber}`}
              onChange={handleToggleInheritGlobalBackground}
            />
          </div>
        </div>
      </div>

      {!inheritsGlobalBackground ? (
        <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={`Video Rank ${rankNumber} background mode`}
              className="inline-flex h-7 items-center gap-0.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5"
            >
              {CLIP_BACKGROUND_MODES.map(({ value, label }) => {
                const active = effectiveOverrideMode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Set Video Rank ${rankNumber} background mode ${label}`}
                    aria-pressed={active}
                    onClick={() => patchClipBackgroundOverride({ mode: value }, true)}
                    className={[
                      "h-6 cursor-pointer rounded-[5px] px-2.5 text-[11px] font-medium transition-colors disabled:opacity-50",
                      active
                        ? "bg-[var(--accent-primary)] text-white"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {BG_COLOR_SWATCHES.map((hex) => {
                const active = effectiveOverrideColor === hex;
                return (
                  <button
                    key={hex}
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Set Video Rank ${rankNumber} background color ${hex}`}
                    aria-pressed={active}
                    onClick={() => patchClipBackgroundOverride({ solid_color: hex }, true)}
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
                title="Custom clip background color"
                style={{ backgroundColor: effectiveOverrideColor }}
                className="relative inline-flex h-4 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/45"
              >
                <input
                  type="color"
                  disabled={!isPersisted}
                  aria-label={`Video Rank ${rankNumber} custom background color`}
                  value={effectiveOverrideColor}
                  onChange={(event) =>
                    patchClipBackgroundOverride(
                      {
                        solid_color: sanitizePreviewHexColor(
                          event.target.value,
                          DEFAULT_PREVIEW_BACKGROUND_COLOR,
                        ),
                      },
                      true,
                    )
                  }
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                />
              </label>
            </div>
          </div>

          {effectiveOverrideMode === "blurred" ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">
                Blur Intensity
              </span>
              <div className="min-w-[120px] flex-1">
                <SliderBar
                  ariaLabel={`Video Rank ${rankNumber} background blur intensity`}
                  min={0}
                  max={100}
                  step={1}
                  value={effectiveOverrideBlur}
                  disabled={!isPersisted}
                  onChange={(val) =>
                    patchClipBackgroundOverride({ blur_intensity: Math.round(val) }, false)
                  }
                  onCommit={(val) =>
                    patchClipBackgroundOverride({ blur_intensity: Math.round(val) }, true)
                  }
                />
              </div>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} background blur intensity value`}
                value={effectiveOverrideBlur}
                min={0}
                max={100}
                step={5}
                unit="%"
                disabled={!isPersisted}
                onChange={(blur_intensity) =>
                  patchClipBackgroundOverride({ blur_intensity }, false)
                }
                onCommit={(blur_intensity) =>
                  patchClipBackgroundOverride({ blur_intensity }, true)
                }
              />
            </div>
          ) : null}
        </div>
      ) : (
        <p className="mt-2 text-[10.5px] text-[var(--text-muted)]">
          Using project-wide Canvas Background from General Setting. Turn off Inherit Global to
          customize this clip only.
        </p>
      )}
    </div>
  );
}
