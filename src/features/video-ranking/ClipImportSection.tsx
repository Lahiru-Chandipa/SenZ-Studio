import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  FolderOpen,
  Globe,
  Link2,
  Lock,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import {
  IDLE_IMPORT_JOB_STATE,
  classifyMediaUrl,
  type ImportJobUiState,
} from "./mediaImportTypes";

interface ClipImportSectionProps {
  rankNumber: number;
  /** Prepared hook point for Milestone 2 Rust ImportJob progress events */
  importJob?: ImportJobUiState;
  onCancelImport?: () => void;
}

export function ClipImportSection({
  rankNumber,
  importJob = IDLE_IMPORT_JOB_STATE,
  onCancelImport,
}: ClipImportSectionProps) {
  const [urlInput, setUrlInput] = useState("");
  const classification = useMemo(() => classifyMediaUrl(urlInput), [urlInput]);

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

  const inputId = `video-rank-${rankNumber}-url`;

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
            <Globe className="h-3 w-3 text-[var(--accent-primary-bright)]" strokeWidth={1.65} aria-hidden="true" />
            <span>{providerBadgeLabel}</span>
          </span>
        </div>

        {/* URL Input + Source Indicator + Import Action */}
        <div className="mt-1.5 flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] p-1.5 focus-within:border-[var(--border-focus)]">
          {/* Source / Provider Indicator Pill */}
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
            title="URL downloading and validation will be connected in Milestone 2 (MediaImportService)"
            aria-label={`Import Video Rank ${rankNumber} from URL (backend pending Milestone 2)`}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-white opacity-55 cursor-not-allowed"
          >
            <span>Import</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        {/* Capability / Unsupported / Auth / Security Feedback Area */}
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
                  Tip: Use the Local File Import control below for videos already saved on your Mac.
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

        {/* Active Import Job Progress & Cancellation Bar (renders when Milestone 2 emits ImportJob states) */}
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

      {/* 2. Separate Local File Import Control */}
      <div>
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          Upload Local Video / Image
        </span>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              <Upload className="h-4 w-4" strokeWidth={1.65} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-[var(--text-primary)]">
                Select or drop a local video or image file
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                MP4, MOV, MKV, WebM, PNG, JPG · External file import activates in Milestone 2
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled
            title="Native macOS file picker activates in Milestone 2"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] opacity-60 cursor-not-allowed"
          >
            <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
            <span>Browse Files</span>
          </button>
        </div>
      </div>
    </div>
  );
}
