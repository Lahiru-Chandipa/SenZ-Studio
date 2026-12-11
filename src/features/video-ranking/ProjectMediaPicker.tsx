import { AlertTriangle, Check, Film, Image, Music, X } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { formatMediaAssetSummary, type MediaAsset } from "../../lib/schemas/media";

interface ProjectMediaPickerProps {
  rankNumber: number;
  assets: readonly MediaAsset[];
  selectedAssetId: string | null;
  busy?: boolean;
  onSelect: (assetId: string) => void;
  onClose: () => void;
}

function PickerKindIcon({ kind }: { kind: MediaAsset["kind"] }) {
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

export function ProjectMediaPicker({
  rankNumber,
  assets,
  selectedAssetId,
  busy = false,
  onSelect,
  onClose,
}: ProjectMediaPickerProps) {
  return (
    <div
      role="region"
      aria-label={`Project Media picker for Video Rank ${rankNumber}`}
      className="mt-2 rounded-[8px] border border-[var(--accent-primary-border)] bg-[var(--bg-elevated)] p-2.5"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--text-primary)]">
          Choose from Project Media ({assets.length})
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close Project Media picker for Video Rank ${rankNumber}`}
          className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
        </button>
      </div>

      {assets.length === 0 ? (
        <p className="rounded-[6px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
          No assets in Project Media yet. Use <strong>Browse Files</strong> here or{" "}
          <strong>Import Media</strong> at the top to add files to this project.
        </p>
      ) : (
        <ul className="max-h-[168px] space-y-1.5 overflow-y-auto pr-0.5">
          {assets.map((asset) => {
            const isSelected = asset.id === selectedAssetId;
            return (
              <li
                key={asset.id}
                className={[
                  "flex items-center justify-between gap-2 rounded-[7px] border px-2.5 py-1.5",
                  isSelected
                    ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)]"
                    : asset.is_missing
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
                    <PickerKindIcon kind={asset.kind} />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                        {asset.display_name}
                      </span>
                      {asset.is_missing ? <Badge tone="ranking">Missing File</Badge> : null}
                    </div>
                    <p className="font-mono-code truncate text-[10px] text-[var(--text-secondary)]">
                      {formatMediaAssetSummary(asset)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSelect(asset.id)}
                  aria-label={`Assign ${asset.display_name} to Video Rank ${rankNumber}`}
                  className={[
                    "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-60",
                    isSelected
                      ? "border border-[var(--accent-primary-border)] bg-[var(--accent-primary)] text-white"
                      : "border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]",
                  ].join(" ")}
                >
                  {isSelected ? (
                    <>
                      <Check className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                      <span>Assigned</span>
                    </>
                  ) : (
                    <span>Select</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
