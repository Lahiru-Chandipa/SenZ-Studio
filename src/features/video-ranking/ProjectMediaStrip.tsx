import { memo, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Film,
  FolderPlus,
  Image,
  Link2,
  Loader2,
  Music,
  Trash2,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { formatMediaAssetSummary, type MediaAsset } from "../../lib/schemas/media";
import type { RankingClip } from "../../lib/schemas/ranking";
import { useDraftRankingStore } from "../../stores/draftRankingStore";
import { useProjectStore } from "../../stores/projectStore";

interface ProjectMediaStripProps {
  projectName: string | null;
  isTemporarySession?: boolean;
  assets: readonly MediaAsset[];
  rankingClips?: readonly RankingClip[];
}

function AssetKindIcon({ kind }: { kind: MediaAsset["kind"] }) {
  if (kind === "video") {
    return (
      <Film
        className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary-bright)]"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  if (kind === "image") {
    return (
      <Image
        className="h-3.5 w-3.5 shrink-0 text-[var(--track-ranking)]"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  return (
    <Music
      className="h-3.5 w-3.5 shrink-0 text-[var(--track-audio)]"
      strokeWidth={1.7}
      aria-hidden="true"
    />
  );
}

type PendingDeleteAction =
  | { kind: "single"; asset: MediaAsset }
  | { kind: "all" }
  | null;

function formatRankList(rankNumbers: readonly number[]): string {
  return rankNumbers.map((n) => `Video Rank ${n}`).join(", ");
}

function areSlotMediaAssignmentsEqual(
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
      a.media_asset_id !== b.media_asset_id
    ) {
      return false;
    }
  }
  return true;
}

function areProjectMediaStripPropsEqual(
  prev: ProjectMediaStripProps,
  next: ProjectMediaStripProps,
): boolean {
  return (
    prev.projectName === next.projectName &&
    prev.isTemporarySession === next.isTemporarySession &&
    prev.assets === next.assets &&
    areSlotMediaAssignmentsEqual(prev.rankingClips, next.rankingClips)
  );
}

