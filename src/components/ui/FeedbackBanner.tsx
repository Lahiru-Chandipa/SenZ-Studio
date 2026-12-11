import { AlertCircle, CheckCircle2, X } from "lucide-react";
import type { IpcError } from "../../lib/ipc/client";
import { Button } from "./Button";

interface FeedbackBannerProps {
  error: IpcError | null;
  notice: string | null;
  onDismiss: () => void;
  onRetry?: () => void;
}

export function FeedbackBanner({ error, notice, onDismiss, onRetry }: FeedbackBannerProps) {
  if (!error && !notice) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-[10px] border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-4 py-3 text-[12px]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-[var(--text-primary)]">{error.message}</p>
              <p className="font-mono-code mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                Code: {error.code}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {error.retryable && onRetry ? (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Retry
              </Button>
            ) : null}
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss error"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-4 py-2.5 text-[12px] text-[var(--status-success)]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span className="font-medium">{notice}</span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notice"
            className="inline-flex h-6 w-6 items-center justify-center rounded opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
