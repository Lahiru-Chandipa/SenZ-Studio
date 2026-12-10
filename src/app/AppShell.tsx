import type { ReactNode } from "react";

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex h-full w-full flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent-primary)]" aria-hidden="true" />
          <span className="text-[12px] font-semibold tracking-wide text-[var(--text-primary)]">
            SenZ Studio
          </span>
        </div>
        <span className="text-[11px] font-medium text-[var(--text-muted)]">
          Milestone 1 · Scaffold
        </span>
      </header>
      <main className="flex flex-1 items-center justify-center p-6">{children}</main>
    </div>
  );
}
