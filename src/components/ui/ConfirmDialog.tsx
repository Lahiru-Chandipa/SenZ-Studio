import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "./Button";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  /** Optional highlighted impact details (e.g. affected ranking slots). */
  impactNote?: string | null;
  /** Explicit safety reassurance (e.g. original files on disk are not deleted). */
  safetyNote?: string | null;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  impactNote = null,
  safetyNote = null,
  confirmLabel,
  cancelLabel = "Cancel",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [busy, onCancel, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) {
          onCancel();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="senz-confirm-dialog-title"
        aria-describedby="senz-confirm-dialog-desc"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-[430px] rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--status-danger)]/15 text-[var(--status-danger)]">
              <AlertTriangle className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div>
              <h3
                id="senz-confirm-dialog-title"
                className="text-[13.5px] leading-5 font-semibold text-[var(--text-primary)]"
              >
                {title}
              </h3>
              <p
                id="senz-confirm-dialog-desc"
                className="mt-1.5 text-[12px] leading-5 text-[var(--text-secondary)]"
              >
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            aria-label="Close confirmation dialog"
            onClick={onCancel}
            className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {impactNote ? (
          <div className="mt-3 rounded-[8px] border border-[var(--track-ranking-border)] bg-[var(--track-ranking-subtle)] px-3 py-2 text-[11.5px] leading-4 text-[var(--text-primary)]">
            {impactNote}
          </div>
        ) : null}

        {safetyNote ? (
          <p className="mt-2.5 text-[11px] leading-4 text-[var(--text-muted)]">{safetyNote}</p>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--status-danger)]/50 bg-[var(--status-danger)] px-3 text-[12px] font-semibold text-white transition-colors hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
