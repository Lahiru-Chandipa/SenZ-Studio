interface ToggleSwitchProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}

export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled && onChange) {
          onChange(!checked);
        }
      }}
      className={[
        "relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors duration-150",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        checked
          ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]"
          : "border-[var(--border-strong)] bg-[var(--bg-elevated)]",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={[
          "inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform duration-150",
          checked ? "translate-x-[15px]" : "translate-x-[2px]",
        ].join(" ")}
      />
    </button>
  );
}
