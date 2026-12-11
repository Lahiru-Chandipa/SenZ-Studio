import { useState, type FormEvent } from "react";
import { FolderPlus, X } from "lucide-react";
import { Button } from "../../components/ui/Button";
import {
  CreateProjectInputSchema,
  PROJECT_CANVAS_PRESETS,
  type CanvasPreset,
  type CreateProjectInput,
} from "../../lib/schemas/project";

interface CreateProjectFormProps {
  isSubmitting: boolean;
  onSubmit: (input: CreateProjectInput) => Promise<void>;
  onCancel?: () => void;
  compact?: boolean;
  initialName?: string;
  titleLabel?: string;
  submitLabel?: string;
}

const FPS_OPTIONS = [30, 60] as const;

export function CreateProjectForm({
  isSubmitting,
  onSubmit,
  onCancel,
  compact = false,
  initialName = "",
  titleLabel = "Create New Project",
  submitLabel = "Create Project",
}: CreateProjectFormProps) {
  const [name, setName] = useState(initialName);
  const [folderSlug, setFolderSlug] = useState("");
  const [presetId, setPresetId] = useState<CanvasPreset["id"]>("vertical");
  const [fpsNum, setFpsNum] = useState<(typeof FPS_OPTIONS)[number]>(30);
  const [validationError, setValidationError] = useState<string | null>(null);

  const selectedPreset =
    PROJECT_CANVAS_PRESETS.find((preset) => preset.id === presetId) ?? PROJECT_CANVAS_PRESETS[0]!;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);

    const candidate: CreateProjectInput = {
      name,
      width: selectedPreset.width,
      height: selectedPreset.height,
      fps_num: fpsNum,
      fps_den: 1,
      background_color: "#2B2A2A",
      ...(folderSlug.trim() ? { folder_slug: folderSlug.trim() } : {}),
    };

    const parsed = CreateProjectInputSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? "Please check the project details.");
      return;
    }

    await onSubmit(parsed.data);
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Create new project"
      className={[
        "rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-panel)]",
        compact ? "p-3.5 space-y-3" : "p-5 space-y-4",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FolderPlus
            className="h-4 w-4 text-[var(--accent-primary-bright)]"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
            {titleLabel}
          </h2>
        </div>

        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close create project form"
            className="inline-flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className={compact ? "space-y-2.5" : "grid grid-cols-1 gap-3.5 sm:grid-cols-2"}>
        <div>
          <label
            htmlFor="create-project-name"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Project Name
          </label>
          <input
            id="create-project-name"
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="e.g. Top 5 Extreme Weather Clips"
            maxLength={100}
            disabled={isSubmitting}
            className="mt-1.5 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-input)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="create-project-slug"
            className="block text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Folder Name (optional)
          </label>
          <input
            id="create-project-slug"
            type="text"
            value={folderSlug}
            onChange={(event) => {
              setFolderSlug(event.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="Auto-generated from project name"
            maxLength={64}
            disabled={isSubmitting}
            className="font-mono-code mt-1.5 h-9 w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none disabled:opacity-60"
          />
        </div>
      </div>

      <div className={compact ? "space-y-2.5" : "grid grid-cols-1 gap-3.5 sm:grid-cols-12"}>
        <div className={compact ? "" : "sm:col-span-8"}>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            Canvas Preset
          </span>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {PROJECT_CANVAS_PRESETS.map((preset) => {
              const isSelected = preset.id === presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPresetId(preset.id)}
                  aria-pressed={isSelected}
                  className={[
                    "rounded-[8px] border px-2.5 py-2 text-left transition-colors",
                    isSelected
                      ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]",
                  ].join(" ")}
                >
                  <span className="font-mono-code block text-[11.5px] font-semibold">
                    {preset.aspect}
                  </span>
                  <span className="font-mono-code mt-0.5 block text-[10px] text-[var(--text-muted)]">
                    {preset.width}×{preset.height}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={compact ? "" : "sm:col-span-4"}>
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            Frame Rate
          </span>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            {FPS_OPTIONS.map((fps) => {
              const isSelected = fps === fpsNum;
              return (
                <button
                  key={fps}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setFpsNum(fps)}
                  aria-pressed={isSelected}
                  className={[
                    "font-mono-code h-[50px] rounded-[8px] border text-[12px] font-semibold transition-colors",
                    isSelected
                      ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]",
                  ].join(" ")}
                >
                  {fps} fps
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {validationError ? (
        <p role="alert" className="text-[11.5px] font-medium text-[var(--status-danger)]">
          {validationError}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel ? (
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" variant="primary" size="sm" disabled={isSubmitting}>
          {isSubmitting ? "Creating..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}
