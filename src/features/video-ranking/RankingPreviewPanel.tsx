import { memo, useMemo } from "react";
import { HelpCircle } from "lucide-react";
import type { MediaAsset } from "../../lib/schemas/media";
import type {
  ProjectSettings,
  RankingClip,
  RankingHeaderStyle,
} from "../../lib/schemas/ranking";
import { PreviewTransportOverlay } from "./PreviewTransportOverlay";
import { RankingPreviewStage } from "./RankingPreviewStage";
import { useRankingPreviewPlayer } from "./useRankingPreviewPlayer";

const EMPTY_ASSETS_MAP: ReadonlyMap<string, MediaAsset> = new Map();
const EMPTY_CLIPS: readonly RankingClip[] = [];

export interface RankingPreviewPanelProps {
  width?: number;
  height?: number;
  fpsLabel?: string;
  backgroundColor?: string;
  videoHeightPercent?: number;
  rankingTitle?: string;
  headerStyle?: Partial<RankingHeaderStyle> | null;
  projectSettings?: Partial<ProjectSettings> | null;
  customPlaybackOrder?: boolean;
  playbackMode?: "manual" | "shuffle";
  clips?: readonly RankingClip[];
  assetsById?: ReadonlyMap<string, MediaAsset>;
  projectId?: string | null;
  isTemporarySession?: boolean;
}

export const RankingPreviewPanel = memo(function RankingPreviewPanel({
  width = 1080,
  height = 1920,
  fpsLabel = "30 fps",
  backgroundColor = "#2B2A2A",
  videoHeightPercent = 80,
  rankingTitle = "",
  headerStyle = null,
  projectSettings = null,
  customPlaybackOrder = false,
  playbackMode = "manual",
  clips = EMPTY_CLIPS,
  assetsById = EMPTY_ASSETS_MAP,
  projectId = null,
  isTemporarySession = true,
}: RankingPreviewPanelProps) {
  const player = useRankingPreviewPlayer({
    clips,
    assetsById,
    customPlaybackOrder,
    playbackMode,
    projectId,
    isTemporarySession,
    // Drive high-frequency playhead ticks through `player.playbackClock` so
    // neither this panel nor `RankingPreviewStage` re-renders on animation frames.
    syncClockState: false,
  });

  const transportOverlay = useMemo(
    () => (
      <PreviewTransportOverlay
        playbackClock={player.playbackClock}
        segments={player.sequence.segments}
        totalDurationUs={player.totalDurationUs}
        isPlaying={player.isPlaying}
        canPlay={player.canPlay}
        canToggleMute={player.canToggleMute}
        isMasterMuted={player.isMasterMuted}
        isAudioEffectivelyMuted={player.isAudioEffectivelyMuted}
        hasPlayableSegments={player.hasPlayableSegments}
        onTogglePlay={player.togglePlay}
        onToggleMasterMute={player.toggleMasterMute}
        onToggleFullscreen={player.toggleFullscreen}
        onSeekGlobalUs={player.seekGlobalUs}
      />
    ),
    [
      player.canPlay,
      player.canToggleMute,
      player.hasPlayableSegments,
      player.isAudioEffectivelyMuted,
      player.isMasterMuted,
      player.isPlaying,
      player.playbackClock,
      player.seekGlobalUs,
      player.sequence.segments,
      player.toggleFullscreen,
      player.toggleMasterMute,
      player.togglePlay,
      player.totalDurationUs,
    ],
  );

  return (
    <aside
      aria-label="Preview panel"
      className="flex h-full w-full flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] lg:w-[350px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[396px]"
    >
      {/* Top Preview Header matching Screenshots 2-5 */}
      <div className="flex h-[52px] shrink-0 items-center justify-between px-4">
        <span
          title="Assembled ranking preview of assigned clips in playback order"
          className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)]"
          aria-hidden="true"
        >
          <HelpCircle className="h-4 w-4" strokeWidth={1.6} />
        </span>
        <h2 className="text-[13px] leading-4 font-semibold text-[var(--text-primary)]">Preview</h2>
        <span className="w-7" aria-hidden="true" />
      </div>

      {/* Aspect-Locked Preview Stage matching Screenshots 2-5 */}
      <div className="flex min-h-0 flex-1 items-center justify-center px-5 pt-1 pb-5">
        <RankingPreviewStage
          width={width}
          height={height}
          fpsLabel={fpsLabel}
          backgroundColor={backgroundColor}
          videoHeightPercent={videoHeightPercent}
          rankingTitle={rankingTitle}
          headerStyle={headerStyle}
          projectSettings={projectSettings}
          sequence={player.sequence}
          activeSegment={player.activeSegment}
          segmentTransitionNonce={player.segmentTransitionNonce}
          isPlaying={player.isPlaying}
          isBuffering={player.isBuffering}
          resolutionStatus={player.resolutionStatus}
          sourceUrl={player.sourceUrl}
          runtimeError={player.runtimeError}
          resolutionErrorMessage={player.resolutionErrorMessage}
          imageLoaded={player.imageLoaded}
          skippedNotice={player.skippedNotice}
          stageContainerRef={player.stageContainerRef}
          videoRef={player.videoRef}
          audioRef={player.audioRef}
          mediaHandlers={player.mediaHandlers}
          onRetry={player.retryCurrentSegment}
        >
          {transportOverlay}
        </RankingPreviewStage>
      </div>
    </aside>
  );
});
