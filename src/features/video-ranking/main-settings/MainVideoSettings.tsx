import { memo } from "react";
import type { MediaAsset } from "../../../lib/schemas/media";
import type {
  ProjectSettings,
  RankingClip,
  RankingHeaderStyle,
} from "../../../lib/schemas/ranking";
import { GeneralSettingsSection } from "../GeneralSettingsSection";
import { PlaybackOrderSection } from "../PlaybackOrderSection";
import { RankingTitleSection } from "../RankingTitleSection";

export interface MainVideoSettingsProps {
  rankingTitle: string;
  headerStyle: RankingHeaderStyle;
  projectSettings: ProjectSettings;
  videoHeightPercent: number;
  backgroundColor: string;
  enableCaption: boolean;
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  rankingClips: readonly RankingClip[];
  assetsById: ReadonlyMap<string, MediaAsset>;
  disabled?: boolean;
  onRankingTitleChange: (next: string) => void;
  onHeaderStyleChange: (next: RankingHeaderStyle) => void;
  onProjectSettingsChange: (next: ProjectSettings) => void;
  onVideoHeightChange: (next: number) => void;
  onBackgroundColorChange: (next: string) => void;
  onEnableCaptionChange: (next: boolean) => void;
  onCustomPlaybackOrderChange: (next: boolean) => void;
  onPlaybackModeChange: (next: "manual" | "shuffle") => void;
  onReorderPlaybackOrder: (orderedClipIds: readonly string[]) => void;
}

/**
 * Global Main Video Settings coordinator organizing the three canonical project-level sections:
 * 1. Video Ranking Title
 * 2. General Setting
 * 3. Playback Order
 *
 * Strictly separate from individual Clip Settings (`RankingClipCard` / `RankingClipConfigTabs`)
 * and backed by a single source of truth (`VideoRankingPage` active project or `draftRankingStore`).
 */
export const MainVideoSettings = memo(function MainVideoSettings({
  rankingTitle,
  headerStyle,
  projectSettings,
  videoHeightPercent,
  backgroundColor,
  enableCaption,
  customPlaybackOrder,
  playbackMode,
  rankingClips,
  assetsById,
  disabled = false,
  onRankingTitleChange,
  onHeaderStyleChange,
  onProjectSettingsChange,
  onVideoHeightChange,
  onBackgroundColorChange,
  onEnableCaptionChange,
  onCustomPlaybackOrderChange,
  onPlaybackModeChange,
  onReorderPlaybackOrder,
}: MainVideoSettingsProps) {
  return (
    <div aria-label="Main Video Settings" className="flex flex-col gap-4">
      <RankingTitleSection
        title={rankingTitle}
        headerStyle={headerStyle}
        disabled={disabled}
        onTitleChange={onRankingTitleChange}
        onHeaderStyleChange={onHeaderStyleChange}
      />

      <GeneralSettingsSection
        videoHeightPercent={videoHeightPercent}
        backgroundColor={backgroundColor}
        enableCaption={enableCaption}
        projectSettings={projectSettings}
        disabled={disabled}
        onVideoHeightChange={onVideoHeightChange}
        onBackgroundColorChange={onBackgroundColorChange}
        onProjectSettingsChange={onProjectSettingsChange}
        onEnableCaptionChange={onEnableCaptionChange}
      />

      <PlaybackOrderSection
        customPlaybackOrder={customPlaybackOrder}
        playbackMode={playbackMode}
        disabled={disabled}
        rankingClips={rankingClips}
        assetsById={assetsById}
        onCustomPlaybackOrderChange={onCustomPlaybackOrderChange}
        onPlaybackModeChange={onPlaybackModeChange}
        onReorderPlaybackOrder={onReorderPlaybackOrder}
      />
    </div>
  );
});
