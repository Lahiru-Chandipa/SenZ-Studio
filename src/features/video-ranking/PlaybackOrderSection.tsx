import { useState } from "react";
import { Check, GripVertical, Info, ListOrdered, Shuffle } from "lucide-react";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";

const PLACEHOLDER_ORDER_ROWS = [
  { position: 1, label: "#2 — Clip slot 2 (awaiting import)" },
  { position: 2, label: "#1 — Clip slot 1 (awaiting import)" },
] as const;

export function PlaybackOrderSection() {
  const [customOrderEnabled, setCustomOrderEnabled] = useState(true);

  return (
    <section
      aria-label="Playback Order"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]">
            Playback Order
          </h2>
          <Info
            className="h-3.5 w-3.5 text-[var(--text-muted)]"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Custom Playback Order
          </span>
          <ToggleSwitch
            checked={customOrderEnabled}
            onChange={setCustomOrderEnabled}
            ariaLabel="Toggle Custom Playback Order layout"
          />
        </div>
      </div>

      {/* Expanded Playback Order controls matching Screenshot 4 */}
      {customOrderEnabled ? (
        <div className="mt-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--accent-primary)] px-3.5 text-[11.5px] font-semibold text-white cursor-not-allowed"
              >
                <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                <span>Manual</span>
              </button>
              <button
                type="button"
                disabled
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 text-[11.5px] font-medium text-[var(--text-secondary)] cursor-not-allowed opacity-75"
              >
                <Shuffle className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                <span>Shuffle</span>
              </button>
            </div>

            <button
              type="button"
              disabled
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[11.5px] font-medium text-[var(--accent-primary-bright)] cursor-not-allowed opacity-80"
            >
              <ListOrdered className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              <span>Sync All</span>
            </button>
          </div>

          {/* Green confirmation strip matching Screenshot 4 */}
          <div className="flex items-center gap-2 rounded-[8px] border border-[var(--status-success-border)] bg-[var(--status-success-subtle)] px-3 py-2 text-[11.5px] font-medium text-[var(--status-success)]">
            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span>All 2 clip slots in order (layout placeholder)</span>
          </div>

          {/* Clip order rows */}
          <div className="space-y-2">
            {PLACEHOLDER_ORDER_ROWS.map((row) => (
              <div
                key={row.position}
                className="flex items-center gap-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[12px]"
              >
                <GripVertical
                  className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
                <span className="font-mono-code inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[10px] font-semibold text-[var(--text-secondary)]">
                  {row.position}
                </span>
                <span className="truncate text-[var(--text-secondary)]">{row.label}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
