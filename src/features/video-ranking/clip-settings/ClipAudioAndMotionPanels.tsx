import { RotateCcw } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import {
  ENTER_ANIMATION_PRESETS,
  TRANSITION_KIND_PRESETS,
  type RankingClipProperties,
} from "../../../lib/schemas/ranking";

function formatPresetLabel(raw: string): string {
  return raw
    .split("_")
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(" ");
}

interface ClipPanelBaseProps {
  rankNumber: number;
  isPersisted: boolean;
  properties: RankingClipProperties;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onUpdateAndCommitProps: (nextProps: RankingClipProperties) => void;
}

export function ClipVoiceoverPanel({
  rankNumber,
  isPersisted,
  properties,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipPanelBaseProps) {
  const voiceoverPercent = Math.round(properties.voiceover_volume * 100);

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] p-3">
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          Local Voiceover Track
        </span>
        <span className="mt-1 block text-[11px] text-[var(--text-muted)]">
          Attach local WAV/MP3 narration — scheduled for Milestone 5 audio mixing.
        </span>
      </div>

      <div className="space-y-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-[var(--text-secondary)]">Voiceover Volume</span>
          <div className="flex items-center gap-1.5">
            <span className="font-mono-code text-[var(--text-secondary)]">
              {voiceoverPercent}%
            </span>
            <button
              type="button"
              disabled={!isPersisted}
              aria-label={`Reset Video Rank ${rankNumber} voiceover volume`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  voiceover_volume: 1.0,
                })
              }
              className="inline-flex h-5 cursor-pointer items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1">
            {isPersisted ? (
              <SliderBar
                ariaLabel={`Video Rank ${rankNumber} voiceover volume`}
                min={0}
                max={200}
                step={5}
                value={voiceoverPercent}
                onChange={(val) =>
                  onPropertiesChange({
                    ...properties,
                    voiceover_volume: Number((val / 100).toFixed(2)),
                  })
                }
                onCommit={(val) =>
                  onUpdateAndCommitProps({
                    ...properties,
                    voiceover_volume: Number((val / 100).toFixed(2)),
                  })
                }
              />
            ) : (
              <SliderBar percent={100} ariaLabel="Voiceover volume (placeholder)" />
            )}
          </div>
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} voiceover volume value`}
            value={voiceoverPercent}
            min={0}
            max={200}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(val) =>
              onPropertiesChange({
                ...properties,
                voiceover_volume: Number((val / 100).toFixed(2)),
              })
            }
            onCommit={(val) =>
              onUpdateAndCommitProps({
                ...properties,
                voiceover_volume: Number((val / 100).toFixed(2)),
              })
            }
          />
        </div>
      </div>
    </div>
  );
}

export function ClipAnimationTransitionPanel({
  rankNumber,
  isPersisted,
  properties,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipPanelBaseProps) {
  const anim = properties.animation_transition;
  const durationMs = anim.duration_ms ?? 350;
  const delayMs = anim.delay_ms ?? 0;
  const transitionDurationMs = anim.transition_duration_ms ?? 300;

  const patchAnim = (
    patch: Partial<RankingClipProperties["animation_transition"]>,
    commit: boolean,
  ) => {
    const nextProps: RankingClipProperties = {
      ...properties,
      animation_transition: {
        ...anim,
        ...patch,
      },
    };
    if (commit) {
      onUpdateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {/* Card 1: Clip Animation (Live Preview Motion) */}
      <div className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`rank-${rankNumber}-enter-animation`}
            className="text-[11.5px] font-medium text-[var(--text-primary)]"
          >
            Entrance Animation
          </label>
          <button
            type="button"
            disabled={!isPersisted}
            aria-label={`Reset Video Rank ${rankNumber} entrance animation`}
            onClick={() =>
              patchAnim({ enter_animation: "none", duration_ms: 350, delay_ms: 0 }, true)
            }
            className="inline-flex h-5 cursor-pointer items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        <select
          id={`rank-${rankNumber}-enter-animation`}
          disabled={!isPersisted}
          value={anim.enter_animation}
          onChange={(event) => {
            const preset = event.target
              .value as RankingClipProperties["animation_transition"]["enter_animation"];
            patchAnim({ enter_animation: preset }, true);
          }}
          className="h-8 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
        >
          {ENTER_ANIMATION_PRESETS.map((preset) => (
            <option key={preset} value={preset}>
              {formatPresetLabel(preset)}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Duration</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} animation duration`}
              value={durationMs}
              min={100}
              max={2000}
              step={50}
              unit="ms"
              disabled={!isPersisted}
              onChange={(duration_ms) => patchAnim({ duration_ms }, false)}
              onCommit={(duration_ms) => patchAnim({ duration_ms }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Delay</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} animation delay`}
              value={delayMs}
              min={0}
              max={2000}
              step={50}
              unit="ms"
              disabled={!isPersisted}
              onChange={(delay_ms) => patchAnim({ delay_ms }, false)}
              onCommit={(delay_ms) => patchAnim({ delay_ms }, true)}
            />
          </div>
        </div>
      </div>

      {/* Card 2: Clip Transition (Cross-Clip Boundary Metadata) */}
      <div className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`rank-${rankNumber}-transition-kind`}
            className="text-[11.5px] font-medium text-[var(--text-primary)]"
          >
            Clip Transition
          </label>
          <button
            type="button"
            disabled={!isPersisted}
            aria-label={`Reset Video Rank ${rankNumber} clip transition`}
            onClick={() =>
              patchAnim({ transition_kind: "none", transition_duration_ms: 300 }, true)
            }
            className="inline-flex h-5 cursor-pointer items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        <select
          id={`rank-${rankNumber}-transition-kind`}
          disabled={!isPersisted}
          value={anim.transition_kind}
          onChange={(event) => {
            const preset = event.target
              .value as RankingClipProperties["animation_transition"]["transition_kind"];
            patchAnim({ transition_kind: preset }, true);
          }}
          className="h-8 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
        >
          {TRANSITION_KIND_PRESETS.map((preset) => (
            <option key={preset} value={preset}>
              {formatPresetLabel(preset)}
            </option>
          ))}
        </select>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-[var(--text-muted)]">Transition Duration</span>
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} transition duration`}
            value={transitionDurationMs}
            min={100}
            max={2000}
            step={50}
            unit="ms"
            disabled={!isPersisted}
            onChange={(transition_duration_ms) => patchAnim({ transition_duration_ms }, false)}
            onCommit={(transition_duration_ms) => patchAnim({ transition_duration_ms }, true)}
          />
        </div>

        <p className="text-[10px] text-[var(--text-muted)]">
          Saved per clip; cross-clip blending renders in Milestone 5/6 composition export.
        </p>
      </div>
    </div>
  );
}

