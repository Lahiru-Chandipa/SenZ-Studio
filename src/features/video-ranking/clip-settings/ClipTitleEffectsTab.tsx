import { useState, type ReactNode } from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ChevronDown,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import { sanitizePreviewHexColor } from "../../../lib/composition/rankingComposition";
import {
  TEXT_BLEND_MODE_OPTIONS,
  type ClipTextBackground,
  type ClipTextBlend,
  type ClipTextCurve,
  type ClipTextGlow,
  type ClipTextShadow,
  type ClipTextTransform,
  type ClipTitleStyle,
  type TextBackgroundStyle,
  type TextBlendMode,
  type TextCurveStyle,
  type TextGlowPreset,
} from "../../../lib/schemas/ranking";

type EffectSectionKey =
  | "position"
  | "blend"
  | "stroke"
  | "background"
  | "glow"
  | "shadow"
  | "curve";

const EFFECT_COLOR_SWATCHES = ["#000000", "#FFFFFF", "#EF4444", "#FACC15", "#3B82F6", "#22C55E"] as const;

const BG_LAYOUT_TILES: readonly { value: TextBackgroundStyle; label: string }[] = [
  { value: "box", label: "Box" },
  { value: "line", label: "Per-Line" },
  { value: "pill", label: "Pill" },
];

const GLOW_PRESET_TILES: readonly { value: TextGlowPreset; label: string }[] = [
  { value: "soft", label: "Soft" },
  { value: "neon", label: "Neon" },
  { value: "halo", label: "Halo" },
];

const CURVE_STYLE_TILES: readonly { value: TextCurveStyle; label: string }[] = [
  { value: "arc_up", label: "Arc Up" },
  { value: "arc_down", label: "Arc Down" },
];

function formatBlendLabel(mode: TextBlendMode): string {
  return mode[0]!.toUpperCase() + mode.slice(1);
}

interface CollapsibleEffectCardProps {
  title: string;
  sectionKey: EffectSectionKey;
  rankNumber: number;
  expanded: boolean;
  onToggleExpand: (key: EffectSectionKey) => void;
  enabled?: boolean;
  onToggleEnabled?: (next: boolean) => void;
  onReset: () => void;
  disabled: boolean;
  children: ReactNode;
}

function CollapsibleEffectCard({
  title,
  sectionKey,
  rankNumber,
  expanded,
  onToggleExpand,
  enabled,
  onToggleEnabled,
  onReset,
  disabled,
  children,
}: CollapsibleEffectCardProps) {
  return (
    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)]">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          {onToggleEnabled !== undefined && enabled !== undefined ? (
            <ToggleSwitch
              checked={enabled}
              disabled={disabled}
              ariaLabel={`Enable Video Rank ${rankNumber} ${title} effect`}
              onChange={onToggleEnabled}
            />
          ) : null}
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`Toggle Video Rank ${rankNumber} ${title} section`}
            onClick={() => onToggleExpand(sectionKey)}
            className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary-bright)]"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            )}
            <span>{title}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={disabled}
          aria-label={`Reset Video Rank ${rankNumber} ${title} effect`}
          onClick={onReset}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.8} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {expanded ? (
        <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-3">{children}</div>
      ) : null}
    </div>
  );
}

interface ClipTitleEffectsTabProps {
  rankNumber: number;
  isPersisted: boolean;
  titleStyle: ClipTitleStyle;
  onPatchTitleStyle: (patch: Partial<ClipTitleStyle>, commit: boolean) => void;
}

