import { memo, useMemo, useRef, useState } from "react";
import { RichTextOverlayEditor } from "../../components/ui/RichTextOverlayEditor";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import {
  normalizeRankingHeaderStyle,
  sanitizePreviewHexColor,
} from "../../lib/composition/rankingComposition";
import {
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
} from "../../lib/composition/richText";
import {
  DEFAULT_RANKING_HEADER_STYLE,
  type HeaderFontFamily,
  type RankingHeaderStyle,
  type RichTextDocument,
} from "../../lib/schemas/ranking";
import { RankingTitleBackdropSettings } from "./main-settings/RankingTitleBackdropSettings";
import { RankingTitleStrokeSettings } from "./main-settings/RankingTitleStrokeSettings";
import { RankingTitleTypographyToolbar } from "./main-settings/RankingTitleTypographyToolbar";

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
      fontSizePx: style.font_size,
      fontFamily: style.font_family,
    }),
    [style.bold, style.font_family, style.font_size, style.italic, style.text_color],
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
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Header Bar</span>
          <ToggleSwitch
            checked={style.enabled}
            disabled={styleControlsDisabled}
            onChange={(enabled) => patchHeaderOnly({ enabled })}
            ariaLabel="Toggle Ranking Header Bar"
          />
        </div>
      </div>

      {/* 3.2 Typography Toolbar */}
      <RankingTitleTypographyToolbar
        fontFamily={activeSelectionStyle.fontFamily}
        fontSizePx={activeSelectionStyle.fontSizePx}
        bold={activeSelectionStyle.bold}
        italic={activeSelectionStyle.italic}
        alignment={style.alignment}
        color={activeSelectionStyle.color}
        emojiOpen={emojiOpen}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        disabled={disabled}
        styleControlsDisabled={styleControlsDisabled}
        onFontFamilyChange={handleFontFamilyChange}
        onFontSizeChange={handleFontSizeChange}
        onToggleBold={handleToggleBold}
        onToggleItalic={handleToggleItalic}
        onAlignmentChange={(alignment) => patchHeaderOnly({ alignment })}
        onColorChange={handleFormatColor}
        onToggleEmojiPicker={() => setEmojiOpen((prev) => !prev)}
        onInsertEmoji={handleInsertEmoji}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* 3.3 Editable Multi-Line Rich-Text Title Editor */}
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

      {/* 3.4 Organized Title Stroke Control Group */}
      <RankingTitleStrokeSettings
        strokeColor={style.stroke_color}
        strokeWidth={style.stroke_width}
        disabled={styleControlsDisabled}
        onStrokeColorChange={(stroke_color, tag) => patchHeaderOnly({ stroke_color }, tag)}
        onStrokeWidthChange={(stroke_width, tag) => patchHeaderOnly({ stroke_width }, tag)}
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
