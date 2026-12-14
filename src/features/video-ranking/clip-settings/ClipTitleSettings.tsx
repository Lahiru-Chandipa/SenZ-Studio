import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { RotateCcw } from "lucide-react";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";
import {
  formatDefaultClipLabel,
  sanitizePreviewHexColor,
} from "../../../lib/composition/rankingComposition";
import {
  applyCaseToSelection,
  applyStyleToSelection,
  clampSelection,
  getLineTextLength,
  getSelectionStyleSummary,
  insertTextAtSelection,
  isSelectionCollapsed,
  normalizeRichTextDocument,
  resetRichTextFormatting,
  richTextFromPlainText,
  richTextToPlainText,
  type RichTextBaseStyle,
  type RichTextEditResult,
  type RichTextSelection,
  type TextCaseMode,
} from "../../../lib/composition/richText";
import {
  applyTextPresetToTitleStyle,
  type ClipTextStylePreset,
} from "../../../lib/composition/textPresets";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type ClipTextBackground,
  type ClipTitleStyle,
  type HeaderAlignment,
  type HeaderFontFamily,
  type RankingClipProperties,
  type RichTextDocument,
} from "../../../lib/schemas/ranking";
import { ClipTitleBasicTab } from "./ClipTitleBasicTab";
import { ClipTitleBubbleTab } from "./ClipTitleBubbleTab";
import { ClipTitleEffectsTab } from "./ClipTitleEffectsTab";

export type ClipTitleSubTab = "basic" | "bubble" | "effects";

const TITLE_SUB_TABS: readonly { id: ClipTitleSubTab; label: string }[] = [
  { id: "basic", label: "Basic" },
  { id: "bubble", label: "Bubble" },
  { id: "effects", label: "Effects" },
];

const MAX_LABEL_HISTORY_ENTRIES = 50;

export interface ClipLabelHistoryEntry {
  titleText: string;
  titleStyle: ClipTitleStyle;
  selection: RichTextSelection;
}

function makeEndSelection(doc: RichTextDocument): RichTextSelection {
  const lastLineIdx = Math.max(0, doc.lines.length - 1);
  const lastOffset = getLineTextLength(doc.lines[lastLineIdx]!);
  return {
    anchor: { line: lastLineIdx, offset: lastOffset },
    focus: { line: lastLineIdx, offset: lastOffset },
  };
}

function resolveEditableClipLabelDoc(
  richText: RichTextDocument | null | undefined,
  titleText: string,
  rankNumber: number,
): RichTextDocument {
  if (richText !== undefined && richText !== null) {
    return normalizeRichTextDocument(richText);
  }
  if (titleText.trim().length > 0) {
    return richTextFromPlainText(titleText);
  }
  return richTextFromPlainText(formatDefaultClipLabel(rankNumber));
}

interface ClipTitleSettingsProps {
  rankNumber: number;
  isPersisted: boolean;
  titleText: string;
  properties: RankingClipProperties;
  hasDebouncedEditHandler: boolean;
  subTab: ClipTitleSubTab;
  onSubTabChange: (nextTab: ClipTitleSubTab) => void;
  undoStack: ClipLabelHistoryEntry[];
  redoStack: ClipLabelHistoryEntry[];
  onUndoStackChange: Dispatch<SetStateAction<ClipLabelHistoryEntry[]>>;
  onRedoStackChange: Dispatch<SetStateAction<ClipLabelHistoryEntry[]>>;
  onApplyClipLabelUpdate: (
    nextTitleText: string,
    nextProps: RankingClipProperties,
    commitMode: "debounced" | "immediate",
  ) => void;
  onFlushLabelEdit?: (() => void) | undefined;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onUpdateAndCommitProps: (nextProps: RankingClipProperties) => void;
}

