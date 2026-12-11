import type { ReactNode } from "react";

type BadgeTone = "primary" | "ranking" | "success" | "neutral";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  primary:
    "bg-[var(--accent-primary-subtle)] text-[var(--text-primary)] border-[var(--accent-primary-border)]",
  ranking:
    "bg-[var(--track-ranking-subtle)] text-[var(--track-ranking)] border-[var(--track-ranking-border)]",
  success:
    "bg-[var(--status-success-subtle)] text-[var(--status-success)] border-[var(--border-subtle)]",
  neutral:
    "bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
};

export function Badge({ tone = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] leading-[14px] font-medium whitespace-nowrap",
        TONE_CLASSES[tone],
        className,
      ].join(" ")}
    >
      {children}
    </span>
  );
}
