import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import {
  computeDefaultRankNumberYPercent,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import type { RankingClipProperties } from "../../../lib/schemas/ranking";

const BADGE_COLOR_SWATCHES = ["#F59E0B", "#EF4444", "#3B82F6", "#10B981", "#FFFFFF"] as const;
const STROKE_COLOR_SWATCHES = ["#000000", "#FFFFFF", "#EF4444", "#F59E0B", "#1E3A8A"] as const;

interface ClipNumberAppearancePanelProps {
  rankNumber: number;
  totalSlots: number;
  isPersisted: boolean;
  properties: RankingClipProperties;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onUpdateAndCommitProps: (nextProps: RankingClipProperties) => void;
}

export function ClipNumberAppearancePanel({
  rankNumber,
  totalSlots,
  isPersisted,
  properties,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipNumberAppearancePanelProps) {
  const numberAppearance = properties.number_appearance;
  const effectiveDefaultY = computeDefaultRankNumberYPercent(
    Math.max(0, rankNumber - 1),
    Math.max(1, totalSlots),
  );
  const currentNumberY = numberAppearance.y_percent ?? effectiveDefaultY;

  return (
    <div className="space-y-2.5">
      {/* Row 1: Immutable Rank Number + Number Color & Bold + Number Size */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            Rank Number
          </span>
          <div className="mt-2 flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5">
            <span
              data-testid={`rank-${rankNumber}-immutable-identity`}
              className="font-mono-code text-[13px] font-extrabold text-[var(--track-ranking)]"
            >
              {rankNumber}.
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">Locked</span>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Number Color
            </span>
            <button
              type="button"
              disabled={!isPersisted}
              aria-label={`Toggle Video Rank ${rankNumber} number bold`}
              aria-pressed={numberAppearance.bold}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  number_appearance: {
                    ...numberAppearance,
                    bold: !numberAppearance.bold,
                  },
                })
              }
              className={[
                "inline-flex h-5 items-center rounded border px-1.5 text-[10px] font-bold transition-colors disabled:opacity-50",
                numberAppearance.bold
                  ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                  : "cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]",
              ].join(" ")}
            >
              B
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            {BADGE_COLOR_SWATCHES.map((hex) => {
              const active = numberAppearance.color.toUpperCase() === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  disabled={!isPersisted}
                  aria-label={`Set Video Rank ${rankNumber} badge color ${hex}`}
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateAndCommitProps({
                      ...properties,
                      number_appearance: { ...numberAppearance, color: hex },
                    })
                  }
                  style={{ backgroundColor: hex }}
                  className={[
                    "h-5 w-5 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                    active
                      ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                      : "border-white/25",
                  ].join(" ")}
                />
              );
            })}
            <label
              title="Custom number color"
              style={{
                backgroundColor: sanitizePreviewHexColor(numberAppearance.color, "#F59E0B"),
              }}
              className="relative ml-auto inline-flex h-5 w-6 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} number color`}
                value={sanitizePreviewHexColor(numberAppearance.color, "#F59E0B")}
                onChange={(event) => {
                  const nextHex = sanitizePreviewHexColor(event.target.value, "#F59E0B");
                  onUpdateAndCommitProps({
                    ...properties,
                    number_appearance: { ...numberAppearance, color: nextHex },
                  });
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--text-secondary)]">Number Size</span>
            <span className="font-mono-code text-[var(--text-secondary)]">
              {numberAppearance.size_percent}%
            </span>
          </div>
          <div className="mt-2">
            {isPersisted ? (
              <SliderBar
                ariaLabel={`Video Rank ${rankNumber} badge size`}
                min={25}
                max={200}
                step={5}
                value={numberAppearance.size_percent}
                onChange={(val) =>
                  onPropertiesChange({
                    ...properties,
                    number_appearance: {
                      ...numberAppearance,
                      size_percent: Math.round(val),
                    },
                  })
                }
                onCommit={(val) =>
                  onUpdateAndCommitProps({
                    ...properties,
                    number_appearance: {
                      ...numberAppearance,
                      size_percent: Math.round(val),
                    },
                  })
                }
              />
            ) : (
              <SliderBar percent={50} ariaLabel="Rank badge size (placeholder)" />
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Independent Number X/Y Position & Crisp Number Stroke */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Number Position
            </span>
            {numberAppearance.y_percent !== null ? (
              <button
                type="button"
                disabled={!isPersisted}
                onClick={() =>
                  onUpdateAndCommitProps({
                    ...properties,
                    number_appearance: { ...numberAppearance, y_percent: null },
                  })
                }
                className="cursor-pointer text-[10px] font-medium text-[var(--accent-primary-bright)] hover:underline disabled:opacity-50"
              >
                Auto Y
              </button>
            ) : (
              <span className="text-[10px] text-[var(--text-muted)]">Auto Y</span>
            )}
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">X</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} number X position`}
                value={numberAppearance.x_percent}
                min={0}
                max={100}
                step={2}
                unit="%"
                disabled={!isPersisted}
                onChange={(x_percent) =>
                  onPropertiesChange({
                    ...properties,
                    number_appearance: { ...numberAppearance, x_percent },
                  })
                }
                onCommit={(x_percent) =>
                  onUpdateAndCommitProps({
                    ...properties,
                    number_appearance: { ...numberAppearance, x_percent },
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Y</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} number Y position`}
                value={currentNumberY}
                min={0}
                max={100}
                step={2}
                unit="%"
                disabled={!isPersisted}
                onChange={(y_percent) =>
                  onPropertiesChange({
                    ...properties,
                    number_appearance: { ...numberAppearance, y_percent },
                  })
                }
                onCommit={(y_percent) =>
                  onUpdateAndCommitProps({
                    ...properties,
                    number_appearance: { ...numberAppearance, y_percent },
                  })
                }
              />
            </div>
          </div>
        </div>

        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Number Stroke
            </span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} number stroke thickness`}
              value={numberAppearance.stroke_width}
              min={0}
              max={12}
              step={1}
              unit="px"
              disabled={!isPersisted}
              onChange={(stroke_width) =>
                onPropertiesChange({
                  ...properties,
                  number_appearance: { ...numberAppearance, stroke_width },
                })
              }
              onCommit={(stroke_width) =>
                onUpdateAndCommitProps({
                  ...properties,
                  number_appearance: { ...numberAppearance, stroke_width },
                })
              }
            />
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            {STROKE_COLOR_SWATCHES.map((hex) => {
              const active = numberAppearance.stroke_color.toUpperCase() === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  disabled={!isPersisted}
                  aria-label={`Set Video Rank ${rankNumber} number stroke color ${hex}`}
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateAndCommitProps({
                      ...properties,
                      number_appearance: { ...numberAppearance, stroke_color: hex },
                    })
                  }
                  style={{ backgroundColor: hex }}
                  className={[
                    "h-5 w-5 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                    active
                      ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                      : "border-white/25",
                  ].join(" ")}
                />
              );
            })}
            <label
              title="Custom number stroke color"
              style={{
                backgroundColor: sanitizePreviewHexColor(numberAppearance.stroke_color, "#000000"),
              }}
              className="relative ml-auto inline-flex h-5 w-8 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} number stroke color`}
                value={sanitizePreviewHexColor(numberAppearance.stroke_color, "#000000")}
                onChange={(event) => {
                  const nextHex = sanitizePreviewHexColor(event.target.value, "#000000");
                  onUpdateAndCommitProps({
                    ...properties,
                    number_appearance: { ...numberAppearance, stroke_color: nextHex },
                  });
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
