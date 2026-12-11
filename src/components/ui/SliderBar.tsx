interface SliderBarProps {
  /** Percentage between 0 and 100 for placeholder visual representation when `value` is omitted */
  percent?: number;
  ariaLabel: string;
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onChange?: (nextValue: number) => void;
  onCommit?: (finalValue: number) => void;
}

export function SliderBar({
  percent = 0,
  ariaLabel,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  onChange,
  onCommit,
}: SliderBarProps) {
  const isInteractive = typeof onChange === "function" && value !== undefined;
  const span = max - min;
  const computedPercent = isInteractive
    ? span > 0
      ? ((value - min) / span) * 100
      : 0
    : percent;
  const clamped = Math.max(0, Math.min(100, computedPercent));

  if (!isInteractive) {
    return (
      <div
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(clamped)}
        aria-disabled="true"
        className="relative flex h-4 w-full items-center select-none"
      >
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
          <div
            className="h-full rounded-full bg-[var(--accent-primary-bright)]"
            style={{ width: `${clamped}%` }}
          />
        </div>
        <span
          aria-hidden="true"
          className="absolute h-3 w-3 -translate-x-1/2 rounded-full bg-white shadow"
          style={{ left: `${clamped}%` }}
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-4 w-full items-center select-none">
      <div className="pointer-events-none h-[3px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
        <div
          className="h-full rounded-full bg-[var(--accent-primary-bright)]"
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span
        aria-hidden="true"
        className={[
          "pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-white shadow transition-transform",
          disabled ? "opacity-50" : "",
        ].join(" ")}
        style={{ left: `${clamped}%` }}
      />
      <input
        type="range"
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        onPointerUp={(event) => {
          if (!onCommit) {
            return;
          }
          const parsed = Number((event.target as HTMLInputElement).value);
          if (Number.isFinite(parsed)) {
            onCommit(parsed);
          }
        }}
        onKeyUp={(event) => {
          if (!onCommit) {
            return;
          }
          const parsed = Number((event.target as HTMLInputElement).value);
          if (Number.isFinite(parsed)) {
            onCommit(parsed);
          }
        }}
        onBlur={(event) => {
          if (!onCommit) {
            return;
          }
          const parsed = Number(event.target.value);
          if (Number.isFinite(parsed)) {
            onCommit(parsed);
          }
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
    </div>
  );
}
