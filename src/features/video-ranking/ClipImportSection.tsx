import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  Globe,
  Library,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import {
  formatMediaAssetSummary,
  formatProbedMetadataSummary,
  type MediaAsset,
  type ValidatedLocalMedia,
} from "../../lib/schemas/media";
import { useDraftRankingStore } from "../../stores/draftRankingStore";
import { useProjectStore } from "../../stores/projectStore";
import { ProjectMediaPicker } from "./ProjectMediaPicker";
import {
  IDLE_IMPORT_JOB_STATE,
  classifyMediaUrl,
  type ImportJobUiState,
} from "./mediaImportTypes";

interface LocalImportFeedbackError {
  code: string;
  message: string;
}

export interface ClipSelectedMedia {
  display_name: string;
  summary: string;
  duration_us: number | null;
  status_label: string;
  is_temporary: boolean;
  persisted_asset?: MediaAsset;
  validated_local?: ValidatedLocalMedia;
  deduplicated?: boolean;
}

interface ClipImportSectionProps {
  rankNumber: number;
  /** Ranking slot ID (either persisted project slot ID or temporary draft slot ID) */
  clipId?: string | null;
  /** True when editing in an unsaved project-less temporary draft session */
  isTemporarySession?: boolean;
  /** Media asset currently assigned to this slot */
  assignedAsset?: MediaAsset | null;
  /** All media assets available in the current session/project for zero-Finder reuse */
  projectAssets?: readonly MediaAsset[];
  /** Prepared hook point for Stage 5 Rust ImportJob progress events */
  importJob?: ImportJobUiState;
  onCancelImport?: () => void;
  /** Standalone fallback callback when no store-backed clip is provided */
  selectedMedia?: ClipSelectedMedia | null;
  onMediaSelected?: (media: ClipSelectedMedia | null) => void;
}

