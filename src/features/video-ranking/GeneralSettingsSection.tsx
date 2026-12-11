import { MoveVertical } from "lucide-react";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";

export function GeneralSettingsSection() {
  return (
    <section
      aria-label="General Setting"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      <h2 className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]">
        General Setting
      </h2>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Video height */}
        <div>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            Video height
          </span>
          <div className="mt-1.5 flex h-9 items-center justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3">
            <div className="flex items-center gap-2">
              <MoveVertical
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                strokeWidth={1.65}
                aria-hidden="true"
              />
              <span className="font-mono-code text-[12px] text-[var(--text-primary)]">80</span>
            </div>
            <span className="font-mono-code text-[11px] text-[var(--text-muted)]">%</span>
          </div>
        </div>

        {/* Background */}
        <div>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            Background
          </span>
          <div className="mt-1.5 flex h-9 items-center gap-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3">
            <span
              aria-hidden="true"
              className="h-4 w-4 shrink-0 rounded-full border border-white/35"
              style={{ backgroundColor: "#2B2A2A" }}
            />
            <span className="font-mono-code text-[12px] text-[var(--text-primary)]">#2B2A2A</span>
          </div>
        </div>
      </div>

      {/* Enable Caption toggle */}
      <div className="mt-3.5 flex items-center gap-2.5">
        <ToggleSwitch checked={false} disabled ariaLabel="Enable Caption (unavailable)" />
        <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
          Enable Caption
        </span>
      </div>
    </section>
  );
}
