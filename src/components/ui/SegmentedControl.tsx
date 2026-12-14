import type { ReactNode } from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  ariaLabel?: string;
  testId?: string;
  icon?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  disabled?: boolean;
  size?: "sm" | "md";
  onChange: (next: T) => void;
}

/**
 * Reusable dark-NLE segmented option selector with accessible `aria-pressed` states
 * and crisp selected/unselected hierarchy.
 */
export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  options,
  disabled = false,
  size = "sm",
  onChange,
}: SegmentedControlProps<T>) {
  const heightClass = size === "md" ? "h-8" : "h-7";
  const buttonHeightClass = size === "md" ? "h-6.5 px-3 text-[11.5px]" : "h-6 px-2.5 text-[11px]";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={[
        "inline-flex items-center gap-0.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5",
        heightClass,
      ].join(" ")}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            data-testid={option.testId}
            aria-label={option.ariaLabel}
            aria-pressed={active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChange(option.value)}
            className={[
              buttonHeightClass,
              "inline-flex items-center justify-center gap-1.5 rounded-[5px] font-medium whitespace-nowrap transition-colors",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)]",
              "disabled:cursor-not-allowed disabled:opacity-50",
              active
                ? "bg-[var(--accent-primary)] font-semibold text-white shadow-sm"
                : "cursor-pointer text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
            ].join(" ")}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
