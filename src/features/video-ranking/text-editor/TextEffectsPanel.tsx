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

const EFFECT_COLOR_SWATCHES = [
  "#000000",
  "#FFFFFF",
  "#EF4444",
  "#FACC15",
  "#3B82F6",
  "#22C55E",
] as const;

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
  ariaScope: string;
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
  ariaScope,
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
              ariaLabel={`Enable ${ariaScope} ${title} effect`}
              onChange={onToggleEnabled}
            />
          ) : null}
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`Toggle ${ariaScope} ${title} section`}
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
          aria-label={`Reset ${ariaScope} ${title} effect`}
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

export interface TextEffectsPatch {
  x_percent?: number;
  y_percent?: number;
  stroke_enabled?: boolean;
  stroke_color?: string;
  stroke_width?: number;
  transform?: ClipTextTransform;
  blend?: ClipTextBlend;
  background?: ClipTextBackground;
  glow?: ClipTextGlow;
  shadow?: ClipTextShadow;
  curve?: ClipTextCurve;
}

export interface TextEffectsPanelProps {
  ariaScope: string;
  disabled: boolean;
  xPercent: number;
  yPercent: number;
  defaultResetX: number;
  defaultResetY: number;
  strokeEnabled: boolean | undefined;
  strokeColor: string;
  strokeWidth: number;
  transform: ClipTextTransform | null | undefined;
  blend: ClipTextBlend | null | undefined;
  background: ClipTextBackground | null | undefined;
  glow: ClipTextGlow | null | undefined;
  shadow: ClipTextShadow | null | undefined;
  curve: ClipTextCurve | null | undefined;
  onPatch: (patch: TextEffectsPatch, coalesceTag?: string) => void;
}

/**
 * Shared, context-agnostic 7-group Text Effects inspector (Position & Size, Blend, Stroke,
 * Background, Glow, Shadow, Curve) driven strictly by explicit props & callbacks.
 */
