interface SliderBarProps {
  /** Percentage between 0 and 100 for placeholder visual representation */
  percent: number;
  ariaLabel: string;
}

export function SliderBar({ percent, ariaLabel }: SliderBarProps) {
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <div
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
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