export function ClipImportSection({
  rankNumber,
  clipId = null,
  isTemporarySession = false,
  assignedAsset = null,
  projectAssets = [],
  importJob = IDLE_IMPORT_JOB_STATE,
  onCancelImport,
  selectedMedia = null,
  onMediaSelected,
}: ClipImportSectionProps) {
  const activeProjectId = useProjectStore((s) => s.activeProject?.config.id ?? null);
  const activeProjectName = useProjectStore((s) => s.activeProject?.config.name ?? null);
  const isImportingMedia = useProjectStore((s) => s.isImportingMedia);
  const isSlotBusy = useProjectStore((s) =>
    !isTemporarySession && clipId ? Boolean(s.mutatingSlotIds[clipId]) : false,
  );
  const importLocalMedia = useProjectStore((s) => s.importLocalMedia);
  const assignMediaToSlot = useProjectStore((s) => s.assignMediaToSlot);
  const importAndAssignMediaToSlot = useProjectStore((s) => s.importAndAssignMediaToSlot);
  const relinkProjectMedia = useProjectStore((s) => s.relinkProjectMedia);

  const registerDraftMedia = useDraftRankingStore((s) => s.registerValidatedMedia);
  const assignDraftMediaToSlot = useDraftRankingStore((s) => s.assignMediaToSlot);

  const [urlInput, setUrlInput] = useState("");
  const [isPickingLocal, setIsPickingLocal] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isRelinking, setIsRelinking] = useState(false);
  const [localError, setLocalError] = useState<LocalImportFeedbackError | null>(null);
  const [lastDeduplicated, setLastDeduplicated] = useState(false);
  const classification = useMemo(() => classifyMediaUrl(urlInput), [urlInput]);

  const isPersistedSlot = Boolean(!isTemporarySession && activeProjectId && clipId);
  const isTemporarySlot = Boolean(isTemporarySession && clipId);
  const hasSlotBacking = isPersistedSlot || isTemporarySlot;
  const isJobActive =
    importJob.phase === "queued" ||
    importJob.phase === "validating" ||
    importJob.phase === "downloading" ||
    importJob.phase === "verifying" ||
    importJob.phase === "probing";

  const providerBadgeLabel = useMemo(() => {
    if (classification.status === "blocked_protocol_or_host") {
      return "Blocked URL";
    }
    if (classification.provider) {
      return classification.provider.displayName;
    }
    return "HTTPS Direct Media";
  }, [classification]);

  const handleSelectProjectMedia = async (assetId: string) => {
    if (!clipId) {
      return;
    }
    setLocalError(null);
    setLastDeduplicated(false);

    if (isTemporarySlot) {
      assignDraftMediaToSlot(clipId, assetId);
      setIsPickerOpen(false);
      return;
    }

    const updated = await assignMediaToSlot(clipId, assetId);
    if (!updated) {
      const latestErr = useProjectStore.getState().error;
      if (latestErr) {
        setLocalError({ code: latestErr.code, message: latestErr.message });
      }
      return;
    }
    setIsPickerOpen(false);
  };

  const handleRemoveFromSlot = async () => {
    if (!clipId) {
      onMediaSelected?.(null);
      return;
    }
    setLocalError(null);
    setLastDeduplicated(false);

    if (isTemporarySlot) {
      assignDraftMediaToSlot(clipId, null);
      return;
    }

    const updated = await assignMediaToSlot(clipId, null);
    if (!updated) {
      const latestErr = useProjectStore.getState().error;
      if (latestErr) {
        setLocalError({ code: latestErr.code, message: latestErr.message });
      }
    }
  };

  const handleRelinkAssigned = async () => {
    if (!assignedAsset || isTemporarySession) {
      return;
    }
    setIsRelinking(true);
    setLocalError(null);
    try {
      const relinked = await relinkProjectMedia(assignedAsset.id);
      if (!relinked) {
        const latestErr = useProjectStore.getState().error;
        if (latestErr) {
          setLocalError({ code: latestErr.code, message: latestErr.message });
        }
      }
    } finally {
      setIsRelinking(false);
    }
  };

  const handleBrowseLocalFiles = async () => {
    setIsPickingLocal(true);
    setLocalError(null);
    setLastDeduplicated(false);
    try {
      // 1. Active persisted project slot -> import & assign directly to project.db
      if (isPersistedSlot && clipId) {
        const outcome = await importAndAssignMediaToSlot(clipId, ["video", "image", "audio"]);
        if (outcome.mode === "cancelled") {
          return;
        }
        if (outcome.mode === "error") {
          setLocalError({
            code: outcome.error.code,
            message: outcome.error.message,
          });
          return;
        }

        const firstImported = outcome.imported[0];
        if (firstImported) {
          setLastDeduplicated(firstImported.deduplicated);
          setIsPickerOpen(false);
        }

        const firstRejected = outcome.rejected[0];
        if (firstRejected) {
          setLocalError({
            code: firstRejected.code,
            message: firstRejected.message,
          });
        }
        return;
      }

      // 2. Temporary draft slot OR standalone card -> validate + probe locally via Rust
      const outcome = await importLocalMedia({
        multiple: false,
        allowed_kinds: ["video", "image", "audio"],
      });

      if (outcome.mode === "cancelled") {
        return;
      }

      if (outcome.mode === "error") {
        setLocalError({
          code: outcome.error.code,
          message: outcome.error.message,
        });
        return;
      }

      if (outcome.mode === "persisted") {
        const firstImported = outcome.imported[0];
        if (firstImported) {
          onMediaSelected?.({
            display_name: firstImported.asset.display_name,
            summary: formatMediaAssetSummary(firstImported.asset),
            duration_us: firstImported.asset.duration_us,
            is_temporary: false,
            status_label: firstImported.deduplicated
              ? `Already in "${outcome.projectName}" · Reused existing Project Media asset (SHA-256 matched)`
              : `Saved to "${outcome.projectName}" (Project Media) · SHA-256 & FFprobe verified`,
            persisted_asset: firstImported.asset,
            deduplicated: firstImported.deduplicated,
          });
        }

        const firstRejected = outcome.rejected[0];
        if (firstRejected) {
          setLocalError({
            code: firstRejected.code,
            message: firstRejected.message,
          });
        }
        return;
      }

      // Temporary validated/probed local file
      const firstAccepted = outcome.accepted[0];
      if (firstAccepted) {
        if (isTemporarySlot && clipId) {
          const { asset, deduplicated } = registerDraftMedia(firstAccepted);
          assignDraftMediaToSlot(clipId, asset.id);
          setLastDeduplicated(deduplicated);
          setIsPickerOpen(false);
        } else {
          onMediaSelected?.({
            display_name: firstAccepted.display_name,
            summary: formatProbedMetadataSummary(firstAccepted),
            duration_us: firstAccepted.metadata?.duration_us ?? null,
            is_temporary: true,
            status_label: firstAccepted.metadata
              ? "Temporary selection (not saved) · FFprobe verified · Open or create a project to save"
              : "Temporary selection (not saved) · Signature verified · Open or create a project to save",
            validated_local: firstAccepted,
          });
        }
      }

      const firstRejected = outcome.rejected[0];
      if (firstRejected) {
        setLocalError({
          code: firstRejected.code,
          message: firstRejected.message,
        });
      }
    } finally {
      setIsPickingLocal(false);
    }
  };

  const inputId = `video-rank-${rankNumber}-url`;
  const controlsBusy = isPickingLocal || isImportingMedia || isSlotBusy;

  return (
    <div className="space-y-3">
      {/* 1. URL Import Section (matching Screenshot 2 Video Link row with honest local-first capabilities) */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={inputId}
            className="text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Video Link (Import from URL)
          </label>
          <span className="inline-flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
            <Globe
              className="h-3 w-3 text-[var(--accent-primary-bright)]"
              strokeWidth={1.65}
              aria-hidden="true"
            />
            <span>{providerBadgeLabel}</span>
          </span>
        </div>

        <div className="mt-1.5 flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1.5 focus-within:border-[var(--border-focus)]">
          <div
            aria-label={`Detected source: ${providerBadgeLabel}`}
            className="flex shrink-0 items-center gap-1.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)]"
          >
            {classification.status === "blocked_protocol_or_host" ? (
              <ShieldAlert
                className="h-3.5 w-3.5 text-[var(--status-danger)]"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            ) : classification.status === "platform_unsupported" ||
              classification.status === "auth_required" ? (
              <Lock
                className="h-3.5 w-3.5 text-[var(--status-warning)]"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            ) : (
              <Link2
                className="h-3.5 w-3.5 text-[var(--accent-primary-bright)]"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            )}
            <span className="hidden sm:inline">{providerBadgeLabel}</span>
          </div>

          <input
            id={inputId}
            type="url"
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            placeholder="Paste direct HTTPS media URL (e.g. https://.../clip.mp4)"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent px-1 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {urlInput.length > 0 ? (
            <button
              type="button"
              onClick={() => setUrlInput("")}
              aria-label="Clear URL input"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            disabled
            title="Direct HTTPS downloading activates in Milestone 2, Stage 5"
            aria-label={`Import Video Rank ${rankNumber} from URL (activates in Stage 5)`}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-white opacity-55 cursor-not-allowed"
          >
            <span>Import</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        {classification.status !== "empty" ? (
          <div
            role="status"
            className={[
              "mt-2 flex items-start gap-2 rounded-[8px] border px-3 py-2 text-[11px] leading-4",
              classification.status === "blocked_protocol_or_host"
                ? "border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 text-[var(--text-primary)]"
                : classification.status === "platform_unsupported" ||
                    classification.status === "auth_required" ||
                    classification.status === "unsupported_source"
                  ? "border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)] text-[var(--text-primary)]"
                  : "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--text-primary)]",
            ].join(" ")}
          >
            {classification.status === "blocked_protocol_or_host" ? (
              <ShieldAlert
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : classification.status === "platform_unsupported" ||
              classification.status === "auth_required" ? (
              <Lock
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--track-ranking)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary-bright)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{classification.message}</p>
              {classification.suggestLocalImport ? (
                <p className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  Tip: Use the Local File Import control below for media already saved on your Mac.
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
            Supports accessible HTTPS direct media URLs where you hold rights. Restricted platforms
            require official authorization or local file import.
          </p>
        )}

        {isJobActive ? (
          <div
            aria-label="Import progress"
            className="mt-2 rounded-[8px] border border-[var(--accent-primary-border)] bg-[var(--bg-input)] px-3 py-2.5"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-[var(--text-primary)]">
                {importJob.statusMessage ?? `Import ${importJob.phase}...`}
              </span>
              <div className="flex items-center gap-2">
                {importJob.progressPercent !== undefined ? (
                  <span className="font-mono-code text-[var(--accent-primary-bright)]">
                    {Math.round(importJob.progressPercent)}%
                  </span>
                ) : null}
                {importJob.canCancel ? (
                  <button
                    type="button"
                    onClick={onCancelImport}
                    className="rounded-[5px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--accent-primary-bright)] transition-[width] duration-150"
                style={{ width: `${Math.max(0, Math.min(100, importJob.progressPercent ?? 0))}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Clean OR Divider matching Screenshot 2 */}
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
        <span className="text-[10px] font-semibold tracking-[0.08em] text-[var(--text-muted)] uppercase">
          OR
        </span>
        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
      </div>

      {/* 2. Separate Local File Import & Project Media Assignment Control */}
      <div>
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          Upload Local Video / Image / Audio
        </span>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              <Upload className="h-4 w-4" strokeWidth={1.65} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-[var(--text-primary)]">
                Select a local video, image, or audio file
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                MP4, MOV, MKV, WebM · PNG, JPG, WebP · MP3, WAV, AAC, M4A, FLAC
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasSlotBacking ? (
              <button
                type="button"
                disabled={controlsBusy}
                aria-expanded={isPickerOpen}
                onClick={() => setIsPickerOpen((prev) => !prev)}
                aria-label={`Choose from Project Media for Video Rank ${rankNumber}`}
                className={[
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border px-3 text-[11.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-60",
                  isPickerOpen
                    ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                    : "border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]",
                ].join(" ")}
              >
                <Library className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
                <span>
                  Choose from Project Media
                  {projectAssets.length > 0 ? ` (${projectAssets.length})` : ""}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={controlsBusy}
              onClick={() => void handleBrowseLocalFiles()}
              aria-label={`Browse local files for Video Rank ${rankNumber}`}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPickingLocal || isImportingMedia ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.65} aria-hidden="true" />
              ) : (
                <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
              )}
              <span>
                {isPickingLocal || isImportingMedia
                  ? isPersistedSlot
                    ? "Importing..."
                    : "Validating..."
                  : "Browse Files"}
              </span>
            </button>
          </div>
        </div>

        {/* Inline Project Media Picker (assign already-imported assets without opening Finder) */}
        {hasSlotBacking && isPickerOpen ? (
          <ProjectMediaPicker
            rankNumber={rankNumber}
            assets={projectAssets}
            selectedAssetId={assignedAsset?.id ?? null}
            busy={controlsBusy}
            onSelect={(assetId) => void handleSelectProjectMedia(assetId)}
            onClose={() => setIsPickerOpen(false)}
          />
        ) : null}

        {/* Local Validation / Assignment Error Feedback */}
        {localError ? (
          <div
            role="alert"
            className="mt-2 flex items-start justify-between gap-2 rounded-[8px] border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-3 py-2 text-[11px] leading-4"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div>
                <p className="font-medium text-[var(--text-primary)]">{localError.message}</p>
                <p className="font-mono-code mt-0.5 text-[10px] text-[var(--text-secondary)]">
                  Code: {localError.code}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLocalError(null)}
              aria-label="Dismiss local import error"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Assigned Media Asset Summary (both persisted project slot and temporary draft slot) */}
        {hasSlotBacking && assignedAsset ? (
          <div
            role="status"
            aria-label={`Selected local media for Video Rank ${rankNumber}`}
            className={[
              "mt-2 flex flex-wrap items-center justify-between gap-2.5 rounded-[8px] border px-3 py-2 text-[11px]",
              assignedAsset.is_missing || isTemporarySlot
                ? "border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)]"
                : "border-[var(--status-success-border)] bg-[var(--status-success-subtle)]",
            ].join(" ")}
          >
            <div className="flex min-w-0 items-center gap-2">
              {assignedAsset.is_missing || isTemporarySlot ? (
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0 text-[var(--track-ranking)]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate font-medium text-[var(--text-primary)]">
                    {assignedAsset.display_name}
                  </p>
                  {assignedAsset.is_missing ? <Badge tone="ranking">Missing File</Badge> : null}
                  {isTemporarySlot ? <Badge tone="ranking">Temporary Draft</Badge> : null}
                </div>
                <p className="font-mono-code text-[10px] text-[var(--text-secondary)]">
                  {formatMediaAssetSummary(assignedAsset)} ·{" "}
                  {assignedAsset.is_missing
                    ? "Source file moved or deleted — relink to restore"
                    : isTemporarySlot
                      ? lastDeduplicated
                        ? `Temporary selection (not saved) · Reused draft asset · Click Save as Draft to save`
                        : `Temporary selection (not saved) · Assigned to Video Rank ${rankNumber} · Click Save as Draft to save`
                      : lastDeduplicated && activeProjectName
                        ? `Already in "${activeProjectName}" · Reused existing Project Media asset`
                        : `Assigned to Video Rank ${rankNumber} · Saved in project.db`}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {isPersistedSlot && assignedAsset.is_missing ? (
                <button
                  type="button"
                  disabled={isRelinking || controlsBusy}
                  onClick={() => void handleRelinkAssigned()}
                  aria-label={`Relink missing media for Video Rank ${rankNumber}`}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--track-ranking-border)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
                >
                  {isRelinking ? (
                    <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.7} aria-hidden="true" />
                  ) : (
                    <Link2 className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                  )}
                  <span>{isRelinking ? "Verifying..." : "Relink"}</span>
                </button>
              ) : null}

              <button
                type="button"
                disabled={controlsBusy}
                onClick={() => setIsPickerOpen(true)}
                aria-label={`Replace media for Video Rank ${rankNumber}`}
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-2 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-60"
              >
                <RefreshCw className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                <span>Replace</span>
              </button>

              <button
                type="button"
                disabled={controlsBusy}
                onClick={() => void handleRemoveFromSlot()}
                aria-label={`Remove media from Video Rank ${rankNumber}`}
                title="Remove from this ranking slot (keeps asset in Project Media)"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/20 hover:text-[var(--text-primary)] disabled:opacity-60"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Fallback Standalone Local Selection Summary (only when rendered without a slot ID) */}
        {!hasSlotBacking && selectedMedia ? (
          <div
            role="status"
            aria-label={`Selected local media for Video Rank ${rankNumber}`}
            className={[
              "mt-2 flex items-center justify-between gap-3 rounded-[8px] border px-3 py-2 text-[11px]",
              selectedMedia.is_temporary
                ? "border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)]"
                : "border-[var(--status-success-border)] bg-[var(--status-success-subtle)]",
            ].join(" ")}
          >
            <div className="flex min-w-0 items-center gap-2">
              {selectedMedia.is_temporary ? (
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0 text-[var(--track-ranking)]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0">
                <p className="truncate font-medium text-[var(--text-primary)]">
                  {selectedMedia.display_name}
                </p>
                <p className="font-mono-code text-[10px] text-[var(--text-secondary)]">
                  {selectedMedia.summary} · {selectedMedia.status_label}
                </p>
              </div>
            </div>
            {onMediaSelected ? (
              <button
                type="button"
                onClick={() => onMediaSelected(null)}
                aria-label={`Clear selected local media for Video Rank ${rankNumber}`}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-black/20 hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
