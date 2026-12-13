import { useEffect, useRef, useState } from "react";
import { MoveVertical } from "lucide-react";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";
import {
  MAX_VIDEO_HEIGHT_PERCENT,
  MIN_VIDEO_HEIGHT_PERCENT,
} from "../../lib/composition/rankingComposition";

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const DIGITS_ONLY_PATTERN = /^[0-9]+$/;

interface GeneralSettingsSectionProps {
  videoHeightPercent: number;
  backgroundColor: string;
  enableCaption: boolean;
  disabled?: boolean;
  onVideoHeightChange: (next: number) => void;
  onBackgroundColorChange: (next: string) => void;
  onEnableCaptionChange: (next: boolean) => void;
}

export function GeneralSettingsSection({
  videoHeightPercent,
  backgroundColor,
  enableCaption,
  disabled = false,
  onVideoHeightChange,
  onBackgroundColorChange,
  onEnableCaptionChange,
}: GeneralSettingsSectionProps) {
  const safeSwatchColor = HEX_COLOR_PATTERN.test(backgroundColor) ? backgroundColor : "#2B2A2A";

  const [heightText, setHeightText] = useState<string>(() => String(videoHeightPercent));
  const isEditingHeightRef = useRef(false);

  // Sync local input text when external state changes (project switch, reopen, reset)
  // while never clobbering an active user edit in progress.
  useEffect(() => {
    if (!isEditingHeightRef.current) {
      setHeightText(String(videoHeightPercent));
    }
  }, [videoHeightPercent]);

  const handleHeightInputChange = (raw: string) => {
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
      onVideoHeightChange(parsed);
    }
  };

  const commitHeightInput = () => {
    isEditingHeightRef.current = false;
    const trimmed = heightText.trim();
    if (trimmed.length === 0) {
      setHeightText(String(videoHeightPercent));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setHeightText(String(videoHeightPercent));
      return;
    }
    const clamped = Math.max(
      MIN_VIDEO_HEIGHT_PERCENT,
      Math.min(MAX_VIDEO_HEIGHT_PERCENT, Math.round(parsed)),
    );
    setHeightText(String(clamped));
    if (clamped !== videoHeightPercent) {
      onVideoHeightChange(clamped);
    }
  };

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
          <label
            htmlFor="general-video-height"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Video height
          </label>
          <div className="mt-1.5 flex h-9 items-center justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 focus-within:border-[var(--border-focus)]">
            <div className="flex flex-1 items-center gap-2">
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
                  isEditingHeightRef.current = true;
                }}
                onChange={(event) => handleHeightInputChange(event.target.value)}
                onBlur={commitHeightInput}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    commitHeightInput();
                  } else if (event.key === "Escape") {
                    isEditingHeightRef.current = false;
                    setHeightText(String(videoHeightPercent));
                  }
                }}
                className="font-mono-code w-full bg-transparent text-[12px] text-[var(--text-primary)] focus:outline-none disabled:opacity-60"
              />
            </div>
            <span className="font-mono-code text-[11px] text-[var(--text-muted)]">%</span>
          </div>
        </div>

        {/* Background */}
        <div>
          <label
            htmlFor="general-background-color"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Background
          </label>
          <div className="mt-1.5 flex h-9 items-center gap-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 focus-within:border-[var(--border-focus)]">
            <span
              aria-hidden="true"
              className="h-4 w-4 shrink-0 rounded-full border border-white/35"
              style={{ backgroundColor: safeSwatchColor }}
            />
            <input
              id="general-background-color"
              type="text"
              disabled={disabled}
              value={backgroundColor}
              onChange={(event) => onBackgroundColorChange(event.target.value)}
              maxLength={7}
              placeholder="#2B2A2A"
              className="font-mono-code w-full bg-transparent text-[12px] uppercase text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-60"
            />
          </div>
        </div>
      </div>

      {/* Enable Caption toggle */}
      <div className="mt-3.5 flex items-center gap-2.5">
        <ToggleSwitch
          checked={enableCaption}
          disabled={disabled}
          onChange={onEnableCaptionChange}
          ariaLabel="Enable Caption"
        />
        <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
          Enable Caption
        </span>
      </div>
    </section>
  );
}
