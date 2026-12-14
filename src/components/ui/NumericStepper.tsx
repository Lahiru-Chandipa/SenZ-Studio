import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

export interface NumericStepperProps {
  id?: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  compact?: boolean;
  onChange: (next: number) => void;
  onCommit?: (next: number) => void;
}

const UNSIGNED_INTEGER_INPUT_RE = /^\d*$/;
const SIGNED_INTEGER_INPUT_RE = /^-?\d*$/;

function clampValue(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) {
    return min;
  }
  return Math.max(min, Math.min(max, Math.round(raw)));
}

/**
 * Reliable dark-NLE numeric stepper combining:
 * - `-` / `+` increment/decrement buttons with deterministic step clamping,
 * - non-snapping local-draft text input (users can clear & type multi-digit values naturally),
 * - live in-range propagation, blur/Enter clamp & commit, and Escape revert.
 */
export function NumericStepper({
  id,
  ariaLabel,
  value,
  min,
  max,
  step = 1,
  unit,
  disabled = false,
  compact = false,
  onChange,
  onCommit,
}: NumericStepperProps) {
  const safeValue = clampValue(value, min, max);
  const [draftText, setDraftText] = useState<string>(() => String(safeValue));
  const isEditingRef = useRef(false);

  useEffect(() => {
    if (!isEditingRef.current) {
      setDraftText(String(safeValue));
    }
  }, [safeValue]);

  const applyStep = (delta: number) => {
    if (disabled) {
      return;
    }
    const next = clampValue(safeValue + delta, min, max);
    isEditingRef.current = false;
    setDraftText(String(next));
    onChange(next);
    onCommit?.(next);
  };

  const commitDraft = () => {
    isEditingRef.current = false;
    const trimmed = draftText.trim();
    if (trimmed.length === 0 || trimmed === "-") {
      setDraftText(String(safeValue));
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) {
      setDraftText(String(safeValue));
      return;
    }
    const clamped = clampValue(parsed, min, max);
    setDraftText(String(clamped));
    if (clamped !== safeValue) {
      onChange(clamped);
    }
    onCommit?.(clamped);
  };

  const buttonSize = compact ? "h-6 w-6" : "h-6 w-6";
  const inputWidth = compact ? "w-9" : "w-10";

  return (
    <div className="inline-flex items-center rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-0.5">
      <button
        type="button"
        disabled={disabled || safeValue <= min}
        aria-label={`Decrease ${ariaLabel}`}
        onClick={() => applyStep(-step)}
        className={[
          buttonSize,
          "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40",
        ].join(" ")}
      >
        <Minus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
      </button>

      <div className="inline-flex items-center px-0.5">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          role="spinbutton"
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={safeValue}
          disabled={disabled}
          value={draftText}
          onFocus={() => {
            isEditingRef.current = true;
          }}
          onChange={(event) => {
            const raw = event.target.value;
            const pattern = min < 0 ? SIGNED_INTEGER_INPUT_RE : UNSIGNED_INTEGER_INPUT_RE;
            if (!pattern.test(raw)) {
              return;
            }
            isEditingRef.current = true;
            setDraftText(raw);
            if (raw.length === 0 || raw === "-") {
              return;
            }
            const parsed = Number.parseInt(raw, 10);
            if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
              onChange(parsed);
            }
          }}
          onBlur={commitDraft}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitDraft();
            } else if (event.key === "Escape") {
              event.preventDefault();
              isEditingRef.current = false;
              setDraftText(String(safeValue));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              applyStep(step);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              applyStep(-step);
            }
          }}
          className={[
            inputWidth,
            "font-mono-code bg-transparent text-center text-[11.5px] font-semibold text-[var(--text-primary)] focus:outline-none disabled:opacity-60",
          ].join(" ")}
        />
        {unit ? (
          <span className="font-mono-code pr-1 text-[10px] text-[var(--text-muted)]">{unit}</span>
        ) : null}
      </div>

      <button
        type="button"
        disabled={disabled || safeValue >= max}
        aria-label={`Increase ${ariaLabel}`}
        onClick={() => applyStep(step)}
        className={[
          buttonSize,
          "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40",
        ].join(" ")}
      >
        <Plus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
