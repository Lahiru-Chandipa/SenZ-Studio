import { memo, useMemo, useRef, useState } from "react";
import { Redo2, Undo2 } from "lucide-react";
import { RichTextOverlayEditor } from "../../components/ui/RichTextOverlayEditor";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import {
  normalizeRankingHeaderStyle,
  sanitizePreviewHexColor,
} from "../../lib/composition/rankingComposition";
import {
  applyCaseToSelection,
  applyStyleToSelection,
  clampSelection,
  getLineTextLength,
  getSelectionStyleSummary,
  insertTextAtSelection,
  isSelectionCollapsed,
  resolveRichTextDocument,
  richTextToPlainText,
  type RichTextBaseStyle,
  type RichTextEditResult,
  type RichTextSelection,
  type TextCaseMode,
} from "../../lib/composition/richText";
import {
  applyTextPresetToHeaderStyle,
  type ClipTextStylePreset,
} from "../../lib/composition/textPresets";
import {
  DEFAULT_RANKING_HEADER_STYLE,
  type ClipTextBackground,
  type HeaderFontFamily,
  type RankingHeaderStyle,
  type RichTextDocument,
} from "../../lib/schemas/ranking";
import { MainTitleBasicTab } from "./main-settings/MainTitleBasicTab";
import { RankingTitleBackdropSettings } from "./main-settings/RankingTitleBackdropSettings";
import { RankingTitleStrokeSettings } from "./main-settings/RankingTitleStrokeSettings";
import { TextBubblePanel } from "./text-editor/TextBubblePanel";
import { TextEffectsPanel, type TextEffectsPatch } from "./text-editor/TextEffectsPanel";

type MainTitleSubTab = "basic" | "bubble" | "effects";

const MAIN_TITLE_SUB_TABS: readonly { id: MainTitleSubTab; label: string }[] = [
  { id: "basic", label: "Basic" },
  { id: "bubble", label: "Bubble" },
  { id: "effects", label: "Effects" },
];

export interface RankingTitleSectionProps {
  title: string;
  onTitleChange: (next: string) => void;
  headerStyle?: RankingHeaderStyle;
  onHeaderStyleChange?: (next: RankingHeaderStyle) => void;
  disabled?: boolean;
}

interface TitleHistoryEntry {
  title: string;
  style: RankingHeaderStyle;
  selection: RichTextSelection;
}

const MAX_HISTORY_ENTRIES = 50;

function makeEndSelection(doc: RichTextDocument): RichTextSelection {
  const lastLineIdx = Math.max(0, doc.lines.length - 1);
  const lastOffset = getLineTextLength(doc.lines[lastLineIdx]!);
  return {
    anchor: { line: lastLineIdx, offset: lastOffset },
    focus: { line: lastLineIdx, offset: lastOffset },
  };
}

/**
 * Global Section 1 — Video Ranking Title.
 * Preserves the canonical `Video Ranking Title` heading and `Header Bar` visibility toggle,
 * composing modular Typography Toolbar, Multi-Line Rich-Text Editor, Title Stroke, and
 * Backdrop & Geometry groups over a single `RankingHeaderStyle` + `title` source of truth.
 */