export function ClipTitleSettings({
  rankNumber,
  isPersisted,
  titleText,
  properties,
  hasDebouncedEditHandler,
  subTab,
  onSubTabChange,
  undoStack,
  redoStack,
  onUndoStackChange,
  onRedoStackChange,
  onApplyClipLabelUpdate,
  onFlushLabelEdit,
  onPropertiesChange,
  onUpdateAndCommitProps,
}: ClipTitleSettingsProps) {
  const lastHistoryPushMsRef = useRef<number>(0);
  const lastHistoryTagRef = useRef<string | null>(null);

  const defaultClipLabel = formatDefaultClipLabel(rankNumber);
  const titleStyle = properties.title_style;

  const clipLabelDoc = useMemo(
    () => resolveEditableClipLabelDoc(titleStyle.rich_text, titleText, rankNumber),
    [rankNumber, titleStyle.rich_text, titleText],
  );

  const [labelSelection, setLabelSelection] = useState<RichTextSelection>(() =>
    makeEndSelection(clipLabelDoc),
  );
  const clampedLabelSelection = useMemo(
    () => clampSelection(clipLabelDoc, labelSelection),
    [clipLabelDoc, labelSelection],
  );
  const hasLabelWordSelection = !isSelectionCollapsed(clampedLabelSelection);

  const labelBaseStyle: RichTextBaseStyle = useMemo(
    () => ({
      color: titleStyle.color,
      bold: titleStyle.bold,
      italic: titleStyle.italic,
      underline: titleStyle.underline ?? false,
      fontSizePx: titleStyle.font_size,
      fontFamily: titleStyle.font_family,
    }),
    [
      titleStyle.bold,
      titleStyle.color,
      titleStyle.font_family,
      titleStyle.font_size,
      titleStyle.italic,
      titleStyle.underline,
    ],
  );

  const activeLabelStyle = useMemo(
    () => getSelectionStyleSummary(clipLabelDoc, clampedLabelSelection, labelBaseStyle),
    [clampedLabelSelection, clipLabelDoc, labelBaseStyle],
  );

  const recordLabelSnapshot = (coalesceTag?: string) => {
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
    onUndoStackChange((prev) => [
      ...prev.slice(-(MAX_LABEL_HISTORY_ENTRIES - 1)),
      { titleText, titleStyle, selection: clampedLabelSelection },
    ]);
    onRedoStackChange([]);
  };

  const commitRichDocEdit = (
    nextDoc: RichTextDocument,
    nextStylePatch: Partial<ClipTitleStyle> | undefined,
    nextSel: RichTextSelection | undefined,
    commitMode: "debounced" | "immediate",
    coalesceTag?: string,
  ) => {
    recordLabelSnapshot(coalesceTag);
    const nextPlain = richTextToPlainText(nextDoc);
    const nextProps: RankingClipProperties = {
      ...properties,
      title_style: {
        ...titleStyle,
        ...nextStylePatch,
        rich_text: nextDoc,
      },
    };
    onApplyClipLabelUpdate(nextPlain, nextProps, commitMode);
    if (nextSel) {
      setLabelSelection(nextSel);
    }
  };

  const handlePatchTitleStyle = (patch: Partial<ClipTitleStyle>, commit: boolean) => {
    const nextProps: RankingClipProperties = {
      ...properties,
      title_style: {
        ...titleStyle,
        ...patch,
      },
    };
    if (commit) {
      onUpdateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  const handleLabelRichEdit = (result: RichTextEditResult) => {
    commitRichDocEdit(result.doc, undefined, result.selection, "debounced", "typing");
  };

  const handleLabelColorChange = (
    rawHex: string,
    commitMode: "debounced" | "immediate" = "immediate",
  ) => {
    const safeHex = sanitizePreviewHexColor(rawHex, "#FFFFFF");
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        color: safeHex,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, commitMode, "label-color");
      return;
    }
    recordLabelSnapshot("label-color");
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, color: safeHex },
      },
      commitMode,
    );
  };

  const handleLabelFontSize = (fontSize: number, commit: boolean) => {
    const mode = commit ? "immediate" : "debounced";
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        font_size: fontSize,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, mode, "label-size");
      return;
    }
    recordLabelSnapshot("label-size");
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, font_size: fontSize },
      },
      mode,
    );
  };

  const handleLabelFontFamily = (fontFamily: HeaderFontFamily) => {
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        font_family: fontFamily,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, "immediate");
      return;
    }
    recordLabelSnapshot();
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, font_family: fontFamily },
      },
      "immediate",
    );
  };

  const handleLabelToggleBold = () => {
    const nextBold = !activeLabelStyle.bold;
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        bold: nextBold,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, "immediate");
      return;
    }
    recordLabelSnapshot();
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, bold: nextBold },
      },
      "immediate",
    );
  };

  const handleLabelToggleUnderline = () => {
    const nextUnderline = !activeLabelStyle.underline;
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        underline: nextUnderline,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, "immediate");
      return;
    }
    recordLabelSnapshot();
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, underline: nextUnderline },
      },
      "immediate",
    );
  };

  const handleLabelToggleItalic = () => {
    const nextItalic = !activeLabelStyle.italic;
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        italic: nextItalic,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, "immediate");
      return;
    }
    recordLabelSnapshot();
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, italic: nextItalic },
      },
      "immediate",
    );
  };

  const handleApplyCase = (mode: TextCaseMode) => {
    if (!isPersisted) {
      return;
    }
    const nextDoc = applyCaseToSelection(clipLabelDoc, clampedLabelSelection, mode);
    commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, "immediate");
  };

  const handleLabelAlignmentChange = (alignment: HeaderAlignment) => {
    recordLabelSnapshot();
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, alignment },
      },
      "immediate",
    );
  };

  const handleInsertEmoji = (emoji: string) => {
    if (!isPersisted) {
      return;
    }
    const result = insertTextAtSelection(clipLabelDoc, clampedLabelSelection, emoji);
    commitRichDocEdit(result.doc, undefined, result.selection, "immediate");
  };

  const handleSelectPreset = (preset: ClipTextStylePreset) => {
    if (!isPersisted) {
      return;
    }
    recordLabelSnapshot();
    const nextStyle = applyTextPresetToTitleStyle(titleStyle, preset);
    onApplyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: nextStyle,
      },
      "immediate",
    );
  };

  const handleBackgroundChange = (
    patch: Partial<ClipTextBackground>,
    commit: boolean,
    extraStylePatch?: Partial<ClipTitleStyle>,
  ) => {
    const mergedBg: ClipTextBackground = {
      enabled: titleStyle.background?.enabled ?? false,
      style: titleStyle.background?.style ?? "pill",
      color: titleStyle.background?.color ?? "#000000",
      opacity: titleStyle.background?.opacity ?? 85,
      corner_radius_px: titleStyle.background?.corner_radius_px ?? 12,
      padding_x_px: titleStyle.background?.padding_x_px ?? 14,
      padding_y_px: titleStyle.background?.padding_y_px ?? 6,
      offset_x_px: titleStyle.background?.offset_x_px ?? 0,
      offset_y_px: titleStyle.background?.offset_y_px ?? 0,
      ...patch,
    };
    handlePatchTitleStyle(
      {
        ...extraStylePatch,
        background: mergedBg,
      },
      commit,
    );
  };

  const handleLabelUndo = () => {
    if (undoStack.length === 0 || !isPersisted) {
      return;
    }
    const previous = undoStack[undoStack.length - 1]!;
    lastHistoryTagRef.current = null;
    onUndoStackChange((prev) => prev.slice(0, -1));
    onRedoStackChange((prev) => [
      ...prev.slice(-(MAX_LABEL_HISTORY_ENTRIES - 1)),
      { titleText, titleStyle, selection: clampedLabelSelection },
    ]);
    onApplyClipLabelUpdate(
      previous.titleText,
      { ...properties, title_style: previous.titleStyle },
      "immediate",
    );
    setLabelSelection(previous.selection);
  };

  const handleLabelRedo = () => {
    if (redoStack.length === 0 || !isPersisted) {
      return;
    }
    const next = redoStack[redoStack.length - 1]!;
    lastHistoryTagRef.current = null;
    onRedoStackChange((prev) => prev.slice(0, -1));
    onUndoStackChange((prev) => [
      ...prev.slice(-(MAX_LABEL_HISTORY_ENTRIES - 1)),
      { titleText, titleStyle, selection: clampedLabelSelection },
    ]);
    onApplyClipLabelUpdate(
      next.titleText,
      { ...properties, title_style: next.titleStyle },
      "immediate",
    );
    setLabelSelection(next.selection);
  };

  const handleResetClipLabelFormatting = () => {
    recordLabelSnapshot();
    const defaults = DEFAULT_RANKING_CLIP_PROPERTIES.title_style;
    const cleanDoc = resetRichTextFormatting(clipLabelDoc);
    const preservedPlain = richTextToPlainText(cleanDoc);
    onApplyClipLabelUpdate(
      preservedPlain,
      {
        ...properties,
        title_style: {
          ...defaults,
          enabled: titleStyle.enabled,
          x_percent: titleStyle.x_percent,
          y_percent: titleStyle.y_percent,
          rich_text: cleanDoc,
        },
      },
      "immediate",
    );
    setLabelSelection(makeEndSelection(cleanDoc));
  };

  const handleResetClipLabelToDefault = () => {
    recordLabelSnapshot();
    const defaultDoc = richTextFromPlainText(defaultClipLabel);
    onApplyClipLabelUpdate(
      "",
      {
        ...properties,
        title_style: {
          ...titleStyle,
          rich_text: undefined,
        },
      },
      "immediate",
    );
    setLabelSelection(makeEndSelection(defaultDoc));
  };

  return (
    <div className="space-y-2.5">
      {/* Top Clip Label Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">Clip Label</span>
          {hasLabelWordSelection ? (
            <span className="rounded-full border border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-primary-bright)]">
              Word Selection
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isPersisted}
            aria-label={`Reset Video Rank ${rankNumber} clip label to default`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleResetClipLabelToDefault}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
            <span>Reset Label</span>
          </button>
          <button
            type="button"
            disabled={!isPersisted}
            aria-label={`Reset Video Rank ${rankNumber} clip label formatting`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleResetClipLabelFormatting}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
            <span>Reset Formatting</span>
          </button>
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] text-[var(--text-muted)]">Show</span>
            <ToggleSwitch
              checked={titleStyle.enabled}
              disabled={!isPersisted}
              ariaLabel={`Show Video Rank ${rankNumber} clip label`}
              onChange={(enabled) => handlePatchTitleStyle({ enabled }, true)}
            />
          </div>
        </div>
      </div>

      {/* CapCut-Style Sub-Tabs: Basic | Bubble | Effects */}
      <div
        role="tablist"
        aria-label={`Video Rank ${rankNumber} title sub-tabs`}
        className="grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5"
      >
        {TITLE_SUB_TABS.map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSubTabChange(tab.id)}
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

      {subTab === "basic" ? (
        <ClipTitleBasicTab
          rankNumber={rankNumber}
          defaultClipLabel={defaultClipLabel}
          isPersisted={isPersisted}
          hasDebouncedEditHandler={hasDebouncedEditHandler}
          titleStyle={titleStyle}
          clipLabelDoc={clipLabelDoc}
          clampedSelection={clampedLabelSelection}
          baseStyle={labelBaseStyle}
          activeStyle={activeLabelStyle}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onSelectionChange={setLabelSelection}
          onRichEdit={handleLabelRichEdit}
          onFlushEdit={() => onFlushLabelEdit?.()}
          onFontFamilyChange={handleLabelFontFamily}
          onFontSizeChange={handleLabelFontSize}
          onToggleBold={handleLabelToggleBold}
          onToggleUnderline={handleLabelToggleUnderline}
          onToggleItalic={handleLabelToggleItalic}
          onApplyCase={handleApplyCase}
          onColorChange={handleLabelColorChange}
          onLetterSpacingChange={(letter_spacing_px, commit) =>
            handlePatchTitleStyle({ letter_spacing_px }, commit)
          }
          onLineHeightChange={(line_height_percent, commit) =>
            handlePatchTitleStyle({ line_height_percent }, commit)
          }
          onAlignmentChange={handleLabelAlignmentChange}
          onInsertEmoji={handleInsertEmoji}
          onUndo={handleLabelUndo}
          onRedo={handleLabelRedo}
          onPositionChange={(patch, commit) => handlePatchTitleStyle(patch, commit)}
          onStrokeChange={(patch, commit) => handlePatchTitleStyle(patch, commit)}
          onSelectPreset={handleSelectPreset}
        />
      ) : null}

      {subTab === "bubble" ? (
        <ClipTitleBubbleTab
          rankNumber={rankNumber}
          isPersisted={isPersisted}
          titleStyle={titleStyle}
          onBackgroundChange={handleBackgroundChange}
          onAlignmentChange={handleLabelAlignmentChange}
          onResetBubble={() =>
            handleBackgroundChange(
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
        />
      ) : null}

      {subTab === "effects" ? (
        <ClipTitleEffectsTab
          rankNumber={rankNumber}
          isPersisted={isPersisted}
          titleStyle={titleStyle}
          onPatchTitleStyle={handlePatchTitleStyle}
        />
      ) : null}
    </div>
  );
}
