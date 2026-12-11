import { useState } from "react";
import { AlertTriangle, Film, FolderPlus, Image, Link2, Loader2, Music } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { formatMediaAssetSummary, type MediaAsset } from "../../lib/schemas/media";
import { useProjectStore } from "../../stores/projectStore";

interface ProjectMediaStripProps {
  projectName: string;
  assets: readonly MediaAsset[];
}

function AssetKindIcon({ kind }: { kind: MediaAsset["kind"] }) {
  if (kind === "video") {
    return (
      <Film
        className="h-3.5 w-3.5 text-[var(--accent-primary-bright)]"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  if (kind === "image") {
    return (
      <Image
        className="h-3.5 w-3.5 text-[var(--track-ranking)]"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  return (
    <Music
      className="h-3.5 w-3.5 text-[var(--track-audio)]"
      strokeWidth={1.7}
      aria-hidden="true"
    />
  );
}

export function ProjectMediaStrip({ projectName, assets }: ProjectMediaStripProps) {
  const isImportingMedia = useProjectStore((s) => s.isImportingMedia);
  const importLocalMedia = useProjectStore((s) => s.importLocalMedia);
  const relinkProjectMedia = useProjectStore((s) => s.relinkProjectMedia);
  const [relinkingId, setRelinkingId] = useState<string | null>(null);

  const missingCount = assets.filter((a) => a.is_missing).length;

  const handleImportMedia = async () => {
    await importLocalMedia({
      multiple: true,
      allowed_kinds: ["video", "image", "audio"],
    });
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
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]">
            Project Media
          </h2>
          <Badge tone="neutral">
            <span className="tabular-nums">{assets.length}</span>{" "}
            {assets.length === 1 ? "Asset" : "Assets"}
          </Badge>
          {missingCount > 0 ? (
            <Badge tone="ranking">
              <span className="tabular-nums">{missingCount}</span> Missing
            </Badge>
          ) : null}
        </div>

        <Button
          variant="secondary"
          size="sm"
          disabled={isImportingMedia}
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
      </div>

      {assets.length === 0 ? (
        <p className="mt-2.5 rounded-[8px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5 text-[11.5px] text-[var(--text-secondary)]">
          No media saved to <strong className="text-[var(--text-primary)]">{projectName}</strong>{" "}
          yet. Click <strong>Import Media</strong> or <strong>Browse Files</strong> below to save
          local videos, images, or audio to this project.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {assets.map((asset) => {
            const isRelinking = relinkingId === asset.id;
            return (
              <li
                key={asset.id}
                className={[
                  "flex flex-wrap items-center justify-between gap-2.5 rounded-[8px] border px-3 py-2",
                  asset.is_missing
                    ? "border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-input)]",
                ].join(" ")}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {asset.is_missing ? (
                    <AlertTriangle
                      className="h-4 w-4 shrink-0 text-[var(--track-ranking)]"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    <AssetKindIcon kind={asset.kind} />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                        {asset.display_name}
                      </span>
                      {asset.is_missing ? <Badge tone="ranking">Missing File</Badge> : null}
                    </div>
                    <p className="font-mono-code truncate text-[10px] text-[var(--text-secondary)]">
                      {formatMediaAssetSummary(asset)}
                      {asset.is_missing
                        ? " · Source file moved or deleted"
                        : " · Saved in project.db · SHA-256 verified"}
                    </p>
                  </div>
                </div>

                {asset.is_missing ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isRelinking}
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
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