export function ClipSoundEffectPanel({
  rankNumber,
  isPersisted,
  properties,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipPanelBaseProps) {
  const sfxPercent = Math.round(properties.sfx_gain * 100);

  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] p-3">
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          Local SFX File
        </span>
        <span className="mt-1 block text-[11px] text-[var(--text-muted)]">
          Select whoosh or impact SFX — scheduled for Milestone 5 audio mixing.
        </span>
      </div>

      <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          Trigger Offset
        </span>
        <span className="font-mono-code mt-1 block text-[12px] text-[var(--text-muted)]">
          0.0s
        </span>
      </div>

      <div className="space-y-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-[var(--text-secondary)]">SFX Gain</span>
          <div className="flex items-center gap-1.5">
            <span className="font-mono-code text-[var(--text-secondary)]">{sfxPercent}%</span>
            <button
              type="button"
              disabled={!isPersisted}
              aria-label={`Reset Video Rank ${rankNumber} SFX gain`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  sfx_gain: 0.8,
                })
              }
              className="inline-flex h-5 cursor-pointer items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex-1">
            {isPersisted ? (
              <SliderBar
                ariaLabel={`Video Rank ${rankNumber} SFX gain`}
                min={0}
                max={200}
                step={5}
                value={sfxPercent}
                onChange={(val) =>
                  onPropertiesChange({
                    ...properties,
                    sfx_gain: Number((val / 100).toFixed(2)),
                  })
                }
                onCommit={(val) =>
                  onUpdateAndCommitProps({
                    ...properties,
                    sfx_gain: Number((val / 100).toFixed(2)),
                  })
                }
              />
            ) : (
              <SliderBar percent={80} ariaLabel="Sound effect volume (placeholder)" />
            )}
          </div>
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} SFX gain value`}
            value={sfxPercent}
            min={0}
            max={200}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(val) =>
              onPropertiesChange({
                ...properties,
                sfx_gain: Number((val / 100).toFixed(2)),
              })
            }
            onCommit={(val) =>
              onUpdateAndCommitProps({
                ...properties,
                sfx_gain: Number((val / 100).toFixed(2)),
              })
            }
          />
        </div>
      </div>
    </div>
  );
}