export function TextEffectsPanel({
  ariaScope,
  disabled,
  xPercent,
  yPercent,
  defaultResetX,
  defaultResetY,
  strokeEnabled: rawStrokeEnabled,
  strokeColor: rawStrokeColor,
  strokeWidth,
  transform: rawTransform,
  blend: rawBlend,
  background: rawBackground,
  glow: rawGlow,
  shadow: rawShadow,
  curve: rawCurve,
  onPatch,
}: TextEffectsPanelProps) {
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

  const transform = {
    scale_percent: rawTransform?.scale_percent ?? 100,
    uniform_scale: rawTransform?.uniform_scale ?? true,
    scale_x_percent: rawTransform?.scale_x_percent ?? 100,
    scale_y_percent: rawTransform?.scale_y_percent ?? 100,
    rotation_deg: rawTransform?.rotation_deg ?? 0,
  };

  const blend = {
    enabled: rawBlend?.enabled ?? false,
    mode: (rawBlend?.mode ?? "normal") as TextBlendMode,
    opacity: rawBlend?.opacity ?? 100,
  };

  const strokeEnabled = (rawStrokeEnabled ?? strokeWidth > 0) && strokeWidth > 0;
  const strokeColor = sanitizePreviewHexColor(rawStrokeColor, "#000000");

  const bg = {
    enabled: rawBackground?.enabled ?? false,
    style: (rawBackground?.style ?? "pill") as TextBackgroundStyle,
    color: sanitizePreviewHexColor(rawBackground?.color ?? "#000000", "#000000"),
    opacity: rawBackground?.opacity ?? 85,
    corner_radius_px: rawBackground?.corner_radius_px ?? 12,
    padding_x_px: rawBackground?.padding_x_px ?? 14,
    padding_y_px: rawBackground?.padding_y_px ?? 6,
    offset_x_px: rawBackground?.offset_x_px ?? 0,
    offset_y_px: rawBackground?.offset_y_px ?? 0,
  };

  const glow = {
    enabled: rawGlow?.enabled ?? false,
    preset: (rawGlow?.preset ?? "soft") as TextGlowPreset,
    color: sanitizePreviewHexColor(rawGlow?.color ?? "#FFFFFF", "#FFFFFF"),
    intensity: rawGlow?.intensity ?? 60,
    range_px: rawGlow?.range_px ?? 20,
    offset_x_px: rawGlow?.offset_x_px ?? 0,
    offset_y_px: rawGlow?.offset_y_px ?? 0,
  };

  const shadow = {
    enabled: rawShadow?.enabled ?? false,
    color: sanitizePreviewHexColor(rawShadow?.color ?? "#000000", "#000000"),
    opacity: rawShadow?.opacity ?? 85,
    blur_px: rawShadow?.blur_px ?? 8,
    distance_px: rawShadow?.distance_px ?? 6,
    angle_deg: rawShadow?.angle_deg ?? -45,
  };

  const curve = {
    enabled: rawCurve?.enabled ?? false,
    style: (rawCurve?.style ?? "arc_up") as TextCurveStyle,
    strength_deg: rawCurve?.strength_deg ?? 30,
  };

  const patchTransform = (patch: Partial<ClipTextTransform>, tag?: string) => {
    onPatch({ transform: { ...transform, ...patch } }, tag);
  };
  const patchBlend = (patch: Partial<ClipTextBlend>, tag?: string) => {
    onPatch({ blend: { ...blend, ...patch } }, tag);
  };
  const patchBg = (patch: Partial<ClipTextBackground>, tag?: string) => {
    onPatch({ background: { ...bg, ...patch } }, tag);
  };
  const patchGlow = (patch: Partial<ClipTextGlow>, tag?: string) => {
    onPatch({ glow: { ...glow, ...patch } }, tag);
  };
  const patchShadow = (patch: Partial<ClipTextShadow>, tag?: string) => {
    onPatch({ shadow: { ...shadow, ...patch } }, tag);
  };
  const patchCurve = (patch: Partial<ClipTextCurve>, tag?: string) => {
    onPatch({ curve: { ...curve, ...patch } }, tag);
  };

  return (
    <div className="space-y-2">
      {/* 1. Position & Size */}
      <CollapsibleEffectCard
        title="Position & Size"
        sectionKey="position"
        ariaScope={ariaScope}
        expanded={expandedMap.position}
        onToggleExpand={toggleExpand}
        disabled={disabled}
        onReset={() =>
          onPatch({
            x_percent: defaultResetX,
            y_percent: defaultResetY,
            transform: {
              scale_percent: 100,
              uniform_scale: true,
              scale_x_percent: 100,
              scale_y_percent: 100,
              rotation_deg: 0,
            },
          })
        }
      >
        {/* Scale */}
        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Scale</span>
          <SliderBar
            ariaLabel={`${ariaScope} scale slider`}
            min={25}
            max={300}
            step={1}
            value={transform.scale_percent}
            disabled={disabled}
            onChange={(val) => {
              const s = Math.round(val);
              patchTransform(
                transform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                "fx-scale",
              );
            }}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} scale`}
            value={transform.scale_percent}
            min={25}
            max={300}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(s) =>
              patchTransform(
                transform.uniform_scale
                  ? { scale_percent: s, scale_x_percent: s, scale_y_percent: s }
                  : { scale_percent: s },
                "fx-scale",
              )
            }
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-[var(--text-muted)]">Uniform scale</span>
          <ToggleSwitch
            checked={transform.uniform_scale}
            disabled={disabled}
            ariaLabel={`${ariaScope} uniform scale`}
            onChange={(uniform_scale) =>
              patchTransform(
                uniform_scale
                  ? {
                      uniform_scale: true,
                      scale_x_percent: transform.scale_percent,
                      scale_y_percent: transform.scale_percent,
                    }
                  : { uniform_scale: false },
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
                ariaLabel={`${ariaScope} scale X`}
                value={transform.scale_x_percent}
                min={25}
                max={300}
                step={5}
                unit="%"
                disabled={disabled}
                onChange={(scale_x_percent) => patchTransform({ scale_x_percent }, "fx-scalex")}
              />
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] text-[var(--text-muted)]">Scale Y</span>
              <NumericStepper
                compact
                ariaLabel={`${ariaScope} scale Y`}
                value={transform.scale_y_percent}
                min={25}
                max={300}
                step={5}
                unit="%"
                disabled={disabled}
                onChange={(scale_y_percent) => patchTransform({ scale_y_percent }, "fx-scaley")}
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
              ariaLabel={`${ariaScope} effects X position`}
              value={xPercent}
              min={0}
              max={100}
              step={2}
              unit="%"
              disabled={disabled}
              onChange={(x_percent) => onPatch({ x_percent }, "fx-posx")}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Pos Y</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} effects Y position`}
              value={yPercent}
              min={0}
              max={100}
              step={2}
              unit="%"
              disabled={disabled}
              onChange={(y_percent) => onPatch({ y_percent }, "fx-posy")}
            />
          </div>
        </div>

        {/* Rotation */}
        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Rotate</span>
          <SliderBar
            ariaLabel={`${ariaScope} rotation slider`}
            min={-180}
            max={180}
            step={1}
            value={transform.rotation_deg}
            disabled={disabled}
            onChange={(val) => patchTransform({ rotation_deg: Math.round(val) }, "fx-rot")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} rotation`}
            value={transform.rotation_deg}
            min={-180}
            max={180}
            step={5}
            unit="°"
            disabled={disabled}
            onChange={(rotation_deg) => patchTransform({ rotation_deg }, "fx-rot")}
          />
        </div>

        {/* Quick Canvas Align */}
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Align</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            <button
              type="button"
              disabled={disabled}
              title="Align Left"
              aria-label={`Snap ${ariaScope} left`}
              onClick={() => onPatch({ x_percent: 20 })}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignStartVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Center Horizontally"
              aria-label={`Snap ${ariaScope} center horizontally`}
              onClick={() => onPatch({ x_percent: 50 })}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignCenterVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Align Right"
              aria-label={`Snap ${ariaScope} right`}
              onClick={() => onPatch({ x_percent: 80 })}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignEndVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            <button
              type="button"
              disabled={disabled}
              title="Align Top"
              aria-label={`Snap ${ariaScope} top`}
              onClick={() => onPatch({ y_percent: 0 })}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignStartHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Center Vertically"
              aria-label={`Snap ${ariaScope} center vertically`}
              onClick={() => onPatch({ y_percent: 45 })}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <AlignCenterHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Align Bottom"
              aria-label={`Snap ${ariaScope} bottom`}
              onClick={() => onPatch({ y_percent: 82 })}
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
        ariaScope={ariaScope}
        expanded={expandedMap.blend}
        onToggleExpand={toggleExpand}
        enabled={blend.enabled}
        onToggleEnabled={(enabled) => patchBlend({ enabled })}
        disabled={disabled}
        onReset={() => patchBlend({ enabled: false, mode: "normal", opacity: 100 })}
      >
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Mode</span>
          <select
            aria-label={`${ariaScope} blend mode`}
            disabled={disabled}
            value={blend.mode}
            onChange={(event) =>
              patchBlend({ enabled: true, mode: event.target.value as TextBlendMode })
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
            ariaLabel={`${ariaScope} blend opacity slider`}
            min={0}
            max={100}
            step={1}
            value={blend.opacity}
            disabled={disabled}
            onChange={(val) => patchBlend({ enabled: true, opacity: Math.round(val) }, "fx-blend")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} blend opacity`}
            value={blend.opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(opacity) => patchBlend({ enabled: true, opacity }, "fx-blend")}
          />
        </div>
      </CollapsibleEffectCard>

      {/* 3. Stroke */}
      <CollapsibleEffectCard
        title="Stroke"
        sectionKey="stroke"
        ariaScope={ariaScope}
        expanded={expandedMap.stroke}
        onToggleExpand={toggleExpand}
        enabled={strokeEnabled}
        onToggleEnabled={(enabled) =>
          onPatch({
            stroke_enabled: enabled,
            stroke_width: enabled ? Math.max(2, strokeWidth) : 0,
          })
        }
        disabled={disabled}
        onReset={() => onPatch({ stroke_enabled: true, stroke_color: "#000000", stroke_width: 2 })}
      >
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex items-center gap-1.5">
            {EFFECT_COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={disabled}
                aria-label={`Set ${ariaScope} effects stroke color ${hex}`}
                onClick={() =>
                  onPatch({
                    stroke_enabled: true,
                    stroke_color: hex,
                    stroke_width: Math.max(1, strokeWidth),
                  })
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
                disabled={disabled}
                aria-label={`${ariaScope} effects stroke color`}
                value={strokeColor}
                onChange={(event) =>
                  onPatch(
                    {
                      stroke_enabled: true,
                      stroke_color: sanitizePreviewHexColor(event.target.value, "#000000"),
                    },
                    "fx-stroke-color",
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
            ariaLabel={`${ariaScope} effects stroke thickness slider`}
            min={0}
            max={12}
            step={1}
            value={strokeWidth}
            disabled={disabled}
            onChange={(val) => {
              const w = Math.round(val);
              onPatch({ stroke_width: w, stroke_enabled: w > 0 }, "fx-stroke-w");
            }}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} effects stroke thickness`}
            value={strokeWidth}
            min={0}
            max={12}
            step={1}
            unit="px"
            disabled={disabled}
            onChange={(w) => onPatch({ stroke_width: w, stroke_enabled: w > 0 }, "fx-stroke-w")}
          />
        </div>
      </CollapsibleEffectCard>

      {/* 4. Background (Unified with Bubble Tab) */}
      <CollapsibleEffectCard
        title="Background"
        sectionKey="background"
        ariaScope={ariaScope}
        expanded={expandedMap.background}
        onToggleExpand={toggleExpand}
        enabled={bg.enabled}
        onToggleEnabled={(enabled) => patchBg({ enabled })}
        disabled={disabled}
        onReset={() =>
          patchBg({
            enabled: false,
            style: "pill",
            color: "#000000",
            opacity: 85,
            corner_radius_px: 12,
            padding_x_px: 14,
            padding_y_px: 6,
            offset_x_px: 0,
            offset_y_px: 0,
          })
        }
      >
        <div className="grid grid-cols-3 gap-1.5">
          {BG_LAYOUT_TILES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              aria-label={`Set ${ariaScope} text background layout ${opt.label}`}
              aria-pressed={bg.enabled && bg.style === opt.value}
              onClick={() => patchBg({ enabled: true, style: opt.value })}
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
                disabled={disabled}
                aria-label={`Set ${ariaScope} text background color ${hex}`}
                onClick={() => patchBg({ enabled: true, color: hex })}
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
                disabled={disabled}
                aria-label={`${ariaScope} text background color`}
                value={bg.color}
                onChange={(event) =>
                  patchBg(
                    { enabled: true, color: sanitizePreviewHexColor(event.target.value, "#000000") },
                    "fx-bg-color",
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
            ariaLabel={`${ariaScope} text background opacity`}
            min={0}
            max={100}
            step={1}
            value={bg.opacity}
            disabled={disabled}
            onChange={(val) => patchBg({ enabled: true, opacity: Math.round(val) }, "fx-bg-op")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} text background opacity value`}
            value={bg.opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(opacity) => patchBg({ enabled: true, opacity }, "fx-bg-op")}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Rounded</span>
          <SliderBar
            ariaLabel={`${ariaScope} text background radius`}
            min={0}
            max={64}
            step={1}
            value={bg.corner_radius_px}
            disabled={disabled}
            onChange={(val) =>
              patchBg({ enabled: true, corner_radius_px: Math.round(val) }, "fx-bg-rad")
            }
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} text background radius value`}
            value={bg.corner_radius_px}
            min={0}
            max={64}
            step={2}
            unit="px"
            disabled={disabled}
            onChange={(corner_radius_px) => patchBg({ enabled: true, corner_radius_px }, "fx-bg-rad")}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Width</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} text background width`}
              value={bg.padding_x_px}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(padding_x_px) => patchBg({ enabled: true, padding_x_px }, "fx-bg-w")}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Height</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} text background height`}
              value={bg.padding_y_px}
              min={0}
              max={80}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(padding_y_px) => patchBg({ enabled: true, padding_y_px }, "fx-bg-h")}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">X-offset</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} text background X offset`}
              value={bg.offset_x_px}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(offset_x_px) => patchBg({ enabled: true, offset_x_px }, "fx-bg-ox")}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Y-offset</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} text background Y offset`}
              value={bg.offset_y_px}
              min={-100}
              max={100}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(offset_y_px) => patchBg({ enabled: true, offset_y_px }, "fx-bg-oy")}
            />
          </div>
        </div>
      </CollapsibleEffectCard>

      {/* 5. Glow */}
      <CollapsibleEffectCard
        title="Glow"
        sectionKey="glow"
        ariaScope={ariaScope}
        expanded={expandedMap.glow}
        onToggleExpand={toggleExpand}
        enabled={glow.enabled}
        onToggleEnabled={(enabled) => patchGlow({ enabled })}
        disabled={disabled}
        onReset={() =>
          patchGlow({
            enabled: false,
            preset: "soft",
            color: "#FFFFFF",
            intensity: 60,
            range_px: 20,
            offset_x_px: 0,
            offset_y_px: 0,
          })
        }
      >
        <div className="grid grid-cols-3 gap-1.5">
          {GLOW_PRESET_TILES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              aria-label={`Set ${ariaScope} glow preset ${opt.label}`}
              aria-pressed={glow.enabled && glow.preset === opt.value}
              onClick={() => patchGlow({ enabled: true, preset: opt.value })}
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
                disabled={disabled}
                aria-label={`Set ${ariaScope} glow color ${hex}`}
                onClick={() => patchGlow({ enabled: true, color: hex })}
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
                disabled={disabled}
                aria-label={`${ariaScope} glow color`}
                value={glow.color}
                onChange={(event) =>
                  patchGlow(
                    { enabled: true, color: sanitizePreviewHexColor(event.target.value, "#FFFFFF") },
                    "fx-glow-c",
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
            ariaLabel={`${ariaScope} glow intensity slider`}
            min={0}
            max={100}
            step={1}
            value={glow.intensity}
            disabled={disabled}
            onChange={(val) => patchGlow({ enabled: true, intensity: Math.round(val) }, "fx-glow-i")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} glow intensity`}
            value={glow.intensity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(intensity) => patchGlow({ enabled: true, intensity }, "fx-glow-i")}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Range</span>
          <SliderBar
            ariaLabel={`${ariaScope} glow range slider`}
            min={0}
            max={60}
            step={1}
            value={glow.range_px}
            disabled={disabled}
            onChange={(val) => patchGlow({ enabled: true, range_px: Math.round(val) }, "fx-glow-r")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} glow range`}
            value={glow.range_px}
            min={0}
            max={60}
            step={2}
            unit="px"
            disabled={disabled}
            onChange={(range_px) => patchGlow({ enabled: true, range_px }, "fx-glow-r")}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">X-offset</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} glow X offset`}
              value={glow.offset_x_px}
              min={-40}
              max={40}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(offset_x_px) => patchGlow({ enabled: true, offset_x_px }, "fx-glow-ox")}
            />
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Y-offset</span>
            <NumericStepper
              compact
              ariaLabel={`${ariaScope} glow Y offset`}
              value={glow.offset_y_px}
              min={-40}
              max={40}
              step={2}
              unit="px"
              disabled={disabled}
              onChange={(offset_y_px) => patchGlow({ enabled: true, offset_y_px }, "fx-glow-oy")}
            />
          </div>
        </div>
      </CollapsibleEffectCard>

      {/* 6. Shadow */}
      <CollapsibleEffectCard
        title="Shadow"
        sectionKey="shadow"
        ariaScope={ariaScope}
        expanded={expandedMap.shadow}
        onToggleExpand={toggleExpand}
        enabled={shadow.enabled}
        onToggleEnabled={(enabled) => patchShadow({ enabled })}
        disabled={disabled}
        onReset={() =>
          patchShadow({
            enabled: false,
            color: "#000000",
            opacity: 85,
            blur_px: 8,
            distance_px: 6,
            angle_deg: -45,
          })
        }
      >
        <div className="grid grid-cols-[84px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex items-center gap-1.5">
            {EFFECT_COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                disabled={disabled}
                aria-label={`Set ${ariaScope} shadow color ${hex}`}
                onClick={() => patchShadow({ enabled: true, color: hex })}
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
                disabled={disabled}
                aria-label={`${ariaScope} shadow color`}
                value={shadow.color}
                onChange={(event) =>
                  patchShadow(
                    { enabled: true, color: sanitizePreviewHexColor(event.target.value, "#000000") },
                    "fx-sh-c",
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
            ariaLabel={`${ariaScope} shadow opacity slider`}
            min={0}
            max={100}
            step={1}
            value={shadow.opacity}
            disabled={disabled}
            onChange={(val) => patchShadow({ enabled: true, opacity: Math.round(val) }, "fx-sh-op")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} shadow opacity`}
            value={shadow.opacity}
            min={0}
            max={100}
            step={5}
            unit="%"
            disabled={disabled}
            onChange={(opacity) => patchShadow({ enabled: true, opacity }, "fx-sh-op")}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Blurriness</span>
          <SliderBar
            ariaLabel={`${ariaScope} shadow blurriness slider`}
            min={0}
            max={40}
            step={1}
            value={shadow.blur_px}
            disabled={disabled}
            onChange={(val) => patchShadow({ enabled: true, blur_px: Math.round(val) }, "fx-sh-bl")}
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} shadow blurriness`}
            value={shadow.blur_px}
            min={0}
            max={40}
            step={1}
            unit="px"
            disabled={disabled}
            onChange={(blur_px) => patchShadow({ enabled: true, blur_px }, "fx-sh-bl")}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Distance</span>
          <SliderBar
            ariaLabel={`${ariaScope} shadow distance slider`}
            min={0}
            max={40}
            step={1}
            value={shadow.distance_px}
            disabled={disabled}
            onChange={(val) =>
              patchShadow({ enabled: true, distance_px: Math.round(val) }, "fx-sh-dist")
            }
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} shadow distance`}
            value={shadow.distance_px}
            min={0}
            max={40}
            step={1}
            unit="px"
            disabled={disabled}
            onChange={(distance_px) => patchShadow({ enabled: true, distance_px }, "fx-sh-dist")}
          />
        </div>

        <div className="grid grid-cols-[84px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Angle</span>
          <SliderBar
            ariaLabel={`${ariaScope} shadow angle slider`}
            min={-180}
            max={180}
            step={5}
            value={shadow.angle_deg}
            disabled={disabled}
            onChange={(val) =>
              patchShadow({ enabled: true, angle_deg: Math.round(val) }, "fx-sh-ang")
            }
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} shadow angle`}
            value={shadow.angle_deg}
            min={-180}
            max={180}
            step={15}
            unit="°"
            disabled={disabled}
            onChange={(angle_deg) => patchShadow({ enabled: true, angle_deg }, "fx-sh-ang")}
          />
        </div>
      </CollapsibleEffectCard>

      {/* 7. Curve */}
      <CollapsibleEffectCard
        title="Curve"
        sectionKey="curve"
        ariaScope={ariaScope}
        expanded={expandedMap.curve}
        onToggleExpand={toggleExpand}
        enabled={curve.enabled}
        onToggleEnabled={(enabled) => patchCurve({ enabled })}
        disabled={disabled}
        onReset={() => patchCurve({ enabled: false, style: "arc_up", strength_deg: 0 })}
      >
        <div className="grid grid-cols-2 gap-1.5">
          {CURVE_STYLE_TILES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              aria-label={`Set ${ariaScope} curve style ${opt.label}`}
              aria-pressed={curve.enabled && curve.style === opt.value}
              onClick={() =>
                patchCurve({
                  enabled: true,
                  style: opt.value,
                  strength_deg: curve.strength_deg === 0 ? 35 : curve.strength_deg,
                })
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
            ariaLabel={`${ariaScope} curve strength slider`}
            min={-120}
            max={120}
            step={1}
            value={curve.strength_deg}
            disabled={disabled}
            onChange={(val) =>
              patchCurve({ enabled: true, strength_deg: Math.round(val) }, "fx-curve")
            }
          />
          <NumericStepper
            compact
            ariaLabel={`${ariaScope} curve strength`}
            value={curve.strength_deg}
            min={-120}
            max={120}
            step={5}
            unit="°"
            disabled={disabled}
            onChange={(strength_deg) => patchCurve({ enabled: true, strength_deg }, "fx-curve")}
          />
        </div>
      </CollapsibleEffectCard>
    </div>
  );
}
