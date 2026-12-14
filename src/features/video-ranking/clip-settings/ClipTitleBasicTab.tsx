import { useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Redo2,
  Smile,
  Undo2,
} from "lucide-react";
import { NumericStepper } from "../../../components/ui/NumericStepper";
import { RichTextOverlayEditor } from "../../../components/ui/RichTextOverlayEditor";
import { SliderBar } from "../../../components/ui/SliderBar";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import {
  HEADER_FONT_STACKS,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import type {
  RichTextBaseStyle,
  RichTextEditResult,
  RichTextSelection,
  TextCaseMode,
} from "../../../lib/composition/richText";
import type { ClipTextStylePreset } from "../../../lib/composition/textPresets";
import {
  HEADER_FONT_FAMILY_OPTIONS,
  type ClipTitleStyle,
  type HeaderAlignment,
  type HeaderFontFamily,
  type RichTextDocument,
} from "../../../lib/schemas/ranking";
import { ClipTitlePresetGrid } from "./ClipTitlePresetGrid";

const TITLE_COLOR_SWATCHES = ["#FFFFFF", "#EF4444", "#FACC15", "#60A5FA", "#34D399"] as const;
const STROKE_COLOR_SWATCHES = ["#000000", "#FFFFFF", "#EF4444", "#F59E0B", "#1E3A8A"] as const;

const LABEL_ALIGNMENTS: readonly {
  value: HeaderAlignment;
  label: string;
  Icon: typeof AlignLeft;
}[] = [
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

const CLIP_LABEL_EMOJI_PRESETS = [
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

interface ClipTitleBasicTabProps {
  rankNumber: number;
  defaultClipLabel: string;
  isPersisted: boolean;
  hasDebouncedEditHandler: boolean;
  titleStyle: ClipTitleStyle;
  clipLabelDoc: RichTextDocument;
  clampedSelection: RichTextSelection;
  baseStyle: RichTextBaseStyle;
  activeStyle: RichTextBaseStyle;
  canUndo: boolean;
  canRedo: boolean;
  onSelectionChange: (selection: RichTextSelection) => void;
  onRichEdit: (result: RichTextEditResult) => void;
  onFlushEdit: () => void;
  onFontFamilyChange: (font: HeaderFontFamily) => void;
  onFontSizeChange: (size: number, commit: boolean) => void;
  onToggleBold: () => void;
  onToggleUnderline: () => void;
  onToggleItalic: () => void;
  onApplyCase: (mode: TextCaseMode) => void;
  onColorChange: (hex: string, commitMode: "debounced" | "immediate") => void;
  onLetterSpacingChange: (letterSpacingPx: number, commit: boolean) => void;
  onLineHeightChange: (lineHeightPercent: number, commit: boolean) => void;
  onAlignmentChange: (alignment: HeaderAlignment) => void;
  onInsertEmoji: (emoji: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onPositionChange: (patch: { x_percent?: number; y_percent?: number }, commit: boolean) => void;
  onStrokeChange: (
    patch: { stroke_width?: number; stroke_color?: string; stroke_enabled?: boolean },
    commit: boolean,
  ) => void;
  onSelectPreset: (preset: ClipTextStylePreset) => void;
}

export function ClipTitleBasicTab({
  rankNumber,
  defaultClipLabel,
  isPersisted,
  hasDebouncedEditHandler,
  titleStyle,
  clipLabelDoc,
  clampedSelection,
  baseStyle,
  activeStyle,
  canUndo,
  canRedo,
  onSelectionChange,
  onRichEdit,
  onFlushEdit,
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
  onInsertEmoji,
  onUndo,
  onRedo,
  onPositionChange,
  onStrokeChange,
  onSelectPreset,
}: ClipTitleBasicTabProps) {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState<string | null>(null);

  const resolvedColor = sanitizePreviewHexColor(activeStyle.color, "#FFFFFF");
  const displayedHex = hexDraft ?? resolvedColor;
  const letterSpacingPx = titleStyle.letter_spacing_px ?? 0;
  const lineHeightPercent = titleStyle.line_height_percent ?? 120;

  const commitHexDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
      const normalized = trimmed.startsWith("#") ? trimmed.toUpperCase() : `#${trimmed.toUpperCase()}`;
      onColorChange(normalized, "immediate");
    }
    setHexDraft(null);
  };

  return (
    <div className="space-y-2.5">
      {/* Editable Multi-Line Rich-Text Editor Card */}
      <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-[var(--text-muted)]">
            Enter for new lines · highlight words to style individually
          </span>

          <div className="relative flex items-center gap-1">
            <button
              type="button"
              disabled={!isPersisted}
              aria-label={`Insert emoji into Video Rank ${rankNumber} clip label`}
              aria-expanded={emojiOpen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setEmojiOpen((prev) => !prev)}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--track-ranking)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Smile className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {emojiOpen ? (
              <div
                role="dialog"
                aria-label={`Video Rank ${rankNumber} clip label emoji picker`}
                className="absolute top-8 right-0 z-30 grid w-[196px] grid-cols-6 gap-1 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl"
              >
                {CLIP_LABEL_EMOJI_PRESETS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`Insert ${emoji} emoji into Video Rank ${rankNumber} clip label`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onInsertEmoji(emoji);
                      setEmojiOpen(false);
                    }}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[14px] transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="inline-flex h-6 items-center gap-0.5 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
              <button
                type="button"
                disabled={!isPersisted || !canUndo}
                aria-label={`Undo Video Rank ${rankNumber} clip label edit`}
                title="Undo clip label edit (Cmd+Z)"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onUndo}
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!isPersisted || !canRedo}
                aria-label={`Redo Video Rank ${rankNumber} clip label edit`}
                title="Redo clip label edit (Cmd+Shift+Z)"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onRedo}
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Redo2 className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <div
          onBlur={onFlushEdit}
          className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 focus-within:border-[var(--border-focus)]"
        >
          <RichTextOverlayEditor
            ariaLabel={`Video Rank ${rankNumber} clip label`}
            testId={`rank-${rankNumber}-clip-label-editor`}
            mode="editable"
            doc={clipLabelDoc}
            selection={clampedSelection}
            baseStyle={baseStyle}
            alignment={titleStyle.alignment}
            placeholder={`Enter clip label (e.g. ${defaultClipLabel})...`}
            disabled={!isPersisted}
            onSelectionChange={onSelectionChange}
            onEdit={onRichEdit}
            onUndo={onUndo}
            onRedo={onRedo}
          />
        </div>
      </div>

      {/* CapCut-Style Core Typography Controls */}
      <div className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
        {/* Font */}
        <div className="grid grid-cols-[78px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Font</span>
          <select
            aria-label={`Video Rank ${rankNumber} title font family`}
            disabled={!isPersisted}
            value={activeStyle.fontFamily}
            onChange={(event) => onFontFamilyChange(event.target.value as HeaderFontFamily)}
            style={{ fontFamily: HEADER_FONT_STACKS[activeStyle.fontFamily] }}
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

        {/* Font size */}
        <div className="grid grid-cols-[78px_1fr_auto] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Font size</span>
          <SliderBar
            ariaLabel={`Video Rank ${rankNumber} title font size slider`}
            min={12}
            max={120}
            step={1}
            value={activeStyle.fontSizePx}
            disabled={!isPersisted}
            onChange={(val) => onFontSizeChange(Math.round(val), false)}
            onCommit={(val) => onFontSizeChange(Math.round(val), true)}
          />
          <NumericStepper
            compact
            id={`rank-${rankNumber}-title-size`}
            ariaLabel={`Video Rank ${rankNumber} title font size`}
            value={activeStyle.fontSizePx}
            min={12}
            max={120}
            step={2}
            unit="px"
            disabled={!isPersisted}
            onChange={(val) => onFontSizeChange(val, false)}
            onCommit={(val) => onFontSizeChange(val, true)}
          />
        </div>

        {/* Style (B / U / I) & Case (TT / tt / Tt) */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="grid grid-cols-[78px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Style</span>
            <div className="inline-flex h-7 w-fit items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
              <button
                type="button"
                disabled={!isPersisted}
                aria-label={`Toggle Video Rank ${rankNumber} title bold`}
                aria-pressed={activeStyle.bold}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onToggleBold}
                className={[
                  "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[4px] text-[11.5px] font-bold transition-colors disabled:opacity-50",
                  activeStyle.bold
                    ? "bg-[var(--accent-primary)] text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                B
              </button>
              <button
                type="button"
                disabled={!isPersisted}
                aria-label={`Toggle Video Rank ${rankNumber} title underline`}
                aria-pressed={Boolean(activeStyle.underline)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onToggleUnderline}
                className={[
                  "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[4px] text-[11.5px] font-semibold underline transition-colors disabled:opacity-50",
                  activeStyle.underline
                    ? "bg-[var(--accent-primary)] text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                U
              </button>
              <button
                type="button"
                disabled={!isPersisted}
                aria-label={`Toggle Video Rank ${rankNumber} title italic`}
                aria-pressed={activeStyle.italic}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onToggleItalic}
                className={[
                  "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-[4px] font-serif text-[12px] italic transition-colors disabled:opacity-50",
                  activeStyle.italic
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
                  disabled={!isPersisted}
                  aria-label={`Convert Video Rank ${rankNumber} clip label to ${ariaLabelSuffix}`}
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

        {/* Color */}
        <div className="grid grid-cols-[78px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Color</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <label
              title="Custom clip label color"
              style={{ backgroundColor: resolvedColor }}
              className="relative inline-flex h-6 w-8 shrink-0 cursor-pointer overflow-hidden rounded-[5px] border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} title text color`}
                value={resolvedColor}
                onChange={(event) =>
                  onColorChange(
                    event.target.value,
                    hasDebouncedEditHandler ? "debounced" : "immediate",
                  )
                }
                onBlur={onFlushEdit}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
            <input
              type="text"
              disabled={!isPersisted}
              aria-label={`Video Rank ${rankNumber} title hex color`}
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
                    disabled={!isPersisted}
                    aria-label={`Set Video Rank ${rankNumber} title color ${hex}`}
                    aria-pressed={active}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onColorChange(hex, "immediate")}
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
          </div>
        </div>

        {/* Character & Line spacing */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="grid grid-cols-[78px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Character</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} title character spacing`}
              value={letterSpacingPx}
              min={-4}
              max={24}
              step={1}
              unit="px"
              disabled={!isPersisted}
              onChange={(val) => onLetterSpacingChange(val, false)}
              onCommit={(val) => onLetterSpacingChange(val, true)}
            />
          </div>
          <div className="grid grid-cols-[54px_1fr] items-center gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">Line</span>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} title line spacing`}
              value={lineHeightPercent}
              min={80}
              max={220}
              step={5}
              unit="%"
              disabled={!isPersisted}
              onChange={(val) => onLineHeightChange(val, false)}
              onCommit={(val) => onLineHeightChange(val, true)}
            />
          </div>
        </div>

        {/* Alignment */}
        <div className="grid grid-cols-[78px_1fr] items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Alignment</span>
          <div className="inline-flex h-7 w-fit items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
            {LABEL_ALIGNMENTS.map(({ value, label, Icon }) => {
              const active = titleStyle.alignment === value;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={!isPersisted}
                  aria-label={`Align Video Rank ${rankNumber} clip label ${label}`}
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

      {/* Quick Label Position & Stroke Summary (Synced with Effects tab) */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              Label Position
            </span>
            <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
              {titleStyle.x_percent}% · {titleStyle.y_percent}%
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">X</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} title X position`}
                value={titleStyle.x_percent}
                min={0}
                max={100}
                step={2}
                unit="%"
                disabled={!isPersisted}
                onChange={(x_percent) => onPositionChange({ x_percent }, false)}
                onCommit={(x_percent) => onPositionChange({ x_percent }, true)}
              />
            </div>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Y</span>
              <NumericStepper
                compact
                ariaLabel={`Video Rank ${rankNumber} title Y position`}
                value={titleStyle.y_percent}
                min={0}
                max={100}
                step={2}
                unit="%"
                disabled={!isPersisted}
                onChange={(y_percent) => onPositionChange({ y_percent }, false)}
                onCommit={(y_percent) => onPositionChange({ y_percent }, true)}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <ToggleSwitch
                checked={
                  (titleStyle.stroke_enabled ?? titleStyle.stroke_width > 0) &&
                  titleStyle.stroke_width > 0
                }
                disabled={!isPersisted}
                ariaLabel={`Enable Video Rank ${rankNumber} title stroke`}
                onChange={(enabled) =>
                  onStrokeChange(
                    {
                      stroke_enabled: enabled,
                      stroke_width: enabled ? Math.max(2, titleStyle.stroke_width) : 0,
                    },
                    true,
                  )
                }
              />
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                Stroke Outline
              </span>
            </div>
            <NumericStepper
              compact
              ariaLabel={`Video Rank ${rankNumber} title stroke thickness`}
              value={titleStyle.stroke_width}
              min={0}
              max={12}
              step={1}
              unit="px"
              disabled={!isPersisted}
              onChange={(stroke_width) =>
                onStrokeChange({ stroke_width, stroke_enabled: stroke_width > 0 }, false)
              }
              onCommit={(stroke_width) =>
                onStrokeChange({ stroke_width, stroke_enabled: stroke_width > 0 }, true)
              }
            />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            {STROKE_COLOR_SWATCHES.map((hex) => {
              const active = titleStyle.stroke_color.toUpperCase() === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  disabled={!isPersisted}
                  aria-label={`Set Video Rank ${rankNumber} title stroke color ${hex}`}
                  aria-pressed={active}
                  onClick={() => onStrokeChange({ stroke_color: hex }, true)}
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
              title="Custom stroke color"
              style={{
                backgroundColor: sanitizePreviewHexColor(titleStyle.stroke_color, "#000000"),
              }}
              className="relative ml-auto inline-flex h-4 w-7 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
            >
              <input
                type="color"
                disabled={!isPersisted}
                aria-label={`Video Rank ${rankNumber} title stroke color`}
                value={sanitizePreviewHexColor(titleStyle.stroke_color, "#000000")}
                onChange={(event) => {
                  const nextHex = sanitizePreviewHexColor(event.target.value, "#000000");
                  onStrokeChange({ stroke_color: nextHex }, true);
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Scrollable Preset Style Grid */}
      <ClipTitlePresetGrid
        rankNumber={rankNumber}
        activePresetId={titleStyle.preset_id}
        disabled={!isPersisted}
        onSelectPreset={onSelectPreset}
      />
    </div>
  );
}
