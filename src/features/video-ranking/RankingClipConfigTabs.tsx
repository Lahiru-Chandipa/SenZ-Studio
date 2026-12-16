import { memo, useState } from "react";
import { DEFAULT_PREVIEW_BACKGROUND_COLOR } from "../../lib/composition/rankingComposition";
import {
  DEFAULT_PROJECT_SETTINGS,
  type CanvasBackgroundSettings,
  type RankingClipProperties,
} from "../../lib/schemas/ranking";
import {
  ClipAnimationTransitionPanel,
  ClipSoundEffectPanel,
  ClipVoiceoverPanel,
} from "./clip-settings/ClipAudioAndMotionPanels";
import { ClipBackgroundPanel } from "./clip-settings/ClipBackgroundPanel";
import { ClipNumberAppearancePanel } from "./clip-settings/ClipNumberAppearancePanel";
import {
  ClipTitleSettings,
  type ClipLabelHistoryEntry,
  type ClipTitleSubTab,
} from "./clip-settings/ClipTitleSettings";
import { ClipVideoTransformPanel } from "./clip-settings/ClipVideoTransformPanel";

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

export interface RankingClipConfigTabsProps {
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

export const RankingClipConfigTabs = memo(function RankingClipConfigTabs({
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
  // Preserved across inspector tab switches so switching tabs never resets Basic/Bubble/Effects or Undo/Redo
  const [titleSubTab, setTitleSubTab] = useState<ClipTitleSubTab>("basic");
  const [titleUndoStack, setTitleUndoStack] = useState<ClipLabelHistoryEntry[]>([]);
  const [titleRedoStack, setTitleRedoStack] = useState<ClipLabelHistoryEntry[]>([]);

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

  return (
    <div>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)]">
        <div
          role="tablist"
          aria-label={`Video Rank ${rankNumber} settings tabs`}
          className="flex min-w-0 flex-1 items-center gap-3.5 overflow-x-auto"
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

        <span
          aria-label={`Editing Video Rank ${rankNumber}`}
          className="mb-1.5 hidden shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)] sm:inline-flex"
        >
          Rank #{rankNumber}
        </span>
      </div>

      {/* Active Tab Panel Content */}
      <div role="tabpanel" className="pt-3.5">
        {activeTab === "video-title" ? (
          <ClipTitleSettings
            rankNumber={rankNumber}
            isPersisted={isPersisted}
            titleText={titleText}
            properties={properties}
            hasDebouncedEditHandler={Boolean(onClipLabelEdit)}
            subTab={titleSubTab}
            onSubTabChange={setTitleSubTab}
            undoStack={titleUndoStack}
            redoStack={titleRedoStack}
            onUndoStackChange={setTitleUndoStack}
            onRedoStackChange={setTitleRedoStack}
            onApplyClipLabelUpdate={applyClipLabelUpdate}
            onFlushLabelEdit={onFlushLabelEdit}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}

        {activeTab === "number-appearance" ? (
          <ClipNumberAppearancePanel
            rankNumber={rankNumber}
            totalSlots={totalSlots}
            isPersisted={isPersisted}
            properties={properties}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}

        {activeTab === "size-position" ? (
          <ClipVideoTransformPanel
            rankNumber={rankNumber}
            isPersisted={isPersisted}
            properties={properties}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}

        {activeTab === "background" ? (
          <ClipBackgroundPanel
            rankNumber={rankNumber}
            isPersisted={isPersisted}
            properties={properties}
            globalBackground={globalBackground}
            globalBackgroundColor={globalBackgroundColor}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}

        {activeTab === "voiceover" ? (
          <ClipVoiceoverPanel
            rankNumber={rankNumber}
            isPersisted={isPersisted}
            properties={properties}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}

        {activeTab === "animation-transition" ? (
          <ClipAnimationTransitionPanel
            rankNumber={rankNumber}
            isPersisted={isPersisted}
            properties={properties}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}

        {activeTab === "sound-effect" ? (
          <ClipSoundEffectPanel
            rankNumber={rankNumber}
            isPersisted={isPersisted}
            properties={properties}
            onPropertiesChange={onPropertiesChange}
            onUpdateAndCommitProps={updateAndCommitProps}
          />
        ) : null}
      </div>
    </div>
  );
});
