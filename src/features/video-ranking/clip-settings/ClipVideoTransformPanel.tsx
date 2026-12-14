import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  RotateCcw,
} from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import type {
  ClipPositionOffsets,
  ClipVideoTransform,
  RankingClipProperties,
} from "../../../lib/schemas/ranking";

const POSITION_EDGES: readonly { key: keyof ClipPositionOffsets; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "right", label: "Right" },
  { key: "left", label: "Left" },
  { key: "bottom", label: "Bottom" },
];

interface ClipVideoTransformPanelProps {
  rankNumber: number;
  isPersisted: boolean;
  properties: RankingClipProperties;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onUpdateAndCommitProps: (nextProps: RankingClipProperties) => void;
}

export function ClipVideoTransformPanel({
  rankNumber,
  isPersisted,
  properties,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipVideoTransformPanelProps) {
  const videoTransform = {
    scale_percent: properties.video_transform?.scale_percent ?? 100,
    uniform_scale: properties.video_transform?.uniform_scale ?? true,
    scale_x_percent: properties.video_transform?.scale_x_percent ?? 100,
    scale_y_percent: properties.video_transform?.scale_y_percent ?? 100,
    rotation_deg: properties.video_transform?.rotation_deg ?? 0,
  };

  const patchVideoTransform = (patch: Partial<ClipVideoTransform>, commit: boolean) => {
    const nextProps: RankingClipProperties = {
      ...properties,
      video_transform: {
        ...videoTransform,
        ...patch,
      },
    };
    if (commit) {
      onUpdateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  // Canonical X/Y offsets derived directly from `properties.position` (`left - right`, `top - bottom`)
  // so Edge Offsets, Pos X/Y, and Quick Align all share one single source of truth.
  const canonicalPosX = Math.max(
    -100,
    Math.min(100, Math.round(properties.position.left - properties.position.right)),
  );
  const canonicalPosY = Math.max(
    -100,
    Math.min(100, Math.round(properties.position.top - properties.position.bottom)),
  );

  const patchCanonicalPosX = (nextX: number, commit: boolean) => {
    const clamped = Math.max(-100, Math.min(100, Math.round(nextX)));
    const nextProps: RankingClipProperties = {
      ...properties,
      position: {
        ...properties.position,
        left: clamped >= 0 ? clamped : 0,
        right: clamped < 0 ? -clamped : 0,
      },
    };
    if (commit) {
      onUpdateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  const patchCanonicalPosY = (nextY: number, commit: boolean) => {
    const clamped = Math.max(-100, Math.min(100, Math.round(nextY)));
    const nextProps: RankingClipProperties = {
      ...properties,
      position: {
        ...properties.position,
        top: clamped >= 0 ? clamped : 0,
        bottom: clamped < 0 ? -clamped : 0,
      },
    };
    if (commit) {
      onUpdateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  const handleResetAll = () => {
    onUpdateAndCommitProps({
      ...properties,
      position: { top: 0, right: 0, left: 0, bottom: 0 },
      video_transform: {
        scale_percent: 100,
        uniform_scale: true,
        scale_x_percent: 100,
        scale_y_percent: 100,
        rotation_deg: 0,
      },
    });
  };

  return (
    <div className="space-y-3">
      {/* Section 1: Video Position Edge Offsets (Preserved) */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
            Video Position
          </span>
          <button
            type="button"
            disabled={!isPersisted}
            aria-label={`Reset Video Rank ${rankNumber} video transform`}
            onClick={handleResetAll}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
            <span>Reset Transform</span>
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {POSITION_EDGES.map(({ key, label }) => {
            const val = properties.position[key];
            return (
              <div
                key={key}
                className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3"
              >
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--text-primary)]">{label}</span>
                  <span className="font-mono-code text-[var(--text-secondary)]">{val}</span>
                </div>
                {isPersisted ? (
                  <SliderBar
                    ariaLabel={`Video Rank ${rankNumber} ${label} position`}
                    min={-100}
                    max={100}
                    step={1}
                    value={val}
                    onChange={(nextVal) =>
                      onPropertiesChange({
                        ...properties,
                        position: { ...properties.position, [key]: Math.round(nextVal) },
                      })
                    }
                    onCommit={(nextVal) =>
                      onUpdateAndCommitProps({
                        ...properties,
                        position: { ...properties.position, [key]: Math.round(nextVal) },
                      })
                    }
                  />
                ) : (
                  <SliderBar
                    percent={50}
                    ariaLabel={`${label} video position offset (placeholder)`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2: Video Clip Scale, Rotation & Quick Alignment */}
      <div className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
            Video Transform
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">
            Clip media only · independent of title & global height
          </span>
        </div>

        {/* Scale */}
        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Scale</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} video scale slider`}
            min={25}
            max={300}
            step={1}
            value={videoTransform.scale_percent}
            disabled={!isPersisted}
            onChange={(val) => {
              const s = Math.round(val);
              patchVideoTransform(
                videoTransform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                false,
              );
            }}
            onCommit={(val) => {
              const s = Math.round(val);
              patchVideoTransform(
                videoTransform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                true,
              );
            }}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} video scale`}
            value={videoTransform.scale_percent}
            min={25}
            max={300}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(s) =>
              patchVideoTransform(
                videoTransform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                false,
              )
            }
            onCommit={(s) =>
              patchVideoTransform(
                videoTransform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                true,
              )
            }
          />
        </div>

        {/* Uniform Scale Toggle */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-[var(--text-muted)]">Uniform scale</span>
          <ToggleSwitch
            checked={videoTransform.uniform_scale}
            disabled={!isPersisted}
            ariaLabel={`Video Rank ${rankNumber} video uniform scale`}
            onChange={(uniform_scale) =>
              patchVideoTransform(
                uniform_scale
                  ? {
                      uniform_scale: true,
                      scale_x_percent: videoTransform.scale_percent,
                      scale_y_percent: videoTransform.scale_percent,
                    }
                  : { uniform_scale: false },
                true,
              )
            }
          />
        </div>

        {!videoTransform.uniform_scale ? (
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] text-[var(--text-muted)]">Scale X</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} video scale X`}
                value={videoTransform.scale_x_percent}
                min={25}
                max={300}
                step={5}
                unit="%"
                disabled={!isPersisted}
                onChange={(scale_x_percent) => patchVideoTransform({ scale_x_percent }, false)}
                onCommit={(scale_x_percent) => patchVideoTransform({ scale_x_percent }, true)}
              />
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] text-[var(--text-muted)]">Scale Y</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} video scale Y`}
                value={videoTransform.scale_y_percent}
                min={25}
                max={300}
                step={5}
                unit="%"
                disabled={!isPersisted}
                onChange={(scale_y_percent) => patchVideoTransform({ scale_y_percent }, false)}
                onCommit={(scale_y_percent) => patchVideoTransform({ scale_y_percent }, true)}
              />
            </div>
          </div>
        ) : null}

        {/* Canonical X & Y Position (Synced with Top/Right/Left/Bottom) */}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pos X</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} video X position`}
              value={canonicalPosX}
              min={-100}
              max={100}
              step={2}
              unit="%"
              disabled={!isPersisted}
              onChange={(val) => patchCanonicalPosX(val, false)}
              onCommit={(val) => patchCanonicalPosX(val, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pos Y</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} video Y position`}
              value={canonicalPosY}
              min={-100}
              max={100}
              step={2}
              unit="%"
              disabled={!isPersisted}
              onChange={(val) => patchCanonicalPosY(val, false)}
              onCommit={(val) => patchCanonicalPosY(val, true)}
            />
          </div>
        </div>

        {/* Rotation */}
        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Rotate</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} video rotation slider`}
            min={-180}
            max={180}
            step={1}
            value={videoTransform.rotation_deg}
            disabled={!isPersisted}
            onChange={(val) => patchVideoTransform({ rotation_deg: Math.round(val) }, false)}
            onCommit={(val) => patchVideoTransform({ rotation_deg: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} video rotation`}
            value={videoTransform.rotation_deg}
            min={-180}
            max={180}
            step={5}
            unit="°"
            disabled={!isPersisted}
            onChange={(rotation_deg) => patchVideoTransform({ rotation_deg }, false)}
            onCommit={(rotation_deg) => patchVideoTransform({ rotation_deg }, true)}
          />
        </div>

        {/* Quick Alignment Presets */}
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Align</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            <button
              type="button"
              disabled={!isPersisted}
              title="Nudge Video Left"
              aria-label={`Align Video Rank ${rankNumber} video left`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  position: { ...properties.position, left: 0, right: 20 },
                })
              }
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignStartVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Center Video Horizontally"
              aria-label={`Align Video Rank ${rankNumber} video center horizontally`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  position: { ...properties.position, left: 0, right: 0 },
                })
              }
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignCenterVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Nudge Video Right"
              aria-label={`Align Video Rank ${rankNumber} video right`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  position: { ...properties.position, left: 20, right: 0 },
                })
              }
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignEndVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            <button
              type="button"
              disabled={!isPersisted}
              title="Nudge Video Up"
              aria-label={`Align Video Rank ${rankNumber} video top`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  position: { ...properties.position, top: 0, bottom: 20 },
                })
              }
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignStartHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Center Video Vertically"
              aria-label={`Align Video Rank ${rankNumber} video center vertically`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  position: { ...properties.position, top: 0, bottom: 0 },
                })
              }
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignCenterHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Nudge Video Down"
              aria-label={`Align Video Rank ${rankNumber} video bottom`}
              onClick={() =>
                onUpdateAndCommitProps({
                  ...properties,
                  position: { ...properties.position, top: 20, bottom: 0 },
                })
              }
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignEndHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
