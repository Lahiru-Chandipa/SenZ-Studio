import { memo, useCallback } from "react";
import {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  normalizeProjectSettings,
  sanitizePreviewHexColor,
} from "../../lib/composition/rankingComposition";
import {
  DEFAULT_PROJECT_SETTINGS,
  type BackgroundMode,
  type ProjectSettings,
} from "../../lib/schemas/ranking";
import {
  CanvasBackgroundSettingsPanel,
  GlobalBackgroundColorField,
} from "./main-settings/CanvasBackgroundSettings";
import { CaptionSettings } from "./main-settings/CaptionSettings";
import { VideoHeightControl } from "./main-settings/VideoHeightControl";

export interface GeneralSettingsSectionProps {
  videoHeightPercent: number;
  backgroundColor: string;
  enableCaption: boolean;
  projectSettings?: ProjectSettings;
  disabled?: boolean;
  onVideoHeightChange: (next: number) => void;
  onBackgroundColorChange: (next: string) => void;
  onProjectSettingsChange?: (next: ProjectSettings) => void;
  onEnableCaptionChange: (next: boolean) => void;
}

/**
 * Global Section 2 — General Setting.
 * Composes Video Height (`10%–100%`), Global Background Colour, Canvas Background
 * (`Blurred` / `Solid` / `Original` + blur intensity & reset), and Enable Caption.
 */
export const GeneralSettingsSection = memo(function GeneralSettingsSection({
  videoHeightPercent,
  backgroundColor,
  enableCaption,
  projectSettings = DEFAULT_PROJECT_SETTINGS,
  disabled = false,
  onVideoHeightChange,
  onBackgroundColorChange,
  onProjectSettingsChange,
  onEnableCaptionChange,
}: GeneralSettingsSectionProps) {
  const normalizedSettings = normalizeProjectSettings(projectSettings);
  const canvasBg = normalizedSettings.canvas_background;
  const bgControlsDisabled = disabled || !onProjectSettingsChange;

  const patchCanvasBackground = useCallback(
    (patch: Partial<ProjectSettings["canvas_background"]>) => {
      if (!onProjectSettingsChange) {
        return;
      }
      onProjectSettingsChange(
        normalizeProjectSettings({
          ...normalizedSettings,
          canvas_background: {
            ...canvasBg,
            ...patch,
          },
        }),
      );
    },
    [canvasBg, normalizedSettings, onProjectSettingsChange],
  );

  const handleModeChange = useCallback(
    (mode: BackgroundMode) => {
      patchCanvasBackground({ mode });
    },
    [patchCanvasBackground],
  );

  const handleBlurIntensityChange = useCallback(
    (blur_intensity: number) => {
      patchCanvasBackground({ blur_intensity });
    },
    [patchCanvasBackground],
  );

  const handleSelectColorSwatch = useCallback(
    (hex: string) => {
      onBackgroundColorChange(sanitizePreviewHexColor(hex, DEFAULT_PREVIEW_BACKGROUND_COLOR));
    },
    [onBackgroundColorChange],
  );

  const handleResetCanvasBackground = useCallback(() => {
    onBackgroundColorChange(DEFAULT_PREVIEW_BACKGROUND_COLOR);
    if (onProjectSettingsChange) {
      onProjectSettingsChange(
        normalizeProjectSettings({
          ...normalizedSettings,
          canvas_background: { ...DEFAULT_PROJECT_SETTINGS.canvas_background },
        }),
      );
    }
  }, [normalizedSettings, onBackgroundColorChange, onProjectSettingsChange]);

  return (
    <section
      aria-label="General Setting"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      <h2 className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]">
        General Setting
      </h2>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <VideoHeightControl
          value={videoHeightPercent}
          disabled={disabled}
          onChange={onVideoHeightChange}
        />
        <GlobalBackgroundColorField
          backgroundColor={backgroundColor}
          disabled={disabled}
          onBackgroundColorChange={onBackgroundColorChange}
        />
      </div>

      <CanvasBackgroundSettingsPanel
        canvasBackground={canvasBg}
        backgroundColor={backgroundColor}
        disabled={disabled}
        bgControlsDisabled={bgControlsDisabled}
        onModeChange={handleModeChange}
        onBlurIntensityChange={handleBlurIntensityChange}
        onSelectColorSwatch={handleSelectColorSwatch}
        onReset={handleResetCanvasBackground}
      />

      <CaptionSettings
        enableCaption={enableCaption}
        disabled={disabled}
        onChange={onEnableCaptionChange}
      />
    </section>
  );
});
