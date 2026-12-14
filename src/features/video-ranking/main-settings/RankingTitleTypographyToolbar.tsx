import { memo } from "react";
import { AlignCenter, AlignLeft, AlignRight, Redo2, Smile, Undo2 } from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import {
  HEADER_FONT_STACKS,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import {
  HEADER_FONT_FAMILY_OPTIONS,
  type HeaderAlignment,
  type HeaderFontFamily,
} from "../../../lib/schemas/ranking";

const ALIGNMENTS: readonly { value: HeaderAlignment; label: string; Icon: typeof AlignLeft }[] = [
  { value: "left", label: "Align ranking title left", Icon: AlignLeft },
  { value: "center", label: "Align ranking title center", Icon: AlignCenter },
  { value: "right", label: "Align ranking title right", Icon: AlignRight },
];

const QUICK_TEXT_SWATCHES = ["#FFFFFF", "#EF4444", "#FACC15", "#60A5FA", "#34D399"] as const;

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

export interface RankingTitleTypographyToolbarProps {
  fontFamily: HeaderFontFamily;
  fontSizePx: number;
  bold: boolean;
  italic: boolean;
  alignment: HeaderAlignment;
  color: string;
  emojiOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  disabled: boolean;
  styleControlsDisabled: boolean;
  onFontFamilyChange: (fontFamily: HeaderFontFamily) => void;
  onFontSizeChange: (fontSize: number) => void;
  onToggleBold: () => void;
  onToggleItalic: () => void;
  onAlignmentChange: (alignment: HeaderAlignment) => void;
  onColorChange: (hex: string, coalesceTag?: string) => void;
  onToggleEmojiPicker: () => void;
  onInsertEmoji: (emoji: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const RankingTitleTypographyToolbar = memo(function RankingTitleTypographyToolbar({
  fontFamily,
  fontSizePx,
  bold,
  italic,
  alignment,
  color,
  emojiOpen,
  canUndo,
  canRedo,
  disabled,
  styleControlsDisabled,
  onFontFamilyChange,
  onFontSizeChange,
  onToggleBold,
  onToggleItalic,
  onAlignmentChange,
  onColorChange,
  onToggleEmojiPicker,
  onInsertEmoji,
  onUndo,
  onRedo,
}: RankingTitleTypographyToolbarProps) {
  const safeColor = sanitizePreviewHexColor(color, "#FFFFFF");

  return (
    <div
      aria-label="Title formatting controls"
      className="mt-3 flex flex-wrap items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-1.5"
    >
      {/* Font Family Selector */}
      <select
        aria-label="Ranking title font family"
        disabled={styleControlsDisabled}
        value={fontFamily}
        onChange={(event) => onFontFamilyChange(event.target.value as HeaderFontFamily)}
        style={{ fontFamily: HEADER_FONT_STACKS[fontFamily] }}
        className="h-7 cursor-pointer rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 text-[11px] font-semibold text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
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

      {/* Font Size Stepper (Direct Numeric Input + Decrease/Increase) */}
      <NumericStepper
        compact
        ariaLabel="Ranking title font size"
        value={fontSizePx}
        min={14}
        max={96}
        step={2}
        unit="px"
        disabled={styleControlsDisabled}
        onChange={onFontSizeChange}
      />

      {/* Bold & Italic Group */}
      <div className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5 text-[11px] text-[var(--text-secondary)]">
        <button
          type="button"
          disabled={styleControlsDisabled}
          aria-label="Toggle ranking title bold"
          aria-pressed={bold}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleBold}
          className={[
            "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-50",
            bold
              ? "bg-[var(--accent-primary)] text-white"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
          ].join(" ")}
        >
          B
        </button>
        <button
          type="button"
          disabled={styleControlsDisabled}
          aria-label="Toggle ranking title italic"
          aria-pressed={italic}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleItalic}
          className={[
            "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] font-serif italic transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-50",
            italic
              ? "bg-[var(--accent-primary)] text-white"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
          ].join(" ")}
        >
          I
        </button>
      </div>

      {/* Alignment Group */}
      <div className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5 text-[var(--text-secondary)]">
        {ALIGNMENTS.map(({ value, label, Icon }) => {
          const active = alignment === value;
          return (
            <button
              key={value}
              type="button"
              disabled={styleControlsDisabled}
              aria-label={label}
              aria-pressed={active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onAlignmentChange(value)}
              className={[
                "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-50",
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

      {/* Colour Palette + Custom Picker + Emoji Popover */}
      <div className="relative inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2">
        {QUICK_TEXT_SWATCHES.map((hex) => {
          const active = safeColor.toUpperCase() === hex;
          return (
            <button
              key={hex}
              type="button"
              disabled={styleControlsDisabled}
              aria-label={`Set ranking title color ${hex}`}
              aria-pressed={active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onColorChange(hex)}
              style={{ backgroundColor: hex }}
              className={[
                "h-3.5 w-3.5 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                active
                  ? "scale-110 border-white ring-1 ring-[var(--accent-primary-bright)]"
                  : "border-white/30",
              ].join(" ")}
            />
          );
        })}

        <label
          title="Custom text fill color"
          style={{ backgroundColor: safeColor }}
          className="relative inline-flex h-4 w-4 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/50"
        >
          <input
            type="color"
            disabled={styleControlsDisabled}
            aria-label="Ranking title text color"
            value={safeColor}
            onChange={(event) => onColorChange(event.target.value, "text-color")}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
        </label>

        <span className="h-3.5 w-px bg-[var(--border-strong)]" aria-hidden="true" />

        <button
          type="button"
          disabled={disabled}
          aria-label="Insert emoji into ranking title"
          aria-expanded={emojiOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onToggleEmojiPicker}
          className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] text-[var(--track-ranking)] transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Smile className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        {emojiOpen ? (
          <div
            role="dialog"
            aria-label="Ranking title emoji picker"
            className="absolute top-9 right-0 z-30 grid w-[196px] grid-cols-6 gap-1 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl"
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

      {/* Undo / Redo Group */}
      <div className="ml-auto inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5 text-[var(--text-secondary)]">
        <button
          type="button"
          disabled={disabled || !canUndo}
          aria-label="Undo ranking title edit"
          title="Undo ranking title edit (Cmd+Z)"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onUndo}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={disabled || !canRedo}
          aria-label="Redo ranking title edit"
          title="Redo ranking title edit (Cmd+Shift+Z)"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onRedo}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Redo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
});