export const ProjectMediaStrip = memo(function ProjectMediaStrip({
  projectName,
  isTemporarySession = false,
  assets,
  rankingClips = [],
}: ProjectMediaStripProps) {
  const isImportingMedia = useProjectStore((s) => s.isImportingMedia);
  const isMutating = useProjectStore((s) => s.isMutating);
  const importLocalMedia = useProjectStore((s) => s.importLocalMedia);
  const relinkProjectMedia = useProjectStore((s) => s.relinkProjectMedia);
  const removeProjectMediaAsset = useProjectStore((s) => s.removeProjectMediaAsset);
  const removeAllProjectMediaAssets = useProjectStore((s) => s.removeAllProjectMediaAssets);
  const registerValidatedMedia = useDraftRankingStore((s) => s.registerValidatedMedia);
  const removeDraftMediaAsset = useDraftRankingStore((s) => s.removeMediaAsset);
  const removeAllDraftMediaAssets = useDraftRankingStore((s) => s.removeAllMediaAssets);
  const [relinkingId, setRelinkingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [isRemovingAll, setIsRemovingAll] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteAction>(null);

  const missingCount = assets.filter((a) => a.is_missing).length;
  // Compact & collapsed by default when healthy; auto-expanded if missing media needs attention
  const [expanded, setExpanded] = useState<boolean>(() => missingCount > 0);

  useEffect(() => {
    if (missingCount > 0) {
      setExpanded(true);
    }
  }, [missingCount]);

  const { usageCountByAssetId, rankNumbersByAssetId, allAssignedRankNumbers } = useMemo(() => {
    const usage = new Map<string, number>();
    const ranksByAsset = new Map<string, number[]>();
    const assignedRanks: number[] = [];
    for (const clip of rankingClips) {
      if (clip.media_asset_id) {
        usage.set(clip.media_asset_id, (usage.get(clip.media_asset_id) ?? 0) + 1);
        const list = ranksByAsset.get(clip.media_asset_id) ?? [];
        list.push(clip.rank_number);
        ranksByAsset.set(clip.media_asset_id, list);
        assignedRanks.push(clip.rank_number);
      }
    }
    assignedRanks.sort((a, b) => a - b);
    return {
      usageCountByAssetId: usage,
      rankNumbersByAssetId: ranksByAsset,
      allAssignedRankNumbers: assignedRanks,
    };
  }, [rankingClips]);

  const controlsBusy = isImportingMedia || isMutating || isRemovingAll || removingId !== null;

  const handleConfirmDelete = async () => {
    if (!pendingDelete) {
      return;
    }

    if (pendingDelete.kind === "single") {
      const target = pendingDelete.asset;
      setRemovingId(target.id);
      try {
        if (isTemporarySession) {
          removeDraftMediaAsset(target.id);
        } else {
          await removeProjectMediaAsset(target.id, true);
        }
      } finally {
        setRemovingId(null);
        setPendingDelete(null);
      }
      return;
    }

    setIsRemovingAll(true);
    try {
      if (isTemporarySession) {
        removeAllDraftMediaAssets();
      } else {
        await removeAllProjectMediaAssets(true);
      }
    } finally {
      setIsRemovingAll(false);
      setPendingDelete(null);
    }
  };

  const handleImportMedia = async () => {
    const outcome = await importLocalMedia({
      multiple: true,
      allowed_kinds: ["video", "image", "audio"],
    });
    if (outcome.mode === "temporary") {
      for (const validated of outcome.accepted) {
        registerValidatedMedia(validated);
      }
    }
  };

  const handleRelink = async (asset: MediaAsset) => {
    setRelinkingId(asset.id);
    try {
      await relinkProjectMedia(asset.id);
    } finally {
      setRelinkingId(null);
    }
  };

  return (
    <section
      aria-label="Project Media Assets"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label="Toggle Project Media"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-[6px] py-0.5 pr-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
        >
          {expanded ? (
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          )}
          <h2 className="text-[12px] leading-4 font-semibold text-[var(--text-primary)]">
            Project Media
          </h2>
          {isTemporarySession ? <Badge tone="ranking">Temporary Draft</Badge> : null}
          <Badge tone="neutral">
            <span className="tabular-nums">{assets.length}</span>{" "}
            {assets.length === 1 ? "Asset" : "Assets"}
          </Badge>
          {missingCount > 0 ? (
            <Badge tone="ranking">
              <span className="tabular-nums">{missingCount}</span> Missing
            </Badge>
          ) : null}
          {!expanded && assets.length > 0 ? (
            <span className="hidden truncate text-[11px] text-[var(--text-muted)] sm:inline">
              · Ready to assign in any ranking slot
            </span>
          ) : null}
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={controlsBusy}
            onClick={() => void handleImportMedia()}
            leadingIcon={
              isImportingMedia ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
              ) : (
                <FolderPlus className="h-3.5 w-3.5" strokeWidth={1.7} />
              )
            }
          >
            {isImportingMedia ? "Importing..." : "Import Media"}
          </Button>

          <Button
            variant="secondary"
            size="sm"
            disabled={controlsBusy || assets.length === 0}
            aria-label="Delete all Project Media assets"
            title={
              assets.length === 0
                ? "No Project Media assets to remove"
                : "Remove all assets from Project Media (original files on disk are kept)"
            }
            onClick={() => setPendingDelete({ kind: "all" })}
            leadingIcon={
              isRemovingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
              ) : (
                <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" strokeWidth={1.7} />
              )
            }
          >
            {isRemovingAll ? "Removing..." : "Delete All"}
          </Button>
        </div>
      </div>

      {expanded ? (
        assets.length === 0 ? (
          <p className="mt-2.5 rounded-[8px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
            {isTemporarySession ? (
              <>
                No media added to this temporary draft yet. Click <strong>Import Media</strong> here
                or <strong>Browse Files</strong> inside any ranking slot—your media references will
                be saved when you click <strong>Save as Draft</strong>.
              </>
            ) : (
              <>
                No media saved to{" "}
                <strong className="text-[var(--text-primary)]">{projectName}</strong> yet. Click{" "}
                <strong>Import Media</strong> here or <strong>Browse Files</strong> inside any
                ranking slot to save local videos, images, or audio to this project.
              </>
            )}
          </p>
        ) : (
          <ul className="mt-2.5 max-h-[196px] space-y-1.5 overflow-y-auto pr-0.5">
            {assets.map((asset) => {
              const isRelinking = relinkingId === asset.id;
              const usedInSlots = usageCountByAssetId.get(asset.id) ?? 0;
              return (
                <li
                  key={asset.id}
                  className={[
                    "flex flex-wrap items-center justify-between gap-2 rounded-[8px] border px-2.5 py-1.5",
                    asset.is_missing
                      ? "border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)]",
                  ].join(" ")}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {asset.is_missing ? (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-[var(--track-ranking)]"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <AssetKindIcon kind={asset.kind} />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                          {asset.display_name}
                        </span>
                        {asset.is_missing ? <Badge tone="ranking">Missing File</Badge> : null}
                        {usedInSlots > 0 ? (
                          <Badge tone="primary">
                            Used in <span className="tabular-nums">{usedInSlots}</span>{" "}
                            {usedInSlots === 1 ? "slot" : "slots"}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="font-mono-code truncate text-[10px] text-[var(--text-secondary)]">
                        {formatMediaAssetSummary(asset)}
                        {asset.is_missing
                          ? " · Source file moved or deleted"
                          : isTemporarySession
                            ? " · Temporary draft · Click Save as Draft to persist"
                            : " · Saved in project.db · SHA-256 verified"}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!isTemporarySession && asset.is_missing ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isRelinking || controlsBusy}
                        onClick={() => void handleRelink(asset)}
                        leadingIcon={
                          isRelinking ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                          ) : (
                            <Link2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                          )
                        }
                      >
                        {isRelinking ? "Verifying..." : "Relink"}
                      </Button>
                    ) : null}

                    <button
                      type="button"
                      disabled={controlsBusy}
                      aria-label={`Remove ${asset.display_name} from Project Media`}
                      title="Remove from Project Media (keeps original file on your Mac)"
                      onClick={() => setPendingDelete({ kind: "single", asset })}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--status-danger)]/35 hover:bg-[var(--status-danger)]/10 hover:text-[var(--status-danger)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {removingId === asset.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} aria-hidden="true" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {pendingDelete ? (
        <ConfirmDialog
          open={true}
          busy={removingId !== null || isRemovingAll}
          title={
            pendingDelete.kind === "single"
              ? `Remove "${pendingDelete.asset.display_name}"?`
              : `Remove all ${assets.length} Project Media ${assets.length === 1 ? "asset" : "assets"}?`
          }
          description={
            pendingDelete.kind === "single"
              ? `This removes "${pendingDelete.asset.display_name}" from ${isTemporarySession ? "this temporary draft's" : "this project's"} media library.`
              : `This removes every asset from ${isTemporarySession ? "this temporary draft's" : "this project's"} media library.`
          }
          impactNote={(() => {
            if (pendingDelete.kind === "single") {
              const ranks = [...(rankNumbersByAssetId.get(pendingDelete.asset.id) ?? [])].sort(
                (a, b) => a - b,
              );
              if (ranks.length === 0) {
                return null;
              }
              return `Currently assigned to ${formatRankList(ranks)}. Confirming will clear ${ranks.length === 1 ? "that slot's" : "those slots'"} media assignment and reset trim bounds to 0.0s–0.0s.`;
            }
            if (allAssignedRankNumbers.length === 0) {
              return null;
            }
            return `${allAssignedRankNumbers.length} assigned ${allAssignedRankNumbers.length === 1 ? "slot" : "slots"} (${formatRankList(allAssignedRankNumbers)}) will be unassigned and have trim bounds reset to 0.0s–0.0s.`;
          })()}
          safetyNote="Original media files stored on your Mac will NOT be deleted or modified."
          confirmLabel={
            pendingDelete.kind === "single"
              ? removingId !== null
                ? "Removing..."
                : "Remove Asset"
              : isRemovingAll
                ? "Removing All..."
                : "Delete All Assets"
          }
          onConfirm={() => void handleConfirmDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      ) : null}
    </section>
  );
}, areProjectMediaStripPropsEqual);
