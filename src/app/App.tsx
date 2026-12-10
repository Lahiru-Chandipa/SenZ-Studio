import { isTauri } from "@tauri-apps/api/core";
import { AppShell } from "./AppShell";

export function App() {
  const isDesktopRuntime = isTauri();

  return (
    <AppShell>
      <section className="w-full max-w-md rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6 shadow-2xl">
        <div className="flex flex-col gap-3">
          <h1 className="text-[15px] leading-5 font-semibold text-[var(--text-primary)]">
            SenZ Studio
          </h1>
          <p className="text-[12px] leading-4 font-medium text-[var(--text-secondary)]">
            Local-first ranking video studio
          </p>
          <div className="mt-2 flex items-center gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <span
              className={`h-2 w-2 rounded-full ${
                isDesktopRuntime ? "bg-[var(--status-success)]" : "bg-[var(--status-warning)]"
              }`}
              aria-hidden="true"
            />
            <span className="text-[11px] leading-[14px] font-medium text-[var(--text-primary)]">
              {isDesktopRuntime
                ? "Desktop application is running (Tauri 2)"
                : "Frontend dev server running (WebView not attached)"}
            </span>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
