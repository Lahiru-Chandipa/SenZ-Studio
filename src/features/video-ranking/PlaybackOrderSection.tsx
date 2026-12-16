import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, GripVertical, Info, ListOrdered, Shuffle } from "lucide-react";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import {
  createRandomShuffledClipOrder,
  formatGeneratedRankClipLabel,
} from "../../lib/composition/rankingComposition";
import type { MediaAsset } from "../../lib/schemas/media";
import type { RankingClip } from "../../lib/schemas/ranking";

export interface PlaybackOrderSectionProps {
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  disabled?: boolean;
  rankingClips?: readonly RankingClip[];
  assetsById?: ReadonlyMap<string, MediaAsset>;
  onCustomPlaybackOrderChange: (next: boolean) => void;
  onPlaybackModeChange: (next: "manual" | "shuffle") => void;
  onReorderPlaybackOrder?: ((orderedClipIds: readonly string[]) => void) | undefined;
}

interface DragReorderState {
  draggingId: string;
  startIndex: number;
  overIndex: number;
}

function reorderIds(ids: readonly string[], fromIndex: number, toIndex: number): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ids.length ||
    toIndex >= ids.length ||
    fromIndex === toIndex
  ) {
    return [...ids];
  }
  const next = [...ids];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

function arePlaybackOrderClipsEqual(
  prevClips: readonly RankingClip[] | undefined,
  nextClips: readonly RankingClip[] | undefined,
): boolean {
  const prev = prevClips ?? [];
  const next = nextClips ?? [];
  if (prev === next) {
    return true;
  }
  if (prev.length !== next.length) {
    return false;
  }
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]!;
    const b = next[i]!;
    if (
      a.id !== b.id ||
      a.rank_number !== b.rank_number ||
      a.playback_order !== b.playback_order ||
      a.media_asset_id !== b.media_asset_id
    ) {
      return false;
    }
  }
  return true;
}

function arePlaybackOrderPropsEqual(
  prev: PlaybackOrderSectionProps,
  next: PlaybackOrderSectionProps,
): boolean {
  return (
    prev.customPlaybackOrder === next.customPlaybackOrder &&
    prev.playbackMode === next.playbackMode &&
    prev.disabled === next.disabled &&
    prev.assetsById === next.assetsById &&
    prev.onCustomPlaybackOrderChange === next.onCustomPlaybackOrderChange &&
    prev.onPlaybackModeChange === next.onPlaybackModeChange &&
    prev.onReorderPlaybackOrder === next.onReorderPlaybackOrder &&
    arePlaybackOrderClipsEqual(prev.rankingClips, next.rankingClips)
  );
}

/**
 * Global Section 3 — Playback Order.
 *
 * Semantics:
 * - `customPlaybackOrder === false`: Main Preview plays in canonical rank order (`1..N`)
 *   without discarding the previously persisted custom `playback_order` sequence.
 * - `customPlaybackOrder === true` + `manual`: Drag-and-drop or Arrow keys reorder `playback_order`
 *   while preserving permanent `rank_number` identities and clip labels.
 * - `customPlaybackOrder === true` + `shuffle`: Generates a crypto-random distinct permutation
 *   persisted to `playback_order` (`updateRankNumbers = false`) without mutating permanent ranks.
 * - `Sync All`: Aligns `playback_order` back to canonical rank order (`1..N`) without altering
 *   permanent rank numbers, media assignments, or clip labels.
 */
