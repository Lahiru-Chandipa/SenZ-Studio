import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  Info,
  ListOrdered,
  Shuffle,
} from "lucide-react";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import type { MediaAsset } from "../../lib/schemas/media";
import type { RankingClip } from "../../lib/schemas/ranking";

interface PlaybackOrderSectionProps {
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  disabled?: boolean;
  rankingClips?: readonly RankingClip[];
  assetsById?: ReadonlyMap<string, MediaAsset>;
  onCustomPlaybackOrderChange: (next: boolean) => void;
  onPlaybackModeChange: (next: "manual" | "shuffle") => void;
  onReorderPlaybackOrder?: ((orderedClipIds: readonly string[]) => void) | undefined;
}

export function PlaybackOrderSection({
  customPlaybackOrder,
  playbackMode,
  disabled = false,
  rankingClips = [],
  assetsById,
  onCustomPlaybackOrderChange,
  onPlaybackModeChange,
  onReorderPlaybackOrder,
}: PlaybackOrderSectionProps) {
  const clipsByPlaybackOrder = [...rankingClips].sort(
    (a, b) => a.playback_order - b.playback_order,
  );
  const hasClips = clipsByPlaybackOrder.length > 0;

  const handleMoveRow = (index: number, delta: -1 | 1) => {
    if (!onReorderPlaybackOrder) {
      return;
    }
    const target = index + delta;
    if (target < 0 || target >= clipsByPlaybackOrder.length) {
      return;
    }
    const ids = clipsByPlaybackOrder.map((clip) => clip.id);
    const currentId = ids[index]!;
    ids[index] = ids[target]!;
    ids[target] = currentId;
    onReorderPlaybackOrder(ids);
  };

  const handleSyncAll = () => {
    if (!onReorderPlaybackOrder || !hasClips) {
      return;
    }
    const orderedByRank = [...rankingClips]
      .sort((a, b) => a.rank_number - b.rank_number)
      .map((clip) => clip.id);
    onReorderPlaybackOrder(orderedByRank);
  };

  return (
    <section
      aria-label="Playback Order"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]">
            Playback Order
          </h2>
          <Info
            className="h-3.5 w-3.5 text-[var(--text-muted)]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Custom Playback Order
          </span>
          <ToggleSwitch
            checked={customPlaybackOrder}
            disabled={disabled}
            onChange={onCustomPlaybackOrderChange}
            ariaLabel="Toggle Custom Playback Order"
          />
        </div>
      </div>

      {/* Expanded Playback Order controls matching Screenshot 4 */}
      {customPlaybackOrder ? (
        <div className="mt-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                aria-pressed={playbackMode === "manual"}
                onClick={() => onPlaybackModeChange("manual")}
                className={[
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
                  playbackMode === "manual"
                    ? "bg-[var(--accent-primary)] font-semibold text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-input)] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                ].join(" ")}
              >
                <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                <span>Manual</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={playbackMode === "shuffle"}
                onClick={() => onPlaybackModeChange("shuffle")}
                className={[
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[11.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
                  playbackMode === "shuffle"
                    ? "bg-[var(--accent-primary)] font-semibold text-white"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-input)] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                ].join(" ")}
              >
                <Shuffle className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                <span>Shuffle</span>
              </button>
            </div>

            <button
              type="button"
              disabled={disabled || !hasClips || !onReorderPlaybackOrder}
              onClick={handleSyncAll}
              title="Sync playback order to match Video Rank 1..N"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[11.5px] font-medium text-[var(--accent-primary-bright)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>Sync All</span>
            </button>
          </div>

          {/* Green confirmation strip matching Screenshot 4 */}
          <div className="flex items-center gap-2 rounded-[8px] border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-3 py-2 text-[11.5px] font-medium text-[var(--status-success)]">
            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>
              All {clipsByPlaybackOrder.length}{" "}
              {clipsByPlaybackOrder.length === 1 ? "clip" : "clips"} in order
            </span>
          </div>

          {/* Clip order rows */}
          <div className="space-y-2">
            {clipsByPlaybackOrder.map((clip, index) => {
              const asset = clip.media_asset_id ? assetsById?.get(clip.media_asset_id) : undefined;
              const descriptor =
                clip.title_text.trim().length > 0
                  ? clip.title_text.trim()
                  : asset
                    ? asset.display_name
                    : "No media assigned";
              return (
                <div
                  key={clip.id}
                  className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[12px]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <GripVertical
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span className="font-mono-code inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[10px] font-semibold text-[var(--text-secondary)]">
                      {index + 1}
                    </span>
                    <span className="truncate text-[var(--text-primary)]">
                      #{clip.rank_number} — {descriptor}
                    </span>
                  </div>

                  {onReorderPlaybackOrder ? (
                    <div className="flex shrink-0 items-center gap-0.5 text-[var(--text-muted)]">
                      <button
                        type="button"
                        disabled={disabled || index === 0}
                        onClick={() => handleMoveRow(index, -1)}
                        aria-label={`Move playback item #${clip.rank_number} earlier`}
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ArrowUp className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={disabled || index === clipsByPlaybackOrder.length - 1}
                        onClick={() => handleMoveRow(index, 1)}
                        aria-label={`Move playback item #${clip.rank_number} later`}
                        className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ArrowDown className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