export function ClipTitleEffectsTab({
  rankNumber,
  isPersisted,
  titleStyle,
  onPatchTitleStyle,
}: ClipTitleEffectsTabProps) {
  const [expandedMap, setExpandedMap] = useState<Record<EffectSectionKey, boolean>>({
    position: true,
    blend: false,
    stroke: true,
    background: false,
    glow: false,
    shadow: false,
    curve: false,
  });

  const toggleExpand = (key: EffectSectionKey) => {
    setExpandedMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Resolved current sub-objects with concrete non-undefined defaults
  const transform = {
    scale_percent: titleStyle.transform?.scale_percent ?? 100,
    uniform_scale: titleStyle.transform?.uniform_scale ?? true,
    scale_x_percent: titleStyle.transform?.scale_x_percent ?? 100,
    scale_y_percent: titleStyle.transform?.scale_y_percent ?? 100,
    rotation_deg: titleStyle.transform?.rotation_deg ?? 0,
  };

  const blend = {
    enabled: titleStyle.blend?.enabled ?? false,
    mode: (titleStyle.blend?.mode ?? "normal") as TextBlendMode,
    opacity: titleStyle.blend?.opacity ?? 100,
  };

  const strokeEnabled =
    (titleStyle.stroke_enabled ?? titleStyle.stroke_width > 0) && titleStyle.stroke_width > 0;
  const strokeColor = sanitizePreviewHexColor(titleStyle.stroke_color, "#000000");

  const bg = {
    enabled: titleStyle.background?.enabled ?? false,
    style: (titleStyle.background?.style ?? "pill") as TextBackgroundStyle,
    color: sanitizePreviewHexColor(titleStyle.background?.color ?? "#000000", "#000000"),
    opacity: titleStyle.background?.opacity ?? 85,
    corner_radius_px: titleStyle.background?.corner_radius_px ?? 12,
    padding_x_px: titleStyle.background?.padding_x_px ?? 14,
    padding_y_px: titleStyle.background?.padding_y_px ?? 6,
    offset_x_px: titleStyle.background?.offset_x_px ?? 0,
    offset_y_px: titleStyle.background?.offset_y_px ?? 0,
  };

  const glow = {
    enabled: titleStyle.glow?.enabled ?? false,
    preset: (titleStyle.glow?.preset ?? "soft") as TextGlowPreset,
    color: sanitizePreviewHexColor(titleStyle.glow?.color ?? "#FFFFFF", "#FFFFFF"),
    intensity: titleStyle.glow?.intensity ?? 60,
    range_px: titleStyle.glow?.range_px ?? 20,
    offset_x_px: titleStyle.glow?.offset_x_px ?? 0,
    offset_y_px: titleStyle.glow?.offset_y_px ?? 0,
  };

  const shadow = {
    enabled: titleStyle.shadow?.enabled ?? false,
    color: sanitizePreviewHexColor(titleStyle.shadow?.color ?? "#000000", "#000000"),
    opacity: titleStyle.shadow?.opacity ?? 85,
    blur_px: titleStyle.shadow?.blur_px ?? 8,
    distance_px: titleStyle.shadow?.distance_px ?? 6,
    angle_deg: titleStyle.shadow?.angle_deg ?? -45,
  };

  const curve = {
    enabled: titleStyle.curve?.enabled ?? false,
    style: (titleStyle.curve?.style ?? "arc_up") as TextCurveStyle,
    strength_deg: titleStyle.curve?.strength_deg ?? 30,
  };

  const patchTransform = (patch: Partial<ClipTextTransform>, commit: boolean) => {
    onPatchTitleStyle({ transform: { ...transform, ...patch } }, commit);
  };

  const patchBlend = (patch: Partial<ClipTextBlend>, commit: boolean) => {
    onPatchTitleStyle({ blend: { ...blend, ...patch } }, commit);
  };

  const patchBg = (patch: Partial<ClipTextBackground>, commit: boolean) => {
    onPatchTitleStyle({ background: { ...bg, ...patch } }, commit);
  };

  const patchGlow = (patch: Partial<ClipTextGlow>, commit: boolean) => {
    onPatchTitleStyle({ glow: { ...glow, ...patch } }, commit);
  };

  const patchShadow = (patch: Partial<ClipTextShadow>, commit: boolean) => {
    onPatchTitleStyle({ shadow: { ...shadow, ...patch } }, commit);
  };

  const patchCurve = (patch: Partial<ClipTextCurve>, commit: boolean) => {
    onPatchTitleStyle({ curve: { ...curve, ...patch } }, commit);
  };

  return (
    <div className="space-y-2">
      {/* 1. Position & Size */}
      <CollapsibleEffectCard
        title="Position & Size"
        sectionKey="position"
        rankNumber={rankNumber}
        expanded={expandedMap.position}
        onToggleExpand={toggleExpand}
        disabled={!isPersisted}
        onReset={() =>
          onPatchTitleStyle(
            {
              x_percent: 50,
              y_percent: 78,
              transform: {
                scale_percent: 100,
                uniform_scale: true,
                scale_x_percent: 100,
                scale_y_percent: 100,
                rotation_deg: 0,
              },
            },
            true,
          )
        }
      >
        {/* Scale + Uniform Toggle */}
        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Scale</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} title scale slider`}
            min={25}
            max={300}
            step={1}
            value={transform.scale_percent}
            disabled={!isPersisted}
            onChange={(val) => {
              const s = Math.round(val);
              patchTransform(
                transform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                false,
              );
            }}
            onCommit={(val) => {
              const s = Math.round(val);
              patchTransform(
                transform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                true,
              );
            }}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} title scale`}
            value={transform.scale_percent}
            min={25}
            max={300}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(s) =>
              patchTransform(
                transform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                false,
              )
            }
            onCommit={(s) =>
              patchTransform(
                transform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                true,
              )
            }
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-[var(--text-muted)]">Uniform scale</span>
          <ToggleSwitch
            checked={transform.uniform_scale}
            disabled={!isPersisted}
            ariaLabel={`Video Rank ${rankNumber} title uniform scale`}
            onChange={(uniform_scale) =>
              patchTransform(
                uniform_scale
                  ? {
                      uniform_scale: true,
                      scale_x_percent: transform.scale_percent,
                      scale_y_percent: transform.scale_percent,
                    }
                  : { uniform_scale: false },
                true,
              )
            }
          />
        </div>

        {!transform.uniform_scale ? (
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] text-[var(--text-muted)]">Scale X</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} title scale X`}
                value={transform.scale_x_percent}
                min={25}
                max={300}
                step={5}
                unit="%"
                disabled={!isPersisted}
                onChange={(scale_x_percent) => patchTransform({ scale_x_percent }, false)}
                onCommit={(scale_x_percent) => patchTransform({ scale_x_percent }, true)}
              />
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] text-[var(--text-muted)]">Scale Y</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} title scale Y`}
                value={transform.scale_y_percent}
                min={25}
                max={300}
                step={5}
                unit="%"
                disabled={!isPersisted}
                onChange={(scale_y_percent) => patchTransform({ scale_y_percent }, false)}
                onCommit={(scale_y_percent) => patchTransform({ scale_y_percent }, true)}
              />
            </div>
          </div>
        ) : null}

        {/* Position X & Y */}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pos X</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} effects title X position`}
              value={titleStyle.x_percent}
              min={0}
              max={100}
              step={2}
              unit="%"
              disabled={!isPersisted}
              onChange={(x_percent) => onPatchTitleStyle({ x_percent }, false)}
              onCommit={(x_percent) => onPatchTitleStyle({ x_percent }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pos Y</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} effects title Y position`}
              value={titleStyle.y_percent}
              min={0}
              max={100}
              step={2}
              unit="%"
              disabled={!isPersisted}
              onChange={(y_percent) => onPatchTitleStyle({ y_percent }, false)}
              onCommit={(y_percent) => onPatchTitleStyle({ y_percent }, true)}
            />
          </div>
        </div>

        {/* Rotation */}
        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Rotate</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} title rotation slider`}
            min={-180}
            max={180}
            step={1}
            value={transform.rotation_deg}
            disabled={!isPersisted}
            onChange={(val) => patchTransform({ rotation_deg: Math.round(val) }, false)}
            onCommit={(val) => patchTransform({ rotation_deg: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} title rotation`}
            value={transform.rotation_deg}
            min={-180}
            max={180}
            step={5}
            unit="°"
            disabled={!isPersisted}
            onChange={(rotation_deg) => patchTransform({ rotation_deg }, false)}
            onCommit={(rotation_deg) => patchTransform({ rotation_deg }, true)}
          />
        </div>

        {/* Quick Canvas Align */}
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Align</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            <button
              type="button"
              disabled={!isPersisted}
              title="Align Left"
              aria-label={`Snap Video Rank ${rankNumber} title left`}
              onClick={() => onPatchTitleStyle({ x_percent: 20 }, true)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignStartVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Center Horizontally"
              aria-label={`Snap Video Rank ${rankNumber} title center horizontally`}
              onClick={() => onPatchTitleStyle({ x_percent: 50 }, true)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignCenterVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Align Right"
              aria-label={`Snap Video Rank ${rankNumber} title right`}
              onClick={() => onPatchTitleStyle({ x_percent: 80 }, true)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignEndVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            <button
              type="button"
              disabled={!isPersisted}
              title="Align Top"
              aria-label={`Snap Video Rank ${rankNumber} title top`}
              onClick={() => onPatchTitleStyle({ y_percent: 18 }, true)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignStartHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Center Vertically"
              aria-label={`Snap Video Rank ${rankNumber} title center vertically`}
              onClick={() => onPatchTitleStyle({ y_percent: 50 }, true)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignCenterHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!isPersisted}
              title="Align Bottom"
              aria-label={`Snap Video Rank ${rankNumber} title bottom`}
              onClick={() => onPatchTitleStyle({ y_percent: 82 }, true)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignEndHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </CollapsibleEffectCard>

      {/* 2. Blend */}
      <CollapsibleEffectCard
        title="Blend"
        sectionKey="blend"
        rankNumber={rankNumber}
        expanded={expandedMap.blend}
        onToggleExpand={toggleExpand}
        enabled={blend.enabled}
        onToggleEnabled={(enabled) => patchBlend({ enabled }, true)}
        disabled={!isPersisted}
        onReset={() => patchBlend({ enabled: false, mode: "normal", opacity: 100 }, true)}
      >
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Mode</span>
          <select
            aria-label={`Video Rank ${rankNumber} title blend mode`}
            disabled={!isPersisted}
            value={blend.mode}
            onChange={(event) =>
              patchBlend({ enabled: true, mode: event.target.value as TextBlendMode }, true)
            }
            className="h-7 w-full cursor-pointer rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[11.5px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-50"
          >
            {TEXT_BLEND_MODE_OPTIONS.map((mode) => (
              <option key={mode} value={mode} className="bg-[var(--bg-panel)]">
                {formatBlendLabel(mode)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Opacity</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} title blend opacity slider`}
            min={0}
            max={100}
            step={1}
            value={blend.opacity}
            disabled={!isPersisted}
            onChange={(val) => patchBlend({ enabled: true, opacity: Math.round(val) }, false)}
            onCommit={(val) => patchBlend({ enabled: true, opacity: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} title blend opacity`}
            value={blend.opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(opacity) => patchBlend({ enabled: true, opacity }, false)}
            onCommit={(opacity) => patchBlend({ enabled: true, opacity }, true)}
          />
        </div>
      </CollapsibleEffectCard>

      {/* 3. Stroke */}
      <CollapsibleEffectCard
        title="Stroke"
        sectionKey="stroke"
        rankNumber={rankNumber}
        expanded={expandedMap.stroke}
        onToggleExpand={toggleExpand}
        enabled={strokeEnabled}
        onToggleEnabled={(enabled) =>
          onPatchTitleStyle(
            {
              stroke_enabled: enabled,
              stroke_width: enabled ? Math.max(2, titleStyle.stroke_width) : 0,
            },
            true,
          )
        }
        disabled={!isPersisted}
        onReset={() =>
          onPatchTitleStyle(
            { stroke_enabled: true, stroke_color: "#000000", stroke_width: 2 },
            true,
          )
        }
      >
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex items-center gap-1.5">
            {EFFECT_COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={!isPersisted}
                aria-label={`Set Video Rank ${rankNumber} effects stroke color ${hex}`}
                onClick={() =>
                  onPatchTitleStyle(
                    { stroke_enabled: true, stroke_color: hex, stroke_width: Math.max(1, titleStyle.stroke_width) },
                    true,
                  )
                }
                style={{ backgroundColor: hex }}
                className={[
                  "h-4 w-4 shrink-0 cursor-pointer rounded-full border",
                  strokeColor === hex
                    ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                    : "border-white/30",
                ].join(" ")}
              />
            ))}
            <label
              style={{ backgroundColor: strokeColor }}
              className="relative ml-auto inline-flex h-5 w-7 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} effects stroke color`}
                value={strokeColor}
                onChange={(event) =>
                  onPatchTitleStyle(
                    {
                      stroke_enabled: true,
                      stroke_color: sanitizePreviewHexColor(event.target.value, "#000000"),
                    },
                    true,
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Thickness</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} effects stroke thickness slider`}
            min={0}
            max={12}
            step={1}
            value={titleStyle.stroke_width}
            disabled={!isPersisted}
            onChange={(val) => {
              const w = Math.round(val);
              onPatchTitleStyle({ stroke_width: w, stroke_enabled: w > 0 }, false);
            }}
            onCommit={(val) => {
              const w = Math.round(val);
              onPatchTitleStyle({ stroke_width: w, stroke_enabled: w > 0 }, true);
            }}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} effects stroke thickness`}
            value={titleStyle.stroke_width}
            min={0}
            max={12}
            step={1}
            unit="px"
            disabled={!isPersisted}
            onChange={(w) => onPatchTitleStyle({ stroke_width: w, stroke_enabled: w > 0 }, false)}
            onCommit={(w) => onPatchTitleStyle({ stroke_width: w, stroke_enabled: w > 0 }, true)}
          />
        </div>
      </CollapsibleEffectCard>

      {/* 4. Background (Unified with Bubble Tab) */}
      <CollapsibleEffectCard
        title="Background"
        sectionKey="background"
        rankNumber={rankNumber}
        expanded={expandedMap.background}
        onToggleExpand={toggleExpand}
        enabled={bg.enabled}
        onToggleEnabled={(enabled) => patchBg({ enabled }, true)}
        disabled={!isPersisted}
        onReset={() =>
          patchBg(
            {
              enabled: false,
              style: "pill",
              color: "#000000",
              opacity: 85,
              corner_radius_px: 12,
              padding_x_px: 14,
              padding_y_px: 6,
              offset_x_px: 0,
              offset_y_px: 0,
            },
            true,
          )
        }
      >
        <div className="grid grid-cols-3 gap-1.5">
          {BG_LAYOUT_TILES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={!isPersisted}
              aria-label={`Set Video Rank ${rankNumber} text background layout ${opt.label}`}
              aria-pressed={bg.enabled && bg.style === opt.value}
              onClick={() => patchBg({ enabled: true, style: opt.value }, true)}
              className={[
                "h-7 cursor-pointer rounded-[6px] border text-[11px] font-medium transition-colors disabled:opacity-50",
                bg.enabled && bg.style === opt.value
                  ? "border-[var(--accent-primary-bright)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex items-center gap-1.5">
            {EFFECT_COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={!isPersisted}
                aria-label={`Set Video Rank ${rankNumber} text background color ${hex}`}
                onClick={() => patchBg({ enabled: true, color: hex }, true)}
                style={{ backgroundColor: hex }}
                className={[
                  "h-4 w-4 shrink-0 cursor-pointer rounded-full border",
                  bg.color === hex
                    ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                    : "border-white/30",
                ].join(" ")}
              />
            ))}
            <label
              style={{ backgroundColor: bg.color }}
              className="relative ml-auto inline-flex h-5 w-7 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} text background color`}
                value={bg.color}
                onChange={(event) =>
                  patchBg(
                    { enabled: true, color: sanitizePreviewHexColor(event.target.value, "#000000") },
                    true,
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Opacity</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} text background opacity`}
            min={0}
            max={100}
            step={1}
            value={bg.opacity}
            disabled={!isPersisted}
            onChange={(val) => patchBg({ enabled: true, opacity: Math.round(val) }, false)}
            onCommit={(val) => patchBg({ enabled: true, opacity: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} text background opacity value`}
            value={bg.opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(opacity) => patchBg({ enabled: true, opacity }, false)}
            onCommit={(opacity) => patchBg({ enabled: true, opacity }, true)}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Rounded</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} text background radius`}
            min={0}
            max={64}
            step={1}
            value={bg.corner_radius_px}
            disabled={!isPersisted}
            onChange={(val) => patchBg({ enabled: true, corner_radius_px: Math.round(val) }, false)}
            onCommit={(val) => patchBg({ enabled: true, corner_radius_px: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} text background radius value`}
            value={bg.corner_radius_px}
            min={0}
            max={64}
            step={2}
            unit="px"
            disabled={!isPersisted}
            onChange={(corner_radius_px) => patchBg({ enabled: true, corner_radius_px }, false)}
            onCommit={(corner_radius_px) => patchBg({ enabled: true, corner_radius_px }, true)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Width</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} text background width`}
              value={bg.padding_x_px}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(padding_x_px) => patchBg({ enabled: true, padding_x_px }, false)}
              onCommit={(padding_x_px) => patchBg({ enabled: true, padding_x_px }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Height</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} text background height`}
              value={bg.padding_y_px}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(padding_y_px) => patchBg({ enabled: true, padding_y_px }, false)}
              onCommit={(padding_y_px) => patchBg({ enabled: true, padding_y_px }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">X-offset</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} text background X offset`}
              value={bg.offset_x_px}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(offset_x_px) => patchBg({ enabled: true, offset_x_px }, false)}
              onCommit={(offset_x_px) => patchBg({ enabled: true, offset_x_px }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Y-offset</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} text background Y offset`}
              value={bg.offset_y_px}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(offset_y_px) => patchBg({ enabled: true, offset_y_px }, false)}
              onCommit={(offset_y_px) => patchBg({ enabled: true, offset_y_px }, true)}
            />
          </div>
        </div>
      </CollapsibleEffectCard>

      {/* 5. Glow */}
      <CollapsibleEffectCard
        title="Glow"
        sectionKey="glow"
        rankNumber={rankNumber}
        expanded={expandedMap.glow}
        onToggleExpand={toggleExpand}
        enabled={glow.enabled}
        onToggleEnabled={(enabled) => patchGlow({ enabled }, true)}
        disabled={!isPersisted}
        onReset={() =>
          patchGlow(
            {
              enabled: false,
              preset: "soft",
              color: "#FFFFFF",
              intensity: 60,
              range_px: 20,
              offset_x_px: 0,
              offset_y_px: 0,
            },
            true,
          )
        }
      >
        <div className="grid grid-cols-3 gap-1.5">
          {GLOW_PRESET_TILES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={!isPersisted}
              aria-label={`Set Video Rank ${rankNumber} glow preset ${opt.label}`}
              aria-pressed={glow.enabled && glow.preset === opt.value}
              onClick={() => patchGlow({ enabled: true, preset: opt.value }, true)}
              className={[
                "h-8 cursor-pointer rounded-[6px] border text-[11px] font-semibold transition-colors disabled:opacity-50",
                glow.enabled && glow.preset === opt.value
                  ? "border-[var(--accent-primary-bright)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex items-center gap-1.5">
            {EFFECT_COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={!isPersisted}
                aria-label={`Set Video Rank ${rankNumber} glow color ${hex}`}
                onClick={() => patchGlow({ enabled: true, color: hex }, true)}
                style={{ backgroundColor: hex }}
                className={[
                  "h-4 w-4 shrink-0 cursor-pointer rounded-full border",
                  glow.color === hex
                    ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                    : "border-white/30",
                ].join(" ")}
              />
            ))}
            <label
              style={{ backgroundColor: glow.color }}
              className="relative ml-auto inline-flex h-5 w-7 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} glow color`}
                value={glow.color}
                onChange={(event) =>
                  patchGlow(
                    { enabled: true, color: sanitizePreviewHexColor(event.target.value, "#FFFFFF") },
                    true,
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Intensity</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} glow intensity slider`}
            min={0}
            max={100}
            step={1}
            value={glow.intensity}
            disabled={!isPersisted}
            onChange={(val) => patchGlow({ enabled: true, intensity: Math.round(val) }, false)}
            onCommit={(val) => patchGlow({ enabled: true, intensity: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} glow intensity`}
            value={glow.intensity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(intensity) => patchGlow({ enabled: true, intensity }, false)}
            onCommit={(intensity) => patchGlow({ enabled: true, intensity }, true)}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Range</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} glow range slider`}
            min={0}
            max={60}
            step={1}
            value={glow.range_px}
            disabled={!isPersisted}
            onChange={(val) => patchGlow({ enabled: true, range_px: Math.round(val) }, false)}
            onCommit={(val) => patchGlow({ enabled: true, range_px: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} glow range`}
            value={glow.range_px}
            min={0}
            max={60}
            step={2}
            unit="px"
            disabled={!isPersisted}
            onChange={(range_px) => patchGlow({ enabled: true, range_px }, false)}
            onCommit={(range_px) => patchGlow({ enabled: true, range_px }, true)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">X-offset</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} glow X offset`}
              value={glow.offset_x_px}
              min={-40}
              max={40}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(offset_x_px) => patchGlow({ enabled: true, offset_x_px }, false)}
              onCommit={(offset_x_px) => patchGlow({ enabled: true, offset_x_px }, true)}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Y-offset</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} glow Y offset`}
              value={glow.offset_y_px}
              min={-40}
              max={40}
              step={2}
              unit="px"
              disabled={!isPersisted}
              onChange={(offset_y_px) => patchGlow({ enabled: true, offset_y_px }, false)}
              onCommit={(offset_y_px) => patchGlow({ enabled: true, offset_y_px }, true)}
            />
          </div>
        </div>
      </CollapsibleEffectCard>

      {/* 6. Shadow */}
      <CollapsibleEffectCard
        title="Shadow"
        sectionKey="shadow"
        rankNumber={rankNumber}
        expanded={expandedMap.shadow}
        onToggleExpand={toggleExpand}
        enabled={shadow.enabled}
        onToggleEnabled={(enabled) => patchShadow({ enabled }, true)}
        disabled={!isPersisted}
        onReset={() =>
          patchShadow(
            {
              enabled: false,
              color: "#000000",
              opacity: 85,
              blur_px: 8,
              distance_px: 6,
              angle_deg: -45,
            },
            true,
          )
        }
      >
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex items-center gap-1.5">
            {EFFECT_COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={!isPersisted}
                aria-label={`Set Video Rank ${rankNumber} shadow color ${hex}`}
                onClick={() => patchShadow({ enabled: true, color: hex }, true)}
                style={{ backgroundColor: hex }}
                className={[
                  "h-4 w-4 shrink-0 cursor-pointer rounded-full border",
                  shadow.color === hex
                    ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                    : "border-white/30",
                ].join(" ")}
              />
            ))}
            <label
              style={{ backgroundColor: shadow.color }}
              className="relative ml-auto inline-flex h-5 w-7 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} shadow color`}
                value={shadow.color}
                onChange={(event) =>
                  patchShadow(
                    { enabled: true, color: sanitizePreviewHexColor(event.target.value, "#000000") },
                    true,
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Opacity</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} shadow opacity slider`}
            min={0}
            max={100}
            step={1}
            value={shadow.opacity}
            disabled={!isPersisted}
            onChange={(val) => patchShadow({ enabled: true, opacity: Math.round(val) }, false)}
            onCommit={(val) => patchShadow({ enabled: true, opacity: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} shadow opacity`}
            value={shadow.opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={!isPersisted}
            onChange={(opacity) => patchShadow({ enabled: true, opacity }, false)}
            onCommit={(opacity) => patchShadow({ enabled: true, opacity }, true)}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Blurriness</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} shadow blurriness slider`}
            min={0}
            max={40}
            step={1}
            value={shadow.blur_px}
            disabled={!isPersisted}
            onChange={(val) => patchShadow({ enabled: true, blur_px: Math.round(val) }, false)}
            onCommit={(val) => patchShadow({ enabled: true, blur_px: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} shadow blurriness`}
            value={shadow.blur_px}
            min={0}
            max={40}
            step={1}
            unit="px"
            disabled={!isPersisted}
            onChange={(blur_px) => patchShadow({ enabled: true, blur_px }, false)}
            onCommit={(blur_px) => patchShadow({ enabled: true, blur_px }, true)}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Distance</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} shadow distance slider`}
            min={0}
            max={40}
            step={1}
            value={shadow.distance_px}
            disabled={!isPersisted}
            onChange={(val) => patchShadow({ enabled: true, distance_px: Math.round(val) }, false)}
            onCommit={(val) => patchShadow({ enabled: true, distance_px: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} shadow distance`}
            value={shadow.distance_px}
            min={0}
            max={40}
            step={1}
            unit="px"
            disabled={!isPersisted}
            onChange={(distance_px) => patchShadow({ enabled: true, distance_px }, false)}
            onCommit={(distance_px) => patchShadow({ enabled: true, distance_px }, true)}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Angle</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} shadow angle slider`}
            min={-180}
            max={180}
            step={5}
            value={shadow.angle_deg}
            disabled={!isPersisted}
            onChange={(val) => patchShadow({ enabled: true, angle_deg: Math.round(val) }, false)}
            onCommit={(val) => patchShadow({ enabled: true, angle_deg: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} shadow angle`}
            value={shadow.angle_deg}
            min={-180}
            max={180}
            step={15}
            unit="°"
            disabled={!isPersisted}
            onChange={(angle_deg) => patchShadow({ enabled: true, angle_deg }, false)}
            onCommit={(angle_deg) => patchShadow({ enabled: true, angle_deg }, true)}
          />
        </div>
      </CollapsibleEffectCard>

      {/* 7. Curve (Real SVG textPath renderer) */}
      <CollapsibleEffectCard
        title="Curve"
        sectionKey="curve"
        rankNumber={rankNumber}
        expanded={expandedMap.curve}
        onToggleExpand={toggleExpand}
        enabled={curve.enabled}
        onToggleEnabled={(enabled) => patchCurve({ enabled }, true)}
        disabled={!isPersisted}
        onReset={() => patchCurve({ enabled: false, style: "arc_up", strength_deg: 0 }, true)}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {CURVE_STYLE_TILES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={!isPersisted}
              aria-label={`Set Video Rank ${rankNumber} curve style ${opt.label}`}
              aria-pressed={curve.enabled && curve.style === opt.value}
              onClick={() =>
                patchCurve(
                  {
                    enabled: true,
                    style: opt.value,
                    strength_deg: curve.strength_deg === 0 ? 35 : curve.strength_deg,
                  },
                  true,
                )
              }
              className={[
                "h-8 cursor-pointer rounded-[6px] border text-[11px] font-semibold transition-colors disabled:opacity-50",
                curve.enabled && curve.style === opt.value
                  ? "border-[var(--accent-primary-bright)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Strength</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} curve strength slider`}
            min={-120}
            max={120}
            step={1}
            value={curve.strength_deg}
            disabled={!isPersisted}
            onChange={(val) => patchCurve({ enabled: true, strength_deg: Math.round(val) }, false)}
            onCommit={(val) => patchCurve({ enabled: true, strength_deg: Math.round(val) }, true)}
          />
          <NumericStepper
            compact
            ariaLabel={`Video Rank ${rankNumber} curve strength`}
            value={curve.strength_deg}
            min={-120}
            max={120}
            step={5}
            unit="°"
            disabled={!isPersisted}
            onChange={(strength_deg) => patchCurve({ enabled: true, strength_deg }, false)}
            onCommit={(strength_deg) => patchCurve({ enabled: true, strength_deg }, true)}
          />
        </div>
      </CollapsibleEffectCard>
    </div>
  );
}