export const RankingTitleSection = memo(function RankingTitleSection({
  title,
  onTitleChange,
  headerStyle = DEFAULT_RANKING_HEADER_STYLE,
  onHeaderStyleChange,
  disabled = false,
}: RankingTitleSectionProps) {
  const style = useMemo(() => normalizeRankingHeaderStyle(headerStyle), [headerStyle]);
  const doc = useMemo(
    () => resolveRichTextDocument(style.rich_text, title),
    [style.rich_text, title],
  );

  const [selection, setSelection] = useState<RichTextSelection>(() => makeEndSelection(doc));
  const clampedSelection = useMemo(() => clampSelection(doc, selection), [doc, selection]);
  const hasWordSelection = !isSelectionCollapsed(clampedSelection);

  const [subTab, setSubTab] = useState<MainTitleSubTab>("basic");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<TitleHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<TitleHistoryEntry[]>([]);
  const lastHistoryPushMsRef = useRef<number>(0);
  const lastHistoryTagRef = useRef<string | null>(null);

  const baseStyle: RichTextBaseStyle = useMemo(
    () => ({
      color: style.text_color,
      bold: style.bold,
      italic: style.italic,
      underline: style.underline ?? false,
      fontSizePx: style.font_size,
      fontFamily: style.font_family,
    }),
    [
      style.bold,
      style.font_family,
      style.font_size,
      style.italic,
      style.text_color,
      style.underline,
    ],
  );

  const activeSelectionStyle = useMemo(
    () => getSelectionStyleSummary(doc, clampedSelection, baseStyle),
    [baseStyle, clampedSelection, doc],
  );

  const recordSnapshot = (coalesceTag?: string) => {
    const now = Date.now();
    if (
      coalesceTag &&
      lastHistoryTagRef.current === coalesceTag &&
      now - lastHistoryPushMsRef.current < 300
    ) {
      lastHistoryPushMsRef.current = now;
      return;
    }
    lastHistoryTagRef.current = coalesceTag ?? null;
    lastHistoryPushMsRef.current = now;
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_HISTORY_ENTRIES - 1)),
      { title, style, selection: clampedSelection },
    ]);
    setRedoStack([]);
  };

  const commitRichDocAndStyle = (
    nextDoc: RichTextDocument,
    nextStylePatch?: Partial<RankingHeaderStyle>,
    nextSel?: RichTextSelection,
    coalesceTag?: string,
  ) => {
    recordSnapshot(coalesceTag);
    const nextPlain = richTextToPlainText(nextDoc);
    const nextStyle = normalizeRankingHeaderStyle({
      ...style,
      ...nextStylePatch,
      rich_text: nextDoc,
    });
    if (nextPlain !== title) {
      onTitleChange(nextPlain);
    }
    onHeaderStyleChange?.(nextStyle);
    if (nextSel) {
      setSelection(nextSel);
    }
  };

  const patchHeaderOnly = (patch: Partial<RankingHeaderStyle>, coalesceTag?: string) => {
    if (!onHeaderStyleChange) {
      return;
    }
    const nextStyle = normalizeRankingHeaderStyle({ ...style, ...patch });
    recordSnapshot(coalesceTag);
    onHeaderStyleChange(nextStyle);
  };

  const handleRichEdit = (result: RichTextEditResult) => {
    commitRichDocAndStyle(result.doc, undefined, result.selection);
  };

  const handleFormatColor = (rawHex: string, coalesceTag?: string) => {
    const safeHex = sanitizePreviewHexColor(rawHex, "#FFFFFF");
    if (hasWordSelection) {
      const nextDoc = applyStyleToSelection(doc, clampedSelection, { color: safeHex });
      commitRichDocAndStyle(nextDoc, undefined, clampedSelection, coalesceTag);
      return;
    }
    patchHeaderOnly({ text_color: safeHex }, coalesceTag);
  };

  const handleToggleBold = () => {
    const nextBold = !activeSelectionStyle.bold;
    if (hasWordSelection) {
      const nextDoc = applyStyleToSelection(doc, clampedSelection, { bold: nextBold });
      commitRichDocAndStyle(nextDoc, undefined, clampedSelection);
      return;
    }
    patchHeaderOnly({ bold: nextBold });
  };

  const handleToggleItalic = () => {
    const nextItalic = !activeSelectionStyle.italic;
    if (hasWordSelection) {
      const nextDoc = applyStyleToSelection(doc, clampedSelection, { italic: nextItalic });
      commitRichDocAndStyle(nextDoc, undefined, clampedSelection);
      return;
    }
    patchHeaderOnly({ italic: nextItalic });
  };

  const handleToggleUnderline = () => {
    const nextUnderline = !activeSelectionStyle.underline;
    if (hasWordSelection) {
      const nextDoc = applyStyleToSelection(doc, clampedSelection, { underline: nextUnderline });
      commitRichDocAndStyle(nextDoc, undefined, clampedSelection);
      return;
    }
    patchHeaderOnly({ underline: nextUnderline });
  };

  const handleApplyCase = (mode: TextCaseMode) => {
    if (disabled) {
      return;
    }
    const nextDoc = applyCaseToSelection(doc, clampedSelection, mode);
    commitRichDocAndStyle(nextDoc, undefined, clampedSelection);
  };

  const handleSelectPreset = (preset: ClipTextStylePreset) => {
    if (disabled || !onHeaderStyleChange) {
      return;
    }
    recordSnapshot();
    const nextStyle = normalizeRankingHeaderStyle(applyTextPresetToHeaderStyle(style, preset));
    onHeaderStyleChange(nextStyle);
  };

  const handleBubbleBackgroundChange = (
    patch: Partial<ClipTextBackground>,
    coalesceTag?: string,
    optionalTextColor?: string,
  ) => {
    const mergedBg: ClipTextBackground = {
      enabled: style.background?.enabled ?? false,
      style: style.background?.style ?? "pill",
      color: style.background?.color ?? "#000000",
      opacity: style.background?.opacity ?? 85,
      corner_radius_px: style.background?.corner_radius_px ?? 12,
      padding_x_px: style.background?.padding_x_px ?? 14,
      padding_y_px: style.background?.padding_y_px ?? 6,
      offset_x_px: style.background?.offset_x_px ?? 0,
      offset_y_px: style.background?.offset_y_px ?? 0,
      ...patch,
    };
    patchHeaderOnly(
      {
        ...(optionalTextColor ? { text_color: optionalTextColor } : {}),
        background: mergedBg,
      },
      coalesceTag,
    );
  };

  const handleEffectsPatch = (patch: TextEffectsPatch, coalesceTag?: string) => {
    patchHeaderOnly(patch, coalesceTag);
  };

  const handleFontFamilyChange = (fontFamily: HeaderFontFamily) => {
    if (hasWordSelection) {
      const nextDoc = applyStyleToSelection(doc, clampedSelection, { font_family: fontFamily });
      commitRichDocAndStyle(nextDoc, undefined, clampedSelection);
      return;
    }
    patchHeaderOnly({ font_family: fontFamily });
  };

  const handleFontSizeChange = (fontSize: number) => {
    if (hasWordSelection) {
      const nextDoc = applyStyleToSelection(doc, clampedSelection, { font_size: fontSize });
      commitRichDocAndStyle(nextDoc, undefined, clampedSelection, "font-size");
      return;
    }
    patchHeaderOnly({ font_size: fontSize }, "font-size");
  };

  const handleInsertEmoji = (emoji: string) => {
    if (disabled) {
      return;
    }
    const result = insertTextAtSelection(doc, clampedSelection, emoji);
    commitRichDocAndStyle(result.doc, undefined, result.selection);
    setEmojiOpen(false);
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || disabled) {
      return;
    }
    const previous = undoStack[undoStack.length - 1]!;
    lastHistoryTagRef.current = null;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [
      ...prev.slice(-(MAX_HISTORY_ENTRIES - 1)),
      { title, style, selection: clampedSelection },
    ]);
    onTitleChange(previous.title);
    onHeaderStyleChange?.(previous.style);
    setSelection(previous.selection);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || disabled) {
      return;
    }
    const next = redoStack[redoStack.length - 1]!;
    lastHistoryTagRef.current = null;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_HISTORY_ENTRIES - 1)),
      { title, style, selection: clampedSelection },
    ]);
    onTitleChange(next.title);
    onHeaderStyleChange?.(next.style);
    setSelection(next.selection);
  };

  const handleResetStroke = () => {
    patchHeaderOnly({
      stroke_enabled: true,
      stroke_color: DEFAULT_RANKING_HEADER_STYLE.stroke_color,
      stroke_width: DEFAULT_RANKING_HEADER_STYLE.stroke_width,
    });
  };

  const handleResetBackdrop = () => {
    patchHeaderOnly({
      x_percent: DEFAULT_RANKING_HEADER_STYLE.x_percent,
      y_percent: DEFAULT_RANKING_HEADER_STYLE.y_percent,
      width_percent: DEFAULT_RANKING_HEADER_STYLE.width_percent,
      height_percent: DEFAULT_RANKING_HEADER_STYLE.height_percent,
      background_color: DEFAULT_RANKING_HEADER_STYLE.background_color,
      background_opacity: DEFAULT_RANKING_HEADER_STYLE.background_opacity,
      blur_px: DEFAULT_RANKING_HEADER_STYLE.blur_px,
      corner_radius_px: DEFAULT_RANKING_HEADER_STYLE.corner_radius_px,
    });
  };

  const styleControlsDisabled = disabled || !onHeaderStyleChange;

  return (
    <section
      aria-labelledby="ranking-title-heading"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      {/* 3.1 Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2
            id="ranking-title-heading"
            className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]"
          >
            Video Ranking Title
          </h2>
          {hasWordSelection ? (
            <span className="rounded-full border border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-primary-bright)]">
              Word Selection Active
            </span>
          ) : null}
          {!style.enabled ? (
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
              Hidden in preview · text preserved
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {/* Independent Main Ranking Title Undo / Redo alongside Header Bar toggle */}
          <div className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5">
            <button
              type="button"
              disabled={disabled || undoStack.length === 0}
              aria-label="Undo ranking title edit"
              title="Undo title edit (Cmd+Z)"
              onMouseDown={(event) => event.preventDefault()}
              onClick={handleUndo}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={disabled || redoStack.length === 0}
              aria-label="Redo ranking title edit"
              title="Redo title edit (Cmd+Shift+Z)"
              onMouseDown={(event) => event.preventDefault()}
              onClick={handleRedo}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
          <span className="h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Header Bar</span>
          <ToggleSwitch
            checked={style.enabled}
            disabled={styleControlsDisabled}
            onChange={(enabled) => patchHeaderOnly({ enabled })}
            ariaLabel="Toggle Ranking Header Bar"
          />
        </div>
      </div>

      {/* 3.2 Editable Multi-Line Rich-Text Title Editor */}
      <div className="mt-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5 focus-within:border-[var(--border-focus)]">
        <RichTextOverlayEditor
          ariaLabel="Video Ranking Title"
          testId="ranking-title-rich-editor"
          mode="editable"
          doc={doc}
          selection={clampedSelection}
          baseStyle={baseStyle}
          alignment={style.alignment}
          placeholder="Enter ranking title... (Press Enter for new line)"
          disabled={disabled}
          onSelectionChange={setSelection}
          onEdit={handleRichEdit}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      </div>

      {/* 3.35 Advanced Main Ranking Title Tabs: Basic | Bubble | Effects */}
      <div className="mt-3 space-y-2.5">
        <div
          role="tablist"
          aria-label="Main ranking title advanced tabs"
          className="grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5"
        >
          {MAIN_TITLE_SUB_TABS.map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(tab.id)}
                className={[
                  "h-7 cursor-pointer rounded-[6px] text-[11.5px] font-medium transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]",
                  active
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div role="tabpanel">
          {subTab === "basic" ? (
            <MainTitleBasicTab
              style={style}
              activeSelectionStyle={activeSelectionStyle}
              disabled={styleControlsDisabled}
              emojiDisabled={disabled}
              emojiOpen={emojiOpen}
              onToggleEmojiPicker={() => setEmojiOpen((prev) => !prev)}
              onInsertEmoji={handleInsertEmoji}
              onFontFamilyChange={handleFontFamilyChange}
              onFontSizeChange={handleFontSizeChange}
              onToggleBold={handleToggleBold}
              onToggleUnderline={handleToggleUnderline}
              onToggleItalic={handleToggleItalic}
              onApplyCase={handleApplyCase}
              onColorChange={handleFormatColor}
              onLetterSpacingChange={(letter_spacing_px) =>
                patchHeaderOnly({ letter_spacing_px }, "letter-spacing")
              }
              onLineHeightChange={(line_height_percent) =>
                patchHeaderOnly({ line_height_percent }, "line-height")
              }
              onAlignmentChange={(alignment) => patchHeaderOnly({ alignment })}
              onPositionChange={(patch, tag) => patchHeaderOnly(patch, tag)}
              onStrokeChange={(patch, tag) => patchHeaderOnly(patch, tag)}
              onSelectPreset={handleSelectPreset}
            />
          ) : null}

          {subTab === "bubble" ? (
            <TextBubblePanel
              ariaScope="Main ranking title"
              disabled={styleControlsDisabled}
              background={style.background}
              alignment={style.alignment}
              onBackgroundChange={handleBubbleBackgroundChange}
              onAlignmentChange={(alignment) => patchHeaderOnly({ alignment })}
              onResetBubble={() =>
                handleBubbleBackgroundChange({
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
            />
          ) : null}

          {subTab === "effects" ? (
            <TextEffectsPanel
              ariaScope="Main ranking title"
              disabled={styleControlsDisabled}
              xPercent={style.x_percent}
              yPercent={style.y_percent}
              defaultResetX={DEFAULT_RANKING_HEADER_STYLE.x_percent}
              defaultResetY={DEFAULT_RANKING_HEADER_STYLE.y_percent}
              strokeEnabled={style.stroke_enabled}
              strokeColor={style.stroke_color}
              strokeWidth={style.stroke_width}
              transform={style.transform}
              blend={style.blend}
              background={style.background}
              glow={style.glow}
              shadow={style.shadow}
              curve={style.curve}
              onPatch={handleEffectsPatch}
            />
          ) : null}
        </div>
      </div>

      {/* 3.4 Organized Title Stroke Control Group (Synced with Basic & Effects Stroke) */}
      <RankingTitleStrokeSettings
        strokeColor={style.stroke_color}
        strokeWidth={style.stroke_width}
        disabled={styleControlsDisabled}
        onStrokeColorChange={(stroke_color, tag) =>
          patchHeaderOnly({ stroke_color, stroke_enabled: true }, tag)
        }
        onStrokeWidthChange={(stroke_width, tag) =>
          patchHeaderOnly({ stroke_width, stroke_enabled: stroke_width > 0 }, tag)
        }
        onResetStroke={handleResetStroke}
      />

      {/* 3.5 Separate Organized Backdrop & Geometry Group */}
      <RankingTitleBackdropSettings
        xPercent={style.x_percent}
        yPercent={style.y_percent}
        widthPercent={style.width_percent}
        heightPercent={style.height_percent}
        backgroundColor={style.background_color}
        backgroundOpacity={style.background_opacity}
        blurPx={style.blur_px}
        cornerRadiusPx={style.corner_radius_px}
        headerEnabled={style.enabled}
        disabled={styleControlsDisabled}
        onPatchBackdrop={patchHeaderOnly}
        onResetBackdrop={handleResetBackdrop}
      />
    </section>
  );
});
