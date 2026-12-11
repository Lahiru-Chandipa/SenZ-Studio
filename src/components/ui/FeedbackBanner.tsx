import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import type { IpcError } from "../../lib/ipc/client";
import { Button } from "./Button";

export const DEFAULT_NOTICE_AUTO_DISMISS_MS = 4500;

interface FeedbackBannerProps {
  error: IpcError | null;
  notice: string | null;
  onDismiss?: () => void;
  onDismissError?: () => void;
  onDismissNotice?: () => void;
  onRetry?: () => void;
  /** Auto-dismiss delay (ms) for transient success/info notices. Set to 0 to disable. */
  noticeDurationMs?: number;
}

export function FeedbackBanner({
  error,
  notice,
  onDismiss,
  onDismissError,
  onDismissNotice,
  onRetry,
  noticeDurationMs = DEFAULT_NOTICE_AUTO_DISMISS_MS,
}: FeedbackBannerProps) {
  const [isNoticePaused, setIsNoticePaused] = useState(false);

  const dismissError = onDismissError ?? onDismiss;
  const dismissNotice = onDismissNotice ?? onDismiss;

  // Reset pause state whenever a brand-new notice message arrives
  useEffect(() => {
    setIsNoticePaused(false);
  }, [notice]);

  // Auto-dismiss transient success/info notices with single-timer cleanup and hover/focus pause.
  // Error alerts intentionally never auto-dismiss so users always have time to read and act.
  useEffect(() => {
    if (!notice || !dismissNotice || noticeDurationMs <= 0 || isNoticePaused) {
      return;
    }

    const timerId = window.setTimeout(() => {
      dismissNotice();
    }, noticeDurationMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [notice, dismissNotice, noticeDurationMs, isNoticePaused]);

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
              {error.details ? (
                <p className="font-mono-code mt-1 break-all text-[10px] text-[var(--text-muted)]">
                  {error.details}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {error.retryable && onRetry ? (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Retry
              </Button>
            ) : null}
            {dismissError ? (
              <button
                type="button"
                onClick={dismissError}
                aria-label="Dismiss error"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          onMouseEnter={() => setIsNoticePaused(true)}
          onMouseLeave={() => setIsNoticePaused(false)}
          onFocus={() => setIsNoticePaused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsNoticePaused(false);
            }
          }}
          className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-4 py-2.5 text-[12px] text-[var(--status-success)]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            <span className="font-medium">{notice}</span>
          </div>
          {dismissNotice ? (
            <button
              type="button"
              onClick={dismissNotice}
              aria-label="Dismiss notice"
              className="inline-flex h-6 w-6 items-center justify-center rounded opacity-80 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
