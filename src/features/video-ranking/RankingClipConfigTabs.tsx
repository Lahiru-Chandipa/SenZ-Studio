import { useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Redo2,
  RotateCcw,
  Smile,
  Undo2,
} from "lucide-react";
import { NumericStepper } from "../../components/ui/NumericStepper";
import { RichTextOverlayEditor } from "../../components/ui/RichTextOverlayEditor";
import { SliderBar } from "../../components/ui/SliderBar";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  HEADER_FONT_STACKS,
  computeDefaultRankNumberYPercent,
  formatDefaultClipLabel,
  resetClipBackgroundOverride,
  sanitizePreviewHexColor,
} from "../../lib/composition/rankingComposition";
import {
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
} from "../../lib/composition/richText";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  ENTER_ANIMATION_PRESETS,
  HEADER_FONT_FAMILY_OPTIONS,
  TRANSITION_KIND_PRESETS,
  type BackgroundMode,
  type CanvasBackgroundSettings,
  type ClipBackgroundOverride,
  type ClipPositionOffsets,
  type HeaderAlignment,
  type HeaderFontFamily,
  type RankingClipProperties,
  type RichTextDocument,
} from "../../lib/schemas/ranking";

type ClipConfigTabId =
  | "video-title"
  | "number-appearance"
  | "size-position"
  | "background"
  | "voiceover"
  | "animation-transition"
  | "sound-effect";

const CLIP_CONFIG_TABS: readonly { id: ClipConfigTabId; label: string }[] = [
  { id: "video-title", label: "Video Title" },
  { id: "number-appearance", label: "Number Appearance" },
  { id: "size-position", label: "Size & Position" },
  { id: "background", label: "Background" },
  { id: "voiceover", label: "Voiceover" },
  { id: "animation-transition", label: "Animation & Transition" },
  { id: "sound-effect", label: "Sound Effect" },
];

const POSITION_EDGES: readonly { key: keyof ClipPositionOffsets; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "right", label: "Right" },
  { key: "left", label: "Left" },
  { key: "bottom", label: "Bottom" },
];

const LABEL_ALIGNMENTS: readonly {
  value: HeaderAlignment;
  label: string;
  Icon: typeof AlignLeft;
}[] = [
  { value: "left", label: "left", Icon: AlignLeft },
  { value: "center", label: "center", Icon: AlignCenter },
  { value: "right", label: "right", Icon: AlignRight },
];

const CLIP_BACKGROUND_MODES: readonly { value: BackgroundMode; label: string }[] = [
  { value: "blurred", label: "Blurred" },
  { value: "solid", label: "Solid" },
  { value: "original", label: "Original" },
];

const BADGE_COLOR_SWATCHES = ["#F59E0B", "#EF4444", "#3B82F6", "#10B981", "#FFFFFF"] as const;
const TITLE_COLOR_SWATCHES = ["#FFFFFF", "#EF4444", "#FACC15", "#60A5FA", "#34D399"] as const;
const STROKE_COLOR_SWATCHES = ["#000000", "#FFFFFF", "#EF4444", "#F59E0B", "#1E3A8A"] as const;
const BG_COLOR_SWATCHES = ["#2B2A2A", "#000000", "#111827", "#1E3A8A", "#FFFFFF"] as const;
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

const MAX_LABEL_HISTORY_ENTRIES = 50;

