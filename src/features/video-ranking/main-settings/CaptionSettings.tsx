import { memo } from "react";
import { ToggleSwitch } from "../../../components/ui/ToggleSwitch";

export interface CaptionSettingsProps {
  enableCaption: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

/**
 * Global Enable Caption preference toggle with honest status indication
 * (preference persists with the project; live caption generation is planned for a future milestone).
 */
export const CaptionSettings = memo(function CaptionSettings({
  enableCaption,
  disabled = false,
  onChange,
}: CaptionSettingsProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
      <div className="flex items-center gap-2.5">
        <ToggleSwitch
          checked={enableCaption}
          disabled={disabled}
          onChange={onChange}
          ariaLabel="Enable Caption"
        />
        <div>
          <span className="block text-[11.5px] font-medium text-[var(--text-primary)]">
            Enable Caption
          </span>
          <span className="block text-[10px] text-[var(--text-muted)]">
            Preference saved with project · live caption rendering planned for a future milestone
          </span>
        </div>
      </div>
      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-panel)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-muted)]">
        {enableCaption ? "Enabled" : "Off"}
      </span>
    </div>
  );
});