export const PlaybackOrderSection = memo(function PlaybackOrderSection({
  customPlaybackOrder,
  playbackMode,
  disabled = false,
  rankingClips = [],
  assetsById,
  onCustomPlaybackOrderChange,
  onPlaybackModeChange,
  onReorderPlaybackOrder,
}: PlaybackOrderSectionProps) {
  const clipsByPlaybackOrder = useMemo(
    () =>
      [...rankingClips].sort(
        (a, b) => a.playback_order - b.playback_order || a.rank_number - b.rank_number,
      ),
    [rankingClips],
  );
  const hasClips = clipsByPlaybackOrder.length > 0;
  const canReorder = Boolean(onReorderPlaybackOrder) && !disabled && clipsByPlaybackOrder.length > 1;

  const [helpOpen, setHelpOpen] = useState(false);
  const [dragState, setDragState] = useState<DragReorderState | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const stopActiveDrag = useCallback(() => {
    if (dragCleanupRef.current) {
      dragCleanupRef.current();
      dragCleanupRef.current = null;
    }
    setDragState(null);
  }, []);

  useEffect(() => {
    return () => {
      stopActiveDrag();
    };
  }, [stopActiveDrag]);

  const handleShuffleClick = () => {
    onPlaybackModeChange("shuffle");
    if (!onReorderPlaybackOrder || clipsByPlaybackOrder.length < 2) {
      return;
    }
    const currentIds = clipsByPlaybackOrder.map((clip) => clip.id);
    const shuffledIds = createRandomShuffledClipOrder(currentIds, currentIds);
    onReorderPlaybackOrder(shuffledIds);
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

  const handleRowPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
    clipId: string,
    startIndex: number,
  ) => {
    if (event.button !== 0 || !canReorder || !onReorderPlaybackOrder) {
      return;
    }
    event.preventDefault();
    stopActiveDrag();

    const orderedIdsSnapshot = clipsByPlaybackOrder.map((clip) => clip.id);
    let currentOverIndex = startIndex;
    let dragActivated = false;
    const startClientY = event.clientY;

    const computeTargetIndex = (clientY: number): number => {
      let target = orderedIdsSnapshot.length - 1;
      for (let i = 0; i < orderedIdsSnapshot.length; i += 1) {
        const id = orderedIdsSnapshot[i]!;
        const node = rowRefs.current.get(id);
        if (!node) {
          continue;
        }
        const rect = node.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        if (clientY < midpoint) {
          target = i;
          break;
        }
      }
      return Math.max(0, Math.min(orderedIdsSnapshot.length - 1, target));
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      const nextOver = computeTargetIndex(moveEvent.clientY);
      if (
        !dragActivated &&
        (Math.abs(moveEvent.clientY - startClientY) >= 4 || nextOver !== startIndex)
      ) {
        dragActivated = true;
      }
      if (dragActivated) {
        currentOverIndex = nextOver;
        setDragState({ draggingId: clipId, startIndex, overIndex: nextOver });
      }
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      const finalOver = dragActivated ? computeTargetIndex(upEvent.clientY) : currentOverIndex;
      stopActiveDrag();
      if (finalOver !== startIndex) {
        const nextIds = reorderIds(orderedIdsSnapshot, startIndex, finalOver);
        onReorderPlaybackOrder(nextIds);
      }
    };

    const handlePointerCancel = () => {
      stopActiveDrag();
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);

    dragCleanupRef.current = () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  };

  const handleRowKeyDown = (
    event: React.KeyboardEvent<HTMLDivElement>,
    clipId: string,
    index: number,
  ) => {
    if (!canReorder || !onReorderPlaybackOrder) {
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
      return;
    }
    const target = event.key === "ArrowUp" ? index - 1 : index + 1;
    if (target < 0 || target >= clipsByPlaybackOrder.length) {
      return;
    }
    event.preventDefault();
    const ids = clipsByPlaybackOrder.map((clip) => clip.id);
    const nextIds = reorderIds(ids, index, target);
    onReorderPlaybackOrder(nextIds);
    requestAnimationFrame(() => {
      rowRefs.current.get(clipId)?.focus();
    });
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
          <button
            type="button"
            aria-label="Playback order help"
            aria-expanded={helpOpen}
            title="Controls assembled preview playback sequence without changing permanent ranking numbers"
            onClick={() => setHelpOpen((prev) => !prev)}
            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]"
          >
            <Info className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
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

      {/* Collapsible Help Explanation */}
      {helpOpen ? (
        <div
          role="note"
          data-testid="playback-order-help-note"
          className="mt-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[10.5px] leading-4 text-[var(--text-secondary)]"
        >
          Changing playback order controls the sequence clips play in Preview without changing
          permanent ranking numbers (<span className="font-mono-code text-[var(--text-primary)]">1..N</span>) or clip labels. Turning off{" "}
          <span className="font-medium text-[var(--text-primary)]">Custom Playback Order</span>{" "}
          plays in default rank order while preserving your saved custom sequence.{" "}
          <span className="font-medium text-[var(--text-primary)]">Sync All</span> aligns custom
          playback positions back to Video Rank 1..N.
        </div>
      ) : null}

      {/* Expanded Custom Playback Order Controls vs Default Rank Order Summary */}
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
                onClick={handleShuffleClick}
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
              title="Reset playback sequence to match Video Rank 1..N without changing clip labels or ranks"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[11.5px] font-medium text-[var(--accent-primary-bright)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>Sync All</span>
            </button>
          </div>

          {/* Ordering Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-3 py-2 text-[11.5px] font-medium text-[var(--status-success)]">
            <div className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>
                All {clipsByPlaybackOrder.length}{" "}
                {clipsByPlaybackOrder.length === 1 ? "clip" : "clips"} in order
              </span>
              <span className="rounded-full border border-[var(--status-success-border)] bg-black/20 px-1.5 py-0.5 text-[9.5px] uppercase tracking-wide">
                {playbackMode === "shuffle" ? "Shuffled" : "Manual"}
              </span>
            </div>
            {canReorder ? (
              <span className="text-[10.5px] font-normal text-[var(--status-success)]/85">
                Drag or use Arrow keys to reorder
              </span>
            ) : null}
          </div>

          {/* Draggable + Keyboard-Accessible Clip Sequence Rows */}
          <div role="list" aria-label="Playback order items" className="space-y-2">
            {clipsByPlaybackOrder.map((clip, index) => {
              const generatedLabel = formatGeneratedRankClipLabel(clip.rank_number);
              const assignedAsset =
                clip.media_asset_id && assetsById
                  ? (assetsById.get(clip.media_asset_id) ?? null)
                  : null;
              const isDragging = dragState?.draggingId === clip.id;
              const isDropTarget =
                dragState !== null &&
                dragState.draggingId !== clip.id &&
                dragState.overIndex === index;

              return (
                <div
                  key={clip.id}
                  ref={(node) => {
                    if (node) {
                      rowRefs.current.set(clip.id, node);
                    } else {
                      rowRefs.current.delete(clip.id);
                    }
                  }}
                  role="listitem"
                  tabIndex={canReorder ? 0 : undefined}
                  data-testid={`playback-order-item-${clip.id}`}
                  data-rank-number={clip.rank_number}
                  data-playback-position={index + 1}
                  aria-label={`Playback position ${index + 1}: ${generatedLabel}. Drag or press Up and Down arrow keys to reorder.`}
                  onPointerDown={(event) => handleRowPointerDown(event, clip.id, index)}
                  onKeyDown={(event) => handleRowKeyDown(event, clip.id, index)}
                  onDragStart={(event) => event.preventDefault()}
                  className={[
                    "flex items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-[12px] select-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]",
                    canReorder
                      ? isDragging
                        ? "cursor-grabbing border-[var(--accent-primary-bright)] bg-[var(--bg-elevated)] opacity-80 shadow-md"
                        : isDropTarget
                          ? "cursor-grab border-[var(--accent-primary-bright)] bg-[var(--accent-primary-subtle)]"
                          : "cursor-grab border-[var(--border-subtle)] bg-[var(--bg-input)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]/45"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)]",
                  ].join(" ")}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <GripVertical
                      className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span
                      data-testid={`playback-position-badge-${clip.id}`}
                      className="font-mono-code inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[10px] font-semibold text-[var(--text-secondary)]"
                    >
                      {index + 1}
                    </span>
                    <span
                      data-testid={`playback-order-label-${clip.id}`}
                      className="truncate whitespace-nowrap text-[var(--text-primary)]"
                    >
                      {generatedLabel}
                    </span>
                  </div>

                  {assetsById ? (
                    <span
                      className={[
                        "max-w-[160px] shrink-0 truncate rounded-full border px-2 py-0.5 text-[10px]",
                        assignedAsset
                          ? assignedAsset.is_missing
                            ? "border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)] text-[var(--track-ranking)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-secondary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-muted)]",
                      ].join(" ")}
                    >
                      {assignedAsset
                        ? assignedAsset.is_missing
                          ? "Missing file"
                          : assignedAsset.display_name
                        : "Empty slot"}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div
          data-testid="playback-order-default-notice"
          className="mt-3 flex items-center justify-between gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)]"
        >
          <span>
            Playing in default rank order (1 → {Math.max(1, rankingClips.length)}). Saved custom
            order is preserved.
          </span>
          <span className="font-mono-code shrink-0 text-[10px] text-[var(--text-muted)]">
            Rank 1..{Math.max(1, rankingClips.length)}
          </span>
        </div>
      )}
    </section>
  );
}, arePlaybackOrderPropsEqual);
