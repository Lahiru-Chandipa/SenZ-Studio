import { HelpCircle, Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { formatTimecodeUs, type MediaAsset } from "../../lib/schemas/media";
import type {
  ProjectSettings,
  RankingClip,
  RankingHeaderStyle,
} from "../../lib/schemas/ranking";
import { RankingPreviewStage } from "./RankingPreviewStage";
import { useRankingPreviewPlayer } from "./useRankingPreviewPlayer";

const EMPTY_ASSETS_MAP: ReadonlyMap<string, MediaAsset> = new Map();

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

export function RankingPreviewPanel({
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
  clips = [],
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
  });

  const progressPercent =
    player.totalDurationUs > 0
      ? Math.max(0, Math.min(100, (player.globalTimeUs / player.totalDurationUs) * 100))
      : 0;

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
          {/* Embedded Bottom Transport Bar overlaid on full canvas (never subtracts canvas height) */}
          <div
            data-testid="preview-transport-overlay"
            className="absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3.5 pt-4 pb-3"
          >
            <div className="flex items-center justify-between text-[var(--text-primary)]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={!player.canPlay}
                  aria-label={player.isPlaying ? "Pause preview" : "Play preview"}
                  onClick={() => void player.togglePlay()}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {player.isPlaying ? (
                    <Pause className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!player.canToggleMute}
                  aria-label={player.isMasterMuted ? "Unmute preview audio" : "Mute preview audio"}
                  aria-pressed={player.isAudioEffectivelyMuted}
                  onClick={player.toggleMasterMute}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {player.isAudioEffectivelyMuted ? (
                    <VolumeX className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                  )}
                </button>
                <span
                  data-testid="main-preview-timecode"
                  className="font-mono-code text-[11px] text-[var(--text-secondary)]"
                >
                  {formatTimecodeUs(player.globalTimeUs)} / {formatTimecodeUs(player.totalDurationUs)}
                </span>
              </div>

              <button
                type="button"
                disabled={!player.hasPlayableSegments}
                aria-label="Fullscreen preview"
                onClick={player.toggleFullscreen}
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Maximize className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>

            {/* Interactive Assembled Scrubber with Subtle Clip-Boundary Ticks */}
            <div className="relative mt-2 flex h-2.5 items-center">
              <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/25">
                <div
                  aria-hidden="true"
                  className="h-full rounded-full bg-white"
                  style={{ width: `${progressPercent}%` }}
                />
                {player.sequence.segments.length > 1 && player.totalDurationUs > 0
                  ? player.sequence.segments.slice(1).map((seg) => (
                      <span
                        key={seg.clipId}
                        aria-hidden="true"
                        style={{
                          left: `${(seg.timelineStartUs / player.totalDurationUs) * 100}%`,
                        }}
                        className="pointer-events-none absolute top-0 bottom-0 w-px bg-black/75"
                      />
                    ))
                  : null}
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(1, player.totalDurationUs)}
                step={50_000}
                value={Math.min(player.globalTimeUs, Math.max(1, player.totalDurationUs))}
                disabled={!player.hasPlayableSegments}
                aria-label="Seek preview"
                onChange={(event) => player.seekGlobalUs(Number(event.target.value))}
                onKeyDown={(event) => {
                  if (event.key === "Home") {
                    event.preventDefault();
                    player.seekGlobalUs(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    player.seekGlobalUs(player.totalDurationUs);
                  }
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </div>
          </div>
        </RankingPreviewStage>
      </div>
    </aside>
  );
}