interface ClipLabelHistoryEntry {
  titleText: string;
  titleStyle: RankingClipProperties["title_style"];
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

function formatPresetLabel(raw: string): string {
  return raw
    .split("_")
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(" ");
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

interface RankingClipConfigTabsProps {
  rankNumber: number;
  totalSlots?: number;
  isPersisted: boolean;
  titleText?: string;
  properties: RankingClipProperties;
  globalBackground?: CanvasBackgroundSettings;
  globalBackgroundColor?: string;
  onPropertiesChange: (nextProps: RankingClipProperties) => void;
  onClipLabelEdit?: (
    nextTitleText: string,
    nextProps: RankingClipProperties,
    commitMode: "debounced" | "immediate",
  ) => void;
  onFlushLabelEdit?: () => void;
  onCommit: (override?: { titleText?: string; properties?: RankingClipProperties }) => void;
}

export function RankingClipConfigTabs({
  rankNumber,
  totalSlots = 5,
  isPersisted,
  titleText = "",
  properties,
  globalBackground = DEFAULT_PROJECT_SETTINGS.canvas_background,
  globalBackgroundColor = DEFAULT_PREVIEW_BACKGROUND_COLOR,
  onPropertiesChange,
  onClipLabelEdit,
  onFlushLabelEdit,
  onCommit,
}: RankingClipConfigTabsProps) {
  const [activeTab, setActiveTab] = useState<ClipConfigTabId>("size-position");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<ClipLabelHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<ClipLabelHistoryEntry[]>([]);
  const lastHistoryPushMsRef = useRef<number>(0);
  const lastHistoryTagRef = useRef<string | null>(null);

  const defaultClipLabel = formatDefaultClipLabel(rankNumber);
  const titleStyle = properties.title_style;
  const numberAppearance = properties.number_appearance;

  // Editable multi-line clip label document (independent of immutable ranking numbers)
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
      fontSizePx: titleStyle.font_size,
      fontFamily: titleStyle.font_family,
    }),
    [
      titleStyle.bold,
      titleStyle.color,
      titleStyle.font_family,
      titleStyle.font_size,
      titleStyle.italic,
    ],
  );

  const activeLabelStyle = useMemo(
    () => getSelectionStyleSummary(clipLabelDoc, clampedLabelSelection, labelBaseStyle),
    [clampedLabelSelection, clipLabelDoc, labelBaseStyle],
  );

  const updateAndCommitProps = (nextProps: RankingClipProperties) => {
    onPropertiesChange(nextProps);
    onCommit({ properties: nextProps });
  };

  const applyClipLabelUpdate = (
    nextTitleText: string,
    nextProps: RankingClipProperties,
    commitMode: "debounced" | "immediate",
  ) => {
    if (onClipLabelEdit) {
      onClipLabelEdit(nextTitleText, nextProps, commitMode);
      return;
    }
    onPropertiesChange(nextProps);
    if (commitMode === "immediate") {
      onCommit({ titleText: nextTitleText, properties: nextProps });
    }
  };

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
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_LABEL_HISTORY_ENTRIES - 1)),
      { titleText, titleStyle, selection: clampedLabelSelection },
    ]);
    setRedoStack([]);
  };

  const commitRichDocEdit = (
    nextDoc: RichTextDocument,
    nextStylePatch: Partial<RankingClipProperties["title_style"]> | undefined,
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
    applyClipLabelUpdate(nextPlain, nextProps, commitMode);
    if (nextSel) {
      setLabelSelection(nextSel);
    }
  };

  const handleLabelRichEdit = (result: RichTextEditResult) => {
    commitRichDocEdit(result.doc, undefined, result.selection, "debounced", "typing");
  };

  const handleLabelColorChange = (rawHex: string, commitMode: "debounced" | "immediate" = "immediate") => {
    const safeHex = sanitizePreviewHexColor(rawHex, "#FFFFFF");
    if (hasLabelWordSelection) {
      const nextDoc = applyStyleToSelection(clipLabelDoc, clampedLabelSelection, {
        color: safeHex,
      });
      commitRichDocEdit(nextDoc, undefined, clampedLabelSelection, commitMode, "label-color");
      return;
    }
    recordLabelSnapshot("label-color");
    applyClipLabelUpdate(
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
    applyClipLabelUpdate(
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
    applyClipLabelUpdate(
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
    applyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, bold: nextBold },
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
    applyClipLabelUpdate(
      titleText,
      {
        ...properties,
        title_style: { ...titleStyle, italic: nextItalic },
      },
      "immediate",
    );
  };

  const handleLabelAlignmentChange = (alignment: HeaderAlignment) => {
    recordLabelSnapshot();
    applyClipLabelUpdate(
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
    setEmojiOpen(false);
  };

  const handleLabelUndo = () => {
    if (undoStack.length === 0 || !isPersisted) {
      return;
    }
    const previous = undoStack[undoStack.length - 1]!;
    lastHistoryTagRef.current = null;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [
      ...prev.slice(-(MAX_LABEL_HISTORY_ENTRIES - 1)),
      { titleText, titleStyle, selection: clampedLabelSelection },
    ]);
    applyClipLabelUpdate(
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
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_LABEL_HISTORY_ENTRIES - 1)),
      { titleText, titleStyle, selection: clampedLabelSelection },
    ]);
    applyClipLabelUpdate(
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
    applyClipLabelUpdate(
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
    applyClipLabelUpdate(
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

  // Per-clip Canvas Background override helpers (Stage 2D-5A `background_override`)
  const bgOverride = properties.background_override ?? null;
  const inheritsGlobalBackground = bgOverride === null || bgOverride.inherit_global;
  const effectiveOverrideMode: BackgroundMode =
    bgOverride?.mode ?? globalBackground.mode;
  const effectiveOverrideBlur =
    bgOverride?.blur_intensity ?? globalBackground.blur_intensity;
  const effectiveOverrideColor = sanitizePreviewHexColor(
    bgOverride?.solid_color ?? globalBackgroundColor,
    DEFAULT_PREVIEW_BACKGROUND_COLOR,
  );

  const patchClipBackgroundOverride = (
    patch: Partial<ClipBackgroundOverride>,
    commit: boolean,
  ) => {
    const nextOverride: ClipBackgroundOverride = {
      inherit_global: false,
      mode: effectiveOverrideMode,
      blur_intensity: effectiveOverrideBlur,
      solid_color: effectiveOverrideColor,
      fill_mode: bgOverride?.fill_mode ?? globalBackground.fill_mode,
      ...patch,
    };
    const nextProps: RankingClipProperties = {
      ...properties,
      background_override: nextOverride,
    };
    if (commit) {
      updateAndCommitProps(nextProps);
    } else {
      onPropertiesChange(nextProps);
    }
  };

  const handleToggleInheritGlobalBackground = (inheritGlobal: boolean) => {
    if (inheritGlobal) {
      updateAndCommitProps(resetClipBackgroundOverride(properties));
      return;
    }
    patchClipBackgroundOverride(
      {
        inherit_global: false,
        mode: globalBackground.mode,
        blur_intensity: globalBackground.blur_intensity,
        solid_color: sanitizePreviewHexColor(
          globalBackgroundColor,
          DEFAULT_PREVIEW_BACKGROUND_COLOR,
        ),
        fill_mode: globalBackground.fill_mode,
      },
      true,
    );
  };

  const effectiveDefaultY = computeDefaultRankNumberYPercent(
    Math.max(0, rankNumber - 1),
    Math.max(1, totalSlots),
  );
  const currentNumberY = numberAppearance.y_percent ?? effectiveDefaultY;

  return (
    <div>
      <div
        role="tablist"
        aria-label={`Video Rank ${rankNumber} settings tabs`}
        className="flex items-center gap-3.5 overflow-x-auto border-b border-[var(--border-subtle)]"
      >
        {CLIP_CONFIG_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={[
                "relative shrink-0 cursor-pointer pb-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
                isSelected
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              ].join(" ")}
            >
              {tab.label}
              {isSelected ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent-primary-bright)]"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Active Tab Panel Content */}
      <div role="tabpanel" className="pt-3.5">
        {activeTab === "size-position" ? (
          <div>
            <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
              Video Position
            </span>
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
                          updateAndCommitProps({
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
        ) : null}

        {activeTab === "background" ? (
          <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Clip Background Override
                </span>
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                  {inheritsGlobalBackground
                    ? `Inheriting Global (${formatPresetLabel(globalBackground.mode)})`
                    : `Custom (${formatPresetLabel(effectiveOverrideMode)})`}
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                {!inheritsGlobalBackground ? (
                  <button
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Reset Video Rank ${rankNumber} background to global`}
                    onClick={() => updateAndCommitProps(resetClipBackgroundOverride(properties))}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
                    <span>Reset to Global</span>
                  </button>
                ) : null}
                <div className="flex items-center gap-1.5">
                  <span className="text-[10.5px] text-[var(--text-muted)]">Inherit Global</span>
                  <ToggleSwitch
                    checked={inheritsGlobalBackground}
                    disabled={!isPersisted}
                    ariaLabel={`Inherit global background for Video Rank ${rankNumber}`}
                    onChange={handleToggleInheritGlobalBackground}
                  />
                </div>
              </div>
            </div>

            {!inheritsGlobalBackground ? (
              <div className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label={`Video Rank ${rankNumber} background mode`}
                    className="inline-flex h-7 items-center gap-0.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5"
                  >
                    {CLIP_BACKGROUND_MODES.map(({ value, label }) => {
                      const active = effectiveOverrideMode === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          disabled={!isPersisted}
                          aria-label={`Set Video Rank ${rankNumber} background mode ${label}`}
                          aria-pressed={active}
                          onClick={() => patchClipBackgroundOverride({ mode: value }, true)}
                          className={[
                            "h-6 cursor-pointer rounded-[5px] px-2.5 text-[11px] font-medium transition-colors disabled:opacity-50",
                            active
                              ? "bg-[var(--accent-primary)] text-white"
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                          ].join(" ")}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {BG_COLOR_SWATCHES.map((hex) => {
                      const active = effectiveOverrideColor === hex;
                      return (
                        <button
                          key={hex}
                          type="button"
                          disabled={!isPersisted}
                          aria-label={`Set Video Rank ${rankNumber} background color ${hex}`}
                          aria-pressed={active}
                          onClick={() => patchClipBackgroundOverride({ solid_color: hex }, true)}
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
                    <label
                      title="Custom clip background color"
                      style={{ backgroundColor: effectiveOverrideColor }}
                      className="relative inline-flex h-4 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/45"
                    >
                      <input
                        type="color"
                        disabled={!isPersisted}
                        aria-label={`Video Rank ${rankNumber} custom background color`}
                        value={effectiveOverrideColor}
                        onChange={(event) =>
                          patchClipBackgroundOverride(
                            {
                              solid_color: sanitizePreviewHexColor(
                                event.target.value,
                                DEFAULT_PREVIEW_BACKGROUND_COLOR,
                              ),
                            },
                            true,
                          )
                        }
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                      />
                    </label>
                  </div>
                </div>

                {effectiveOverrideMode === "blurred" ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">
                      Blur Intensity
                    </span>
                    <div className="min-w-[120px] flex-1">
                      <SliderBar
                        ariaLabel={`Video Rank ${rankNumber} background blur intensity`}
                        min={0}
                        max={100}
                        step={1}
                        value={effectiveOverrideBlur}
                        disabled={!isPersisted}
                        onChange={(val) =>
                          patchClipBackgroundOverride({ blur_intensity: Math.round(val) }, false)
                        }
                        onCommit={(val) =>
                          patchClipBackgroundOverride({ blur_intensity: Math.round(val) }, true)
                        }
                      />
                    </div>
                    <NumericStepper
                      compact
                      ariaLabel={`Video Rank ${rankNumber} background blur intensity value`}
                      value={effectiveOverrideBlur}
                      min={0}
                      max={100}
                      step={5}
                      unit="%"
                      disabled={!isPersisted}
                      onChange={(blur_intensity) =>
                        patchClipBackgroundOverride({ blur_intensity }, false)
                      }
                      onCommit={(blur_intensity) =>
                        patchClipBackgroundOverride({ blur_intensity }, true)
                      }
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-[10.5px] text-[var(--text-muted)]">
                Using project-wide Canvas Background from General Setting. Turn off Inherit Global
                to customize this clip only.
              </p>
            )}
          </div>
        ) : null}

        {activeTab === "video-title" ? (
          <div className="space-y-2.5">
            {/* Row 1: Editable Multi-Line Rich-Text Clip Label Editor */}
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Clip Label
                  </span>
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
                      onChange={(enabled) =>
                        updateAndCommitProps({
                          ...properties,
                          title_style: { ...titleStyle, enabled },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Compact Aligned Rich-Text Formatting Toolbar */}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <select
                  aria-label={`Video Rank ${rankNumber} title font family`}
                  disabled={!isPersisted}
                  value={activeLabelStyle.fontFamily}
                  onChange={(event) =>
                    handleLabelFontFamily(event.target.value as HeaderFontFamily)
                  }
                  style={{ fontFamily: HEADER_FONT_STACKS[activeLabelStyle.fontFamily] }}
                  className="h-7 cursor-pointer rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 text-[11px] font-semibold text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-50"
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

                <NumericStepper
                  compact
                  id={`rank-${rankNumber}-title-size`}
                  ariaLabel={`Video Rank ${rankNumber} title font size`}
                  value={activeLabelStyle.fontSizePx}
                  min={12}
                  max={120}
                  step={2}
                  unit="px"
                  disabled={!isPersisted}
                  onChange={(val) => handleLabelFontSize(val, false)}
                  onCommit={(val) => handleLabelFontSize(val, true)}
                />

                {/* Bold & Italic */}
                <div className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
                  <button
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Toggle Video Rank ${rankNumber} title bold`}
                    aria-pressed={activeLabelStyle.bold}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={handleLabelToggleBold}
                    className={[
                      "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[11px] font-bold transition-colors disabled:opacity-50",
                      activeLabelStyle.bold
                        ? "bg-[var(--accent-primary)] text-white"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Toggle Video Rank ${rankNumber} title italic`}
                    aria-pressed={activeLabelStyle.italic}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={handleLabelToggleItalic}
                    className={[
                      "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] font-serif text-[11px] italic transition-colors disabled:opacity-50",
                      activeLabelStyle.italic
                        ? "bg-[var(--accent-primary)] text-white"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                  >
                    I
                  </button>
                </div>

                {/* Horizontal Alignment */}
                <div className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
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
                        onClick={() => handleLabelAlignmentChange(value)}
                        className={[
                          "inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors disabled:opacity-50",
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

                {/* Inline Color Swatches + Custom Color Picker + Emoji */}
                <div className="relative inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2">
                  {TITLE_COLOR_SWATCHES.map((hex) => {
                    const active = activeLabelStyle.color.toUpperCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        disabled={!isPersisted}
                        aria-label={`Set Video Rank ${rankNumber} title color ${hex}`}
                        aria-pressed={active}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => handleLabelColorChange(hex, "immediate")}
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
                  <label
                    title="Custom clip label color"
                    style={{
                      backgroundColor: sanitizePreviewHexColor(activeLabelStyle.color, "#FFFFFF"),
                    }}
                    className="relative inline-flex h-4 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/45"
                  >
                    <input
                      type="color"
                      disabled={!isPersisted}
                      aria-label={`Video Rank ${rankNumber} title text color`}
                      value={sanitizePreviewHexColor(activeLabelStyle.color, "#FFFFFF")}
                      onChange={(event) =>
                        handleLabelColorChange(
                          event.target.value,
                          onClipLabelEdit ? "debounced" : "immediate",
                        )
                      }
                      onBlur={() => onFlushLabelEdit?.()}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    />
                  </label>

                  <span className="mx-0.5 h-3.5 w-px bg-[var(--border-strong)]" aria-hidden="true" />

                  <button
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Insert emoji into Video Rank ${rankNumber} clip label`}
                    aria-expanded={emojiOpen}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setEmojiOpen((prev) => !prev)}
                    className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--track-ranking)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Smile className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>

                  {emojiOpen ? (
                    <div
                      role="dialog"
                      aria-label={`Video Rank ${rankNumber} clip label emoji picker`}
                      className="absolute top-9 right-0 z-30 grid w-[196px] grid-cols-6 gap-1 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-xl"
                    >
                      {CLIP_LABEL_EMOJI_PRESETS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          aria-label={`Insert ${emoji} emoji into Video Rank ${rankNumber} clip label`}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => handleInsertEmoji(emoji)}
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] text-[14px] transition-colors hover:bg-[var(--bg-hover)]"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Undo / Redo */}
                <div className="inline-flex h-7 items-center gap-0.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
                  <button
                    type="button"
                    disabled={!isPersisted || undoStack.length === 0}
                    aria-label={`Undo Video Rank ${rankNumber} clip label edit`}
                    title="Undo clip label edit (Cmd+Z)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={handleLabelUndo}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Undo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={!isPersisted || redoStack.length === 0}
                    aria-label={`Redo Video Rank ${rankNumber} clip label edit`}
                    title="Redo clip label edit (Cmd+Shift+Z)"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={handleLabelRedo}
                    className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Redo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Editable Multi-Line Rich-Text Clip Label Surface */}
              <div
                onBlur={() => onFlushLabelEdit?.()}
                className="mt-2.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3 py-2 focus-within:border-[var(--border-focus)]"
              >
                <RichTextOverlayEditor
                  ariaLabel={`Video Rank ${rankNumber} clip label`}
                  testId={`rank-${rankNumber}-clip-label-editor`}
                  mode="editable"
                  doc={clipLabelDoc}
                  selection={clampedLabelSelection}
                  baseStyle={labelBaseStyle}
                  alignment={titleStyle.alignment}
                  placeholder={`Enter clip label (e.g. ${defaultClipLabel})...`}
                  disabled={!isPersisted}
                  onSelectionChange={setLabelSelection}
                  onEdit={handleLabelRichEdit}
                  onUndo={handleLabelUndo}
                  onRedo={handleLabelRedo}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-[var(--text-muted)]">
                Press Enter for multiple lines or select words to style independently. Ranking
                number {rankNumber}. stays separate.
              </p>
            </div>

            {/* Row 2: Perfectly Aligned 2-Column Position + Stroke Cards */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Label Position
                  </span>
                  <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                    {titleStyle.x_percent}% · {titleStyle.y_percent}%
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between gap-1.5">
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
                      onChange={(x_percent) =>
                        onPropertiesChange({
                          ...properties,
                          title_style: { ...titleStyle, x_percent },
                        })
                      }
                      onCommit={(x_percent) =>
                        updateAndCommitProps({
                          ...properties,
                          title_style: { ...titleStyle, x_percent },
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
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
                      onChange={(y_percent) =>
                        onPropertiesChange({
                          ...properties,
                          title_style: { ...titleStyle, y_percent },
                        })
                      }
                      onCommit={(y_percent) =>
                        updateAndCommitProps({
                          ...properties,
                          title_style: { ...titleStyle, y_percent },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Stroke Outline
                  </span>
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
                      onPropertiesChange({
                        ...properties,
                        title_style: { ...titleStyle, stroke_width },
                      })
                    }
                    onCommit={(stroke_width) =>
                      updateAndCommitProps({
                        ...properties,
                        title_style: { ...titleStyle, stroke_width },
                      })
                    }
                  />
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  {STROKE_COLOR_SWATCHES.map((hex) => {
                    const active = titleStyle.stroke_color.toUpperCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        disabled={!isPersisted}
                        aria-label={`Set Video Rank ${rankNumber} title stroke color ${hex}`}
                        aria-pressed={active}
                        onClick={() =>
                          updateAndCommitProps({
                            ...properties,
                            title_style: { ...titleStyle, stroke_color: hex },
                          })
                        }
                        style={{ backgroundColor: hex }}
                        className={[
                          "h-5 w-5 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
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
                    className="relative ml-auto inline-flex h-5 w-8 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
                  >
                    <input
                      type="color"
                      disabled={!isPersisted}
                      aria-label={`Video Rank ${rankNumber} title stroke color`}
                      value={sanitizePreviewHexColor(titleStyle.stroke_color, "#000000")}
                      onChange={(event) => {
                        const nextHex = sanitizePreviewHexColor(event.target.value, "#000000");
                        updateAndCommitProps({
                          ...properties,
                          title_style: { ...titleStyle, stroke_color: nextHex },
                        });
                      }}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "number-appearance" ? (
          <div className="space-y-2.5">
            {/* Row 1: Read-Only Immutable Rank Number + Badge Color & Bold + Badge Size */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                  Rank Number
                </span>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5">
                  <span
                    data-testid={`rank-${rankNumber}-immutable-identity`}
                    className="font-mono-code text-[13px] font-extrabold text-[var(--track-ranking)]"
                  >
                    {rankNumber}.
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">Locked</span>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Number Color
                  </span>
                  <button
                    type="button"
                    disabled={!isPersisted}
                    aria-label={`Toggle Video Rank ${rankNumber} number bold`}
                    aria-pressed={numberAppearance.bold}
                    onClick={() =>
                      updateAndCommitProps({
                        ...properties,
                        number_appearance: {
                          ...numberAppearance,
                          bold: !numberAppearance.bold,
                        },
                      })
                    }
                    className={[
                      "inline-flex h-5 items-center rounded border px-1.5 text-[10px] font-bold transition-colors disabled:opacity-50",
                      numberAppearance.bold
                        ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                        : "cursor-pointer border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]",
                    ].join(" ")}
                  >
                    B
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  {BADGE_COLOR_SWATCHES.map((hex) => {
                    const active = numberAppearance.color.toUpperCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        disabled={!isPersisted}
                        aria-label={`Set Video Rank ${rankNumber} badge color ${hex}`}
                        aria-pressed={active}
                        onClick={() =>
                          updateAndCommitProps({
                            ...properties,
                            number_appearance: { ...numberAppearance, color: hex },
                          })
                        }
                        style={{ backgroundColor: hex }}
                        className={[
                          "h-5 w-5 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                          active
                            ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                            : "border-white/25",
                        ].join(" ")}
                      />
                    );
                  })}
                  <label
                    title="Custom number color"
                    style={{
                      backgroundColor: sanitizePreviewHexColor(numberAppearance.color, "#F59E0B"),
                    }}
                    className="relative ml-auto inline-flex h-5 w-6 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
                  >
                    <input
                      type="color"
                      disabled={!isPersisted}
                      aria-label={`Video Rank ${rankNumber} number color`}
                      value={sanitizePreviewHexColor(numberAppearance.color, "#F59E0B")}
                      onChange={(event) => {
                        const nextHex = sanitizePreviewHexColor(event.target.value, "#F59E0B");
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: { ...numberAppearance, color: nextHex },
                        });
                      }}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--text-secondary)]">Number Size</span>
                  <span className="font-mono-code text-[var(--text-secondary)]">
                    {numberAppearance.size_percent}%
                  </span>
                </div>
                <div className="mt-2">
                  {isPersisted ? (
                    <SliderBar
                      ariaLabel={`Video Rank ${rankNumber} badge size`}
                      min={25}
                      max={200}
                      step={5}
                      value={numberAppearance.size_percent}
                      onChange={(val) =>
                        onPropertiesChange({
                          ...properties,
                          number_appearance: {
                            ...numberAppearance,
                            size_percent: Math.round(val),
                          },
                        })
                      }
                      onCommit={(val) =>
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: {
                            ...numberAppearance,
                            size_percent: Math.round(val),
                          },
                        })
                      }
                    />
                  ) : (
                    <SliderBar percent={50} ariaLabel="Rank badge size (placeholder)" />
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: Independent Number X/Y Position & Crisp Number Stroke */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Number Position
                  </span>
                  {numberAppearance.y_percent !== null ? (
                    <button
                      type="button"
                      disabled={!isPersisted}
                      onClick={() =>
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: { ...numberAppearance, y_percent: null },
                        })
                      }
                      className="cursor-pointer text-[10px] font-medium text-[var(--accent-primary-bright)] hover:underline disabled:opacity-50"
                    >
                      Auto Y
                    </button>
                  ) : (
                    <span className="text-[10px] text-[var(--text-muted)]">Auto Y</span>
                  )}
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10.5px] font-medium text-[var(--text-muted)]">X</span>
                    <NumericStepper
                      compact
                      ariaLabel={`Video Rank ${rankNumber} number X position`}
                      value={numberAppearance.x_percent}
                      min={0}
                      max={100}
                      step={2}
                      unit="%"
                      disabled={!isPersisted}
                      onChange={(x_percent) =>
                        onPropertiesChange({
                          ...properties,
                          number_appearance: { ...numberAppearance, x_percent },
                        })
                      }
                      onCommit={(x_percent) =>
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: { ...numberAppearance, x_percent },
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Y</span>
                    <NumericStepper
                      compact
                      ariaLabel={`Video Rank ${rankNumber} number Y position`}
                      value={currentNumberY}
                      min={0}
                      max={100}
                      step={2}
                      unit="%"
                      disabled={!isPersisted}
                      onChange={(y_percent) =>
                        onPropertiesChange({
                          ...properties,
                          number_appearance: { ...numberAppearance, y_percent },
                        })
                      }
                      onCommit={(y_percent) =>
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: { ...numberAppearance, y_percent },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                    Number Stroke
                  </span>
                  <NumericStepper
                    compact
                    ariaLabel={`Video Rank ${rankNumber} number stroke thickness`}
                    value={numberAppearance.stroke_width}
                    min={0}
                    max={12}
                    step={1}
                    unit="px"
                    disabled={!isPersisted}
                    onChange={(stroke_width) =>
                      onPropertiesChange({
                        ...properties,
                        number_appearance: { ...numberAppearance, stroke_width },
                      })
                    }
                    onCommit={(stroke_width) =>
                      updateAndCommitProps({
                        ...properties,
                        number_appearance: { ...numberAppearance, stroke_width },
                      })
                    }
                  />
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  {STROKE_COLOR_SWATCHES.map((hex) => {
                    const active = numberAppearance.stroke_color.toUpperCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        disabled={!isPersisted}
                        aria-label={`Set Video Rank ${rankNumber} number stroke color ${hex}`}
                        aria-pressed={active}
                        onClick={() =>
                          updateAndCommitProps({
                            ...properties,
                            number_appearance: { ...numberAppearance, stroke_color: hex },
                          })
                        }
                        style={{ backgroundColor: hex }}
                        className={[
                          "h-5 w-5 shrink-0 cursor-pointer rounded-full border transition-transform disabled:opacity-50",
                          active
                            ? "scale-110 border-white ring-2 ring-[var(--accent-primary-bright)]"
                            : "border-white/25",
                        ].join(" ")}
                      />
                    );
                  })}
                  <label
                    title="Custom number stroke color"
                    style={{
                      backgroundColor: sanitizePreviewHexColor(
                        numberAppearance.stroke_color,
                        "#000000",
                      ),
                    }}
                    className="relative ml-auto inline-flex h-5 w-8 shrink-0 cursor-pointer overflow-hidden rounded-full border border-white/35"
                  >
                    <input
                      type="color"
                      disabled={!isPersisted}
                      aria-label={`Video Rank ${rankNumber} number stroke color`}
                      value={sanitizePreviewHexColor(numberAppearance.stroke_color, "#000000")}
                      onChange={(event) => {
                        const nextHex = sanitizePreviewHexColor(event.target.value, "#000000");
                        updateAndCommitProps({
                          ...properties,
                          number_appearance: { ...numberAppearance, stroke_color: nextHex },
                        });
                      }}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "voiceover" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] p-3">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Local Voiceover Track
              </span>
              <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                Attach local WAV/MP3 narration (planned)
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-secondary)]">Voiceover Volume</span>
                <span className="font-mono-code text-[var(--text-secondary)]">
                  {Math.round(properties.voiceover_volume * 100)}%
                </span>
              </div>
              {isPersisted ? (
                <SliderBar
                  ariaLabel={`Video Rank ${rankNumber} voiceover volume`}
                  min={0}
                  max={200}
                  step={5}
                  value={Math.round(properties.voiceover_volume * 100)}
                  onChange={(val) =>
                    onPropertiesChange({
                      ...properties,
                      voiceover_volume: Number((val / 100).toFixed(2)),
                    })
                  }
                  onCommit={(val) =>
                    updateAndCommitProps({
                      ...properties,
                      voiceover_volume: Number((val / 100).toFixed(2)),
                    })
                  }
                />
              ) : (
                <SliderBar percent={100} ariaLabel="Voiceover volume (placeholder)" />
              )}
            </div>
          </div>
        ) : null}

        {activeTab === "animation-transition" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              <label
                htmlFor={`rank-${rankNumber}-enter-animation`}
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Entrance Animation
              </label>
              <select
                id={`rank-${rankNumber}-enter-animation`}
                disabled={!isPersisted}
                value={properties.animation_transition.enter_animation}
                onChange={(event) => {
                  const preset = event.target
                    .value as RankingClipProperties["animation_transition"]["enter_animation"];
                  updateAndCommitProps({
                    ...properties,
                    animation_transition: {
                      ...properties.animation_transition,
                      enter_animation: preset,
                    },
                  });
                }}
                className="mt-1.5 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
              >
                {ENTER_ANIMATION_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {formatPresetLabel(preset)}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              <label
                htmlFor={`rank-${rankNumber}-transition-kind`}
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Clip Transition
              </label>
              <select
                id={`rank-${rankNumber}-transition-kind`}
                disabled={!isPersisted}
                value={properties.animation_transition.transition_kind}
                onChange={(event) => {
                  const preset = event.target
                    .value as RankingClipProperties["animation_transition"]["transition_kind"];
                  updateAndCommitProps({
                    ...properties,
                    animation_transition: {
                      ...properties.animation_transition,
                      transition_kind: preset,
                    },
                  });
                }}
                className="mt-1.5 w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
              >
                {TRANSITION_KIND_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {formatPresetLabel(preset)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        {activeTab === "sound-effect" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] p-3">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Local SFX File
              </span>
              <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                Select whoosh or impact SFX (planned)
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Trigger Offset
              </span>
              <span className="font-mono-code mt-1 block text-[12px] text-[var(--text-muted)]">
                0.0s
              </span>
            </div>
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-medium text-[var(--text-secondary)]">SFX Gain</span>
                <span className="font-mono-code text-[var(--text-secondary)]">
                  {Math.round(properties.sfx_gain * 100)}%
                </span>
              </div>
              {isPersisted ? (
                <SliderBar
                  ariaLabel={`Video Rank ${rankNumber} SFX gain`}
                  min={0}
                  max={200}
                  step={5}
                  value={Math.round(properties.sfx_gain * 100)}
                  onChange={(val) =>
                    onPropertiesChange({
                      ...properties,
                      sfx_gain: Number((val / 100).toFixed(2)),
                    })
                  }
                  onCommit={(val) =>
                    updateAndCommitProps({
                      ...properties,
                      sfx_gain: Number((val / 100).toFixed(2)),
                    })
                  }
                />
              ) : (
                <SliderBar percent={80} ariaLabel="Sound effect volume (placeholder)" />
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
