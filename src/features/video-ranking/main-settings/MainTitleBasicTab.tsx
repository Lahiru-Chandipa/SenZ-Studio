import { useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, Smile } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { SliderBar } from "../../../components/ui/SliderBar";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import {
  HEADER_FONT_STACKS,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import type { RichTextBaseStyle, TextCaseMode } from "../../../lib/composition/richText";
import type { ClipTextStylePreset } from "../../../lib/composition/textPresets";
import {
  HEADER_FONT_FAMILY_OPTIONS,
  type HeaderAlignment,
  type HeaderFontFamily,
  type RankingHeaderStyle,
} from "../../../lib/schemas/ranking";
import { TextPresetGrid } from "../text-editor/TextPresetGrid";

const TITLE_COLOR_SWATCHES = ["#FFFFFF", "#EF4444", "#FACC15", "#60A5FA", "#34D399"] as const;
const STROKE_COLOR_SWATCHES = ["#000000", "#FFFFFF", "#EF4444", "#F59E0B", "#1E3A8A"] as const;
const RANKING_EMOJI_PRESETS = [
  "🔥",
  "🏆",
  "⚡",
  "😱",
  "🤯",
  "🎬",
  "👑",
  "💯",
  "🚀",
  "🎯",
  "⭐",
  "😂",
] as const;

const ALIGNMENTS: readonly { value: HeaderAlignment; label: string; Icon: typeof AlignLeft }[] = [
  { value: "left", label: "left", Icon: AlignLeft },
  { value: "center", label: "center", Icon: AlignCenter },
  { value: "right", label: "right", Icon: AlignRight },
];

const CASE_ACTIONS: readonly {
  mode: TextCaseMode;
  shortLabel: string;
  ariaLabelSuffix: string;
}[] = [
  { mode: "uppercase", shortLabel: "TT", ariaLabelSuffix: "uppercase" },
  { mode: "lowercase", shortLabel: "tt", ariaLabelSuffix: "lowercase" },
  { mode: "title", shortLabel: "Tt", ariaLabelSuffix: "title case" },
];

export interface MainTitleBasicTabProps {
  style: RankingHeaderStyle;
  activeSelectionStyle: RichTextBaseStyle;
  disabled: boolean;
  emojiDisabled: boolean;
  emojiOpen: boolean;
  onToggleEmojiPicker: () => void;
  onInsertEmoji: (emoji: string) => void;
  onFontFamilyChange: (font: HeaderFontFamily) => void;
  onFontSizeChange: (size: number) => void;
  onToggleBold: () => void;
  onToggleUnderline: () => void;
  onToggleItalic: () => void;
  onApplyCase: (mode: TextCaseMode) => void;
  onColorChange: (hex: string, coalesceTag?: string) => void;
  onLetterSpacingChange: (letterSpacingPx: number) => void;
  onLineHeightChange: (lineHeightPercent: number) => void;
  onAlignmentChange: (alignment: HeaderAlignment) => void;
  onPositionChange: (patch: { x_percent?: number; y_percent?: number }, tag?: string) => void;
  onStrokeChange: (
    patch: { stroke_width?: number; stroke_color?: string; stroke_enabled?: boolean },
    tag?: string,
  ) => void;
  onSelectPreset: (preset: ClipTextStylePreset) => void;
}

/**
 * Main Ranking Title → Basic tab mirroring the exact structure of Individual Clip Settings →
 * Video Title → Basic while reading and writing strictly the global `RankingHeaderStyle`.
 */
export function MainTitleBasicTab({
  style,
  activeSelectionStyle,
  disabled,
  emojiDisabled,
  emojiOpen,
  onToggleEmojiPicker,
  onInsertEmoji,
  onFontFamilyChange,
  onFontSizeChange,
  onToggleBold,
  onToggleUnderline,
  onToggleItalic,
  onApplyCase,
  onColorChange,
  onLetterSpacingChange,
  onLineHeightChange,
  onAlignmentChange,
  onPositionChange,
  onStrokeChange,
  onSelectPreset,
}: MainTitleBasicTabProps) {
  const [hexDraft, setHexDraft] = useState<string | null>(null);

  const resolvedColor = sanitizePreviewHexColor(activeSelectionStyle.color, "#FFFFFF");
  const displayedHex = hexDraft ?? resolvedColor;
  const letterSpacingPx = style.letter_spacing_px ?? 0;
  const lineHeightPercent = style.line_height_percent ?? 120;
  const strokeEnabled =
    (style.stroke_enabled ?? style.stroke_width > 0) && style.stroke_width > 0;
  const safeStrokeColor = sanitizePreviewHexColor(style.stroke_color, "#000000");

  const commitHexDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
      const normalized = trimmed.startsWith("#")
        ? trimmed.toUpperCase()
        : `#${trimmed.toUpperCase()}`;
      onColorChange(normalized);
    }
    setHexDraft(null);
  };

  return (
    <div className="space-y-2.5">
      {/* Core Typography Controls */}
      <div className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        {/* Font */}
        <div className="grid grid-cols-[78px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Font</span>
          <select
            aria-label="Ranking title font family"
            disabled={disabled}
            value={activeSelectionStyle.fontFamily}
            onChange={(event) => onFontFamilyChange(event.target.value as HeaderFontFamily)}
            style={{ fontFamily: HEADER_FONT_STACKS[activeSelectionStyle.fontFamily] }}
            className="h-7 w-full cursor-pointer rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-[11.5px] font-semibold text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-50"
          >
            {HEADER_FONT_FAMILY_OPTIONS.map((font) => (
              <option
                key={font}
                value={font}
                className="bg-[var(--bg-panel)] text-[var(--text-primary)]"
              >
                {font}
              </option>
            ))}
          </select>
        </div>

        {/* Font Size */}
        <div className="grid grid-cols-[78px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Font size</span>
          <SliderBar
            ariaLabel="Main ranking title basic font size slider"
            min={14}
            max={96}
            step={1}
            value={activeSelectionStyle.fontSizePx}
            disabled={disabled}
            onChange={(val) => onFontSizeChange(Math.round(val))}
          />
          <NumericStepper
            compact
            ariaLabel="Ranking title font size"
            value={activeSelectionStyle.fontSizePx}
            min={14}
            max={96}
            step={2}
            unit="px"
            disabled={disabled}
            onChange={onFontSizeChange}
          />
        </div>

        {/* Style (B / U / I) & Case (TT / tt / Tt) */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="grid grid-cols-[78px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Style</span>
            <div className="inline-flex h-7 w-fit items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
              <button
                type="button"
                disabled={disabled}
                aria-label="Toggle ranking title bold"
                aria-pressed={activeSelectionStyle.bold}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onToggleBold}
                className={[
                  "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[4px] text-[11.5px] font-bold transition-colors disabled:opacity-50",
                  activeSelectionStyle.bold
                    ? "bg-[var(--accent-primary)] text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                B
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="Toggle main ranking title underline"
                aria-pressed={Boolean(activeSelectionStyle.underline)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onToggleUnderline}
                className={[
                  "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[4px] text-[11.5px] font-semibold underline transition-colors disabled:opacity-50",
                  activeSelectionStyle.underline
                    ? "bg-[var(--accent-primary)] text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                U
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="Toggle ranking title italic"
                aria-pressed={activeSelectionStyle.italic}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onToggleItalic}
                className={[
                  "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[4px] font-serif text-[12px] italic transition-colors disabled:opacity-50",
                  activeSelectionStyle.italic
                    ? "bg-[var(--accent-primary)] text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                I
              </button>
            </div>
          </div>

          <div className="grid grid-cols-[54px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Case</span>
            <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
              {CASE_ACTIONS.map(({ mode, shortLabel, ariaLabelSuffix }) => (
                <button
                  key={mode}
                  type="button"
                  disabled={disabled}
                  aria-label={`Convert main ranking title to ${ariaLabelSuffix}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onApplyCase(mode)}
                  className="inline-flex h-6 cursor-pointer items-center justify-center rounded-[4px] px-2 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {shortLabel}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Color + Emoji */}
        <div className="grid grid-cols-[78px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="relative flex flex-wrap items-center gap-1.5">
            <label
              title="Custom main title color"
              style={{ backgroundColor: resolvedColor }}
              className="relative inline-flex h-6 w-8 shrink-0 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={disabled}
                aria-label="Ranking title text color"
                value={resolvedColor}
                onChange={(event) => onColorChange(event.target.value, "text-color")}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
            <input
              type="text"
              disabled={disabled}
              aria-label="Main ranking title hex color"
              value={displayedHex}
              onChange={(event) => setHexDraft(event.target.value)}
              onBlur={() => commitHexDraft(displayedHex)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  commitHexDraft(displayedHex);
                } else if (event.key === "Escape") {
                  setHexDraft(null);
                }
              }}
              className="font-mono-code h-6 w-[76px] rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-1.5 text-[11px] text-[var(--text-primary)] uppercase focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-50"
            />
            <div className="flex items-center gap-1">
              {TITLE_COLOR_SWATCHES.map((hex) => {
                const active = resolvedColor === hex;
                return (
                  <button
                    key={hex}
                    type="button"
                    disabled={disabled}
                    aria-label={`Set ranking title color ${hex}`}
                    aria-pressed={active}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onColorChange(hex)}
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
            </div>

            <span className="mx-0.5 h-4 w-px bg-[var(--border-strong)]" aria-hidden="true" />

            <button
              type="button"
              disabled={emojiDisabled}
              aria-label="Insert emoji into ranking title"
              aria-expanded={emojiOpen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onToggleEmojiPicker}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--track-ranking)] transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Smile className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {emojiOpen ? (
              <div
                role="dialog"
                aria-label="Ranking title emoji picker"
                className="absolute top-8 left-0 z-30 grid w-[196px] grid-cols-6 gap-1 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl"
              >
                {RANKING_EMOJI_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`Insert ${emoji} emoji`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onInsertEmoji(emoji)}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[14px] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Character & Line spacing */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="grid grid-cols-[78px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Character</span>
            <NumericStepper
              compact
              ariaLabel="Main ranking title character spacing"
              value={letterSpacingPx}
              min={-4}
              max={24}
              step={1}
              unit="px"
              disabled={disabled}
              onChange={onLetterSpacingChange}
            />
          </div>
          <div className="grid grid-cols-[54px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Line</span>
            <NumericStepper
              compact
              ariaLabel="Main ranking title line spacing"
              value={lineHeightPercent}
              min={80}
              max={220}
              step={5}
              unit="%"
              disabled={disabled}
              onChange={onLineHeightChange}
            />
          </div>
        </div>

        {/* Alignment */}
        <div className="grid grid-cols-[78px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Alignment</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            {ALIGNMENTS.map(({ value, label, Icon }) => {
              const active = style.alignment === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-label={`Align ranking title ${label}`}
                  aria-pressed={active}
                  onMouseDown={(event) => event.preventDefault()}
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

      {/* Title Position & Stroke Outline Quick Cards (Canonical Sync) */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Title Position
            </span>
            <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
              {style.x_percent}% · {style.y_percent}%
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">X</span>
              <NumericStepper
                compact
                ariaLabel="Main ranking title X position"
                value={style.x_percent}
                min={0}
                max={100}
                step={2}
                unit="%"
                disabled={disabled}
                onChange={(x_percent) => onPositionChange({ x_percent }, "header-x")}
              />
            </div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Y</span>
              <NumericStepper
                compact
                ariaLabel="Main ranking title Y position"
                value={style.y_percent}
                min={0}
                max={100}
                step={2}
                unit="%"
                disabled={disabled}
                onChange={(y_percent) => onPositionChange({ y_percent }, "header-y")}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ToggleSwitch
                checked={strokeEnabled}
                disabled={disabled}
                ariaLabel="Enable main ranking title stroke"
                onChange={(enabled) =>
                  onStrokeChange({
                    stroke_enabled: enabled,
                    stroke_width: enabled ? Math.max(2, style.stroke_width) : 0,
                  })
                }
              />
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Stroke Outline
              </span>
            </div>
            <NumericStepper
              compact
              ariaLabel="Main ranking title basic stroke thickness"
              value={style.stroke_width}
              min={0}
              max={12}
              step={1}
              unit="px"
              disabled={disabled}
              onChange={(stroke_width) =>
                onStrokeChange(
                  { stroke_width, stroke_enabled: stroke_width > 0 },
                  "stroke-width",
                )
              }
            />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            {STROKE_COLOR_SWATCHES.map((hex) => {
              const active = safeStrokeColor === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  disabled={disabled}
                  aria-label={`Set main ranking title basic stroke color ${hex}`}
                  aria-pressed={active}
                  onClick={() => onStrokeChange({ stroke_color: hex, stroke_enabled: true })}
                  style={{ backgroundColor: hex }}
                  className={[
                    "h-4 w-4 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                    active
                      ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                      : "border-white/25",
                  ].join(" ")}
                />
              );
            })}
            <label
              title="Custom main title stroke color"
              style={{ backgroundColor: safeStrokeColor }}
              className="relative ml-auto inline-flex h-4 w-7 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
            >
              <input
                type="color"
                disabled={disabled}
                aria-label="Main ranking title basic stroke color"
                value={safeStrokeColor}
                onChange={(event) =>
                  onStrokeChange(
                    {
                      stroke_color: sanitizePreviewHexColor(event.target.value, "#000000"),
                      stroke_enabled: true,
                    },
                    "stroke-color",
                  )
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Scrollable Preset Style Grid (Reusing Shared 23-Preset Catalogue) */}
      <TextPresetGrid
        ariaScope="Main ranking title"
        activePresetId={style.preset_id}
        disabled={disabled}
        onSelectPreset={onSelectPreset}
      />
    </div>
  );
}
