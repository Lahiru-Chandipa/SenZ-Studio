import { Ban } from "lucide-react";
import {
  CLIP_TEXT_STYLE_PRESETS,
  type ClipTextStylePreset,
} from "../../../lib/composition/textPresets";

export interface TextPresetGridProps {
  /** Human-readable scope prefix for accessible labels (e.g. "Main ranking title"). */
  ariaScope: string;
  activePresetId: string | null | undefined;
  disabled: boolean;
  onSelectPreset: (preset: ClipTextStylePreset) => void;
}

/**
 * Shared, context-agnostic visual Preset Style grid over `CLIP_TEXT_STYLE_PRESETS`.
 * Receives explicit values and callbacks with zero coupling to global or per-clip state.
 */
export function TextPresetGrid({
  ariaScope,
  activePresetId,
  disabled,
  onSelectPreset,
}: TextPresetGridProps) {
  const normalizedActive = activePresetId ?? "none";

  return (
    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">Preset style</span>
        <span className="text-[10px] text-[var(--text-muted)]">
          Styles text only · preserves content
        </span>
      </div>
      <div
        role="group"
        aria-label={`${ariaScope} preset styles`}
        className="grid max-h-[164px] grid-cols-6 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-7"
      >
        {CLIP_TEXT_STYLE_PRESETS.map((preset) => {
          const isActive =
            preset.id === "none"
              ? normalizedActive === "none" || normalizedActive === ""
              : normalizedActive === preset.id;

          const textShadowParts: string[] = [];
          if (preset.shadow?.enabled) {
            textShadowParts.push(`1.5px 1.5px 3px ${preset.shadow.color ?? "#000000"}`);
          }
          if (preset.glow?.enabled) {
            const glowColor = preset.glow.color ?? preset.color;
            textShadowParts.push(`0 0 6px ${glowColor}`, `0 0 11px ${glowColor}`);
          }

          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              title={preset.label}
              aria-label={`Apply ${ariaScope} preset ${preset.label}`}
              aria-pressed={isActive}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelectPreset(preset)}
              style={{
                backgroundColor: preset.background?.enabled
                  ? preset.background.color ?? preset.tileBg
                  : preset.tileBg,
              }}
              className={[
                "inline-flex h-10 cursor-pointer items-center justify-center rounded-[7px] border transition-all disabled:cursor-not-allowed disabled:opacity-50",
                "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]",
                isActive
                  ? "border-[var(--accent-primary-bright)] ring-2 ring-[var(--accent-primary-bright)]/50"
                  : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]",
              ].join(" ")}
            >
              {preset.id === "none" ? (
                <Ban
                  className="h-4 w-4 text-[var(--text-secondary)]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              ) : (
                <span
                  aria-hidden="true"
                  style={{
                    color: preset.color,
                    fontWeight: preset.bold ? 800 : 600,
                    WebkitTextStroke:
                      preset.strokeEnabled && preset.strokeWidth > 0
                        ? `${Math.min(2.2, Math.max(0.8, preset.strokeWidth * 0.32))}px ${preset.strokeColor}`
                        : undefined,
                    paintOrder:
                      preset.strokeEnabled && preset.strokeWidth > 0 ? "stroke fill" : undefined,
                    textShadow: textShadowParts.length > 0 ? textShadowParts.join(", ") : undefined,
                  }}
                  className="select-none text-[15px] leading-none tracking-tight"
                >
                  Aa
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
