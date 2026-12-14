import { memo, useEffect, useRef, useState } from "react";
import { Minus, MoveVertical, Plus } from "lucide-react";
import {
  MAX_VIDEO_HEIGHT_PERCENT,
  MIN_VIDEO_HEIGHT_PERCENT,
} from "../../../lib/composition/rankingComposition";

const DIGITS_ONLY_PATTERN = /^[0-9]+$/;
const HEIGHT_STEP = 5;

export interface VideoHeightControlProps {
  value: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}

/**
 * Global Video Height percentage control (`10%–100%`) with non-snapping local-draft typing
 * (partial input is preserved while editing and normalized on blur or Enter) plus `-`/`+`
 * increment/decrement buttons.
 */
export const VideoHeightControl = memo(function VideoHeightControl({
  value,
  disabled = false,
  onChange,
}: VideoHeightControlProps) {
  const [heightText, setHeightText] = useState<string>(() => String(value));
  const isEditingRef = useRef(false);

  // Sync external state changes (project open/switch/reset) without clobbering active typing
  useEffect(() => {
    if (!isEditingRef.current) {
      setHeightText(String(value));
    }
  }, [value]);

  const handleInputChange = (raw: string) => {
    setHeightText(raw);
    const trimmed = raw.trim();
    if (!DIGITS_ONLY_PATTERN.test(trimmed)) {
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (
      Number.isFinite(parsed) &&
      parsed >= MIN_VIDEO_HEIGHT_PERCENT &&
      parsed <= MAX_VIDEO_HEIGHT_PERCENT
    ) {
      onChange(parsed);
    }
  };

  const commitInput = () => {
    isEditingRef.current = false;
    const trimmed = heightText.trim();
    if (trimmed.length === 0) {
      setHeightText(String(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setHeightText(String(value));
      return;
    }
    const clamped = Math.max(
      MIN_VIDEO_HEIGHT_PERCENT,
      Math.min(MAX_VIDEO_HEIGHT_PERCENT, Math.round(parsed)),
    );
    setHeightText(String(clamped));
    if (clamped !== value) {
      onChange(clamped);
    }
  };

  const applyStep = (delta: number) => {
    if (disabled) {
      return;
    }
    isEditingRef.current = false;
    const next = Math.max(
      MIN_VIDEO_HEIGHT_PERCENT,
      Math.min(MAX_VIDEO_HEIGHT_PERCENT, value + delta),
    );
    setHeightText(String(next));
    if (next !== value) {
      onChange(next);
    }
  };

  return (
    <div>
      <label
        htmlFor="general-video-height"
        className="block text-[11px] font-medium text-[var(--text-secondary)]"
      >
        Video height
      </label>
      <div className="mt-1.5 flex h-9 items-center justify-between gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 focus-within:border-[var(--border-focus)]">
        <div className="flex min-w-0 flex-1 items-center gap-2 pl-1">
          <MoveVertical
            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
            strokeWidth={1.65}
            aria-hidden="true"
          />
          <input
            id="general-video-height"
            type="number"
            inputMode="numeric"
            min={MIN_VIDEO_HEIGHT_PERCENT}
            max={MAX_VIDEO_HEIGHT_PERCENT}
            step={1}
            disabled={disabled}
            value={heightText}
            onFocus={() => {
              isEditingRef.current = true;
            }}
            onChange={(event) => handleInputChange(event.target.value)}
            onBlur={commitInput}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                commitInput();
              } else if (event.key === "Escape") {
                isEditingRef.current = false;
                setHeightText(String(value));
              }
            }}
            className="font-mono-code w-full bg-transparent text-[12px] text-[var(--text-primary)] focus:outline-none disabled:opacity-60"
          />
        </div>

        <span className="font-mono-code pr-1 text-[11px] text-[var(--text-muted)]">%</span>

        <div className="inline-flex items-center gap-0.5 border-l border-[var(--border-subtle)] pl-1">
          <button
            type="button"
            disabled={disabled || value <= MIN_VIDEO_HEIGHT_PERCENT}
            aria-label="Decrease Video height"
            title={`Decrease by ${HEIGHT_STEP}%`}
            onClick={() => applyStep(-HEIGHT_STEP)}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={disabled || value >= MAX_VIDEO_HEIGHT_PERCENT}
            aria-label="Increase Video height"
            title={`Increase by ${HEIGHT_STEP}%`}
            onClick={() => applyStep(HEIGHT_STEP)}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});
