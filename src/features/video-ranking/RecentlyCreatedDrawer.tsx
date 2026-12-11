import { useEffect, useState } from "react";
import { Clock, FolderOpen, FolderPlus, Loader2, LogOut, X } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { formatFpsLabel, type CreateProjectInput } from "../../lib/schemas/project";
import { useProjectStore } from "../../stores/projectStore";
import { CreateProjectForm } from "../projects/CreateProjectForm";

interface RecentlyCreatedDrawerProps {
  open: boolean;
  initialShowCreate?: boolean;
  onClose: () => void;
  onOpenLibrary: () => void;
}

export function RecentlyCreatedDrawer({
  open,
  initialShowCreate = false,
  onClose,
  onOpenLibrary,
}: RecentlyCreatedDrawerProps) {
  const projects = useProjectStore((s) => s.projects);
  const activeProject = useProjectStore((s) => s.activeProject);
  const isLoadingProjects = useProjectStore((s) => s.isLoadingProjects);
  const isMutating = useProjectStore((s) => s.isMutating);
  const loadProjects = useProjectStore((s) => s.loadProjects);
  const createProject = useProjectStore((s) => s.createProject);
  const openProject = useProjectStore((s) => s.openProject);
  const closeProject = useProjectStore((s) => s.closeProject);

  const [showCreate, setShowCreate] = useState(initialShowCreate);

  useEffect(() => {
    setShowCreate(initialShowCreate);
  }, [initialShowCreate, open]);

  useEffect(() => {
    if (open) {
      void loadProjects(12);
    }
  }, [open, loadProjects]);

  if (!open) {
    return null;
  }

  const handleCreate = async (input: CreateProjectInput) => {
    const created = await createProject(input);
    if (created) {
      setShowCreate(false);
      onClose();
    }
  };

  const handleOpen = async (projectId: string) => {
    const opened = await openProject(projectId);
    if (opened) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Recently Created Projects"
      className="border-b border-[var(--border-strong)] bg-[var(--bg-sidebar)] px-5 py-4"
    >
      <div className="mx-auto flex max-w-[780px] flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock
              className="h-4 w-4 text-[var(--accent-primary-bright)]"
              strokeWidth={1.7}
              aria-hidden="true"
            />
            <h2 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
              Recently Created & Opened Projects
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={isMutating}
              onClick={() => setShowCreate((prev) => !prev)}
              leadingIcon={<FolderPlus className="h-3.5 w-3.5" strokeWidth={1.7} />}
            >
              New Project
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onClose();
                onOpenLibrary();
              }}
              leadingIcon={<FolderOpen className="h-3.5 w-3.5" strokeWidth={1.7} />}
            >
              Library
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recently created panel"
              className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>

        {showCreate ? (
          <CreateProjectForm
            compact
            isSubmitting={isMutating}
            onSubmit={handleCreate}
            onCancel={() => setShowCreate(false)}
          />
        ) : null}

        {isLoadingProjects && projects.length === 0 ? (
          <div className="flex items-center gap-2 py-3 text-[12px] text-[var(--text-secondary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>Loading recent projects...</span>
          </div>
        ) : projects.length === 0 ? (
          <p className="rounded-[8px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-input)] px-3.5 py-3 text-[11.5px] text-[var(--text-secondary)]">
            No saved projects found yet. Click <strong>New Project</strong> above to create one.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {projects.map((project) => {
              const isCurrent = activeProject?.config.id === project.id;
              return (
                <li
                  key={project.id}
                  className={[
                    "flex items-center justify-between gap-2 rounded-[8px] border px-3 py-2",
                    isCurrent
                      ? "border-[var(--accent-primary-border)] bg-[var(--bg-panel)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-input)]",
                  ].join(" ")}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                        {project.name}
                      </span>
                      {isCurrent ? <Badge tone="primary">Open</Badge> : null}
                    </div>
                    <span className="font-mono-code block text-[10px] text-[var(--text-muted)]">
                      {project.width}×{project.height} · {formatFpsLabel(project.fps)}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isCurrent ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => void closeProject()}
                        leadingIcon={<LogOut className="h-3 w-3" strokeWidth={1.7} />}
                      >
                        Close
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isMutating}
                        onClick={() => void handleOpen(project.id)}
                      >
                        Open
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
