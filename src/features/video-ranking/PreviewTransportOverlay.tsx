import { memo, useMemo } from "react";
import { Maximize, Pause, Play, Volume2, VolumeX } from "lucide-react";
import type { RankingPreviewSegment } from "../../lib/composition/rankingPreviewSequence";
import { formatTimecodeUs } from "../../lib/schemas/media";
import {
  usePreviewPlaybackTimeUs,
  type PreviewPlaybackClock,
} from "./previewPlaybackClock";

export interface PreviewTransportOverlayProps {
  playbackClock: PreviewPlaybackClock;
  segments: readonly RankingPreviewSegment[];
  totalDurationUs: number;
  isPlaying: boolean;
  canPlay: boolean;
  canToggleMute: boolean;
  isMasterMuted: boolean;
  isAudioEffectivelyMuted: boolean;
  hasPlayableSegments: boolean;
  onTogglePlay: () => Promise<void>;
  onToggleMasterMute: () => void;
  onToggleFullscreen: () => void;
  onSeekGlobalUs: (targetGlobalUs: number) => void;
}

/**
 * Isolated bottom transport bar for Main Ranking Preview.
 *
 * Subscribes directly to `playbackClock` via `useSyncExternalStore` so 60–120Hz playhead
 * ticks re-render ONLY this compact control strip without touching `RankingPreviewPanel`
 * or the 7-layer `RankingPreviewStage` composition tree, while staying inside
 * `stageContainerRef` so native fullscreen includes the transport controls.
 */
export const PreviewTransportOverlay = memo(function PreviewTransportOverlay({
  playbackClock,
  segments,
  totalDurationUs,
  isPlaying,
  canPlay,
  canToggleMute,
  isMasterMuted,
  isAudioEffectivelyMuted,
  hasPlayableSegments,
  onTogglePlay,
  onToggleMasterMute,
  onToggleFullscreen,
  onSeekGlobalUs,
}: PreviewTransportOverlayProps) {
  const globalTimeUs = usePreviewPlaybackTimeUs(playbackClock);

  const progressPercent =
    totalDurationUs > 0
      ? Math.max(0, Math.min(100, (globalTimeUs / totalDurationUs) * 100))
      : 0;

  const boundaryTickPercents = useMemo(() => {
    if (segments.length <= 1 || totalDurationUs <= 0) {
      return [] as readonly { clipId: string; leftPercent: number }[];
    }
    return segments.slice(1).map((seg) => ({
      clipId: seg.clipId,
      leftPercent: (seg.timelineStartUs / totalDurationUs) * 100,
    }));
  }, [segments, totalDurationUs]);

  const totalTimecodeLabel = useMemo(
    () => formatTimecodeUs(totalDurationUs),
    [totalDurationUs],
  );

  return (
    <div
      data-testid="preview-transport-overlay"
      className="absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3.5 pt-4 pb-3"
    >
      <div className="flex items-center justify-between text-[var(--text-primary)]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!canPlay}
            aria-label={isPlaying ? "Pause preview" : "Play preview"}
            onClick={() => void onTogglePlay()}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={!canToggleMute}
            aria-label={isMasterMuted ? "Unmute preview audio" : "Mute preview audio"}
            aria-pressed={isAudioEffectivelyMuted}
            onClick={onToggleMasterMute}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isAudioEffectivelyMuted ? (
              <VolumeX className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            )}
          </button>
          <span
            data-testid="main-preview-timecode"
            className="font-mono-code text-[11px] text-[var(--text-secondary)]"
          >
            {formatTimecodeUs(globalTimeUs)} / {totalTimecodeLabel}
          </span>
        </div>

        <button
          type="button"
          disabled={!hasPlayableSegments}
          aria-label="Fullscreen preview"
          onClick={onToggleFullscreen}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
        >
          <Maximize className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>

      {/* Interactive Assembled Scrubber with Subtle Clip-Boundary Ticks */}
      <div className="relative mt-2 flex h-2.5 items-center">
        <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/25">
          <div
            data-testid="preview-progress-fill"
            aria-hidden="true"
            className="h-full rounded-full bg-white"
            style={{ width: `${progressPercent}%` }}
          />
          {boundaryTickPercents.map((tick) => (
            <span
              key={tick.clipId}
              aria-hidden="true"
              style={{
                left: `${tick.leftPercent}%`,
              }}
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-black/75"
            />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(1, totalDurationUs)}
          step={50_000}
          value={Math.min(globalTimeUs, Math.max(1, totalDurationUs))}
          disabled={!hasPlayableSegments}
          aria-label="Seek preview"
          onChange={(event) => onSeekGlobalUs(Number(event.target.value))}
          onKeyDown={(event) => {
            if (event.key === "Home") {
              event.preventDefault();
              onSeekGlobalUs(0);
            } else if (event.key === "End") {
              event.preventDefault();
              onSeekGlobalUs(totalDurationUs);
            }
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
      </div>
    </div>
  );
});
