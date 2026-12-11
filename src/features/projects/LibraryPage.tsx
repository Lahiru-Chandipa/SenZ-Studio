import { useEffect, useState } from "react";
import { Clock, FolderOpen, FolderPlus, Loader2, LogOut, RefreshCw } from "lucide-react";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { FeedbackBanner } from "../../components/ui/FeedbackBanner";
import { PageHeader } from "../../components/ui/PageHeader";
import {
  formatAspectLabel,
  formatFpsLabel,
  type CreateProjectInput,
  type ProjectRegistryEntry,
} from "../../lib/schemas/project";
import { useProjectStore } from "../../stores/projectStore";
import { CreateProjectForm } from "./CreateProjectForm";

interface LibraryPageProps {
  onOpenProjectWorkspace: () => void;
}

function formatIsoTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ProjectCard({
  project,
  isActive,
  isBusy,
  onOpen,
  onClose,
}: {
  project: ProjectRegistryEntry;
  isActive: boolean;
  isBusy: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <article
      aria-label={`Project ${project.name}`}
      className={[
        "flex flex-col justify-between gap-3 rounded-[12px] border p-4 transition-colors",
        isActive
          ? "border-[var(--accent-primary-border)] bg-[var(--bg-panel)]"
          : "border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:border-[var(--border-strong)]",
      ].join(" ")}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="truncate text-[13.5px] leading-5 font-semibold text-[var(--text-primary)]">
            {project.name}
          </h3>
          {isActive ? <Badge tone="primary">Open</Badge> : null}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-mono-code rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
            {formatAspectLabel(project.width, project.height)} · {project.width}×{project.height}
          </span>
          <span className="font-mono-code rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
            {formatFpsLabel(project.fps)}
          </span>
        </div>

        <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <Clock className="h-3 w-3 shrink-0" strokeWidth={1.65} aria-hidden="true" />
          <span className="tabular-nums">Opened {formatIsoTimestamp(project.last_opened_at)}</span>
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Button variant="primary" size="sm" disabled={isBusy} onClick={onOpen}>
          {isActive ? "Resume in Editor" : "Open Project"}
        </Button>

        {isActive ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={onClose}
            leadingIcon={<LogOut className="h-3.5 w-3.5" strokeWidth={1.65} />}
          >
            Close
          </Button>
        ) : null}
      </div>
    </article>
  );
}

export function LibraryPage({ onOpenProjectWorkspace }: LibraryPageProps) {
  const projects = useProjectStore((s) => s.projects);
  const activeProject = useProjectStore((s) => s.activeProject);
  const isLoadingProjects = useProjectStore((s) => s.isLoadingProjects);
  const isMutating = useProjectStore((s) => s.isMutating);
  const error = useProjectStore((s) => s.error);
  const notice = useProjectStore((s) => s.notice);
  const loadProjects = useProjectStore((s) => s.loadProjects);
  const createProject = useProjectStore((s) => s.createProject);
  const openProject = useProjectStore((s) => s.openProject);
  const closeProject = useProjectStore((s) => s.closeProject);
  const refreshActiveProject = useProjectStore((s) => s.refreshActiveProject);
  const clearError = useProjectStore((s) => s.clearError);
  const clearNotice = useProjectStore((s) => s.clearNotice);
  const clearFeedback = useProjectStore((s) => s.clearFeedback);

  const [showCreateForm, setShowCreateForm] = useState(false);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const handleCreate = async (input: CreateProjectInput) => {
    const created = await createProject(input);
    if (created) {
      setShowCreateForm(false);
      onOpenProjectWorkspace();
    }
  };

  const handleOpen = async (projectId: string) => {
    if (activeProject?.config.id === projectId) {
      await refreshActiveProject();
      onOpenProjectWorkspace();
      return;
    }
    const opened = await openProject(projectId);
    if (opened) {
      onOpenProjectWorkspace();
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-app)]">
      <PageHeader
        title="Library"
        description="Manage local SenZ Studio projects stored in your hybrid SQLite workspace."
        badge={
          <Badge tone="neutral">
            <span className="tabular-nums">{projects.length}</span>{" "}
            {projects.length === 1 ? "Project" : "Projects"}
          </Badge>
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={isLoadingProjects || isMutating}
              onClick={() => void loadProjects()}
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" strokeWidth={1.7} />}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isMutating}
              onClick={() => {
                clearFeedback();
                setShowCreateForm((prev) => !prev);
              }}
              leadingIcon={<FolderPlus className="h-3.5 w-3.5" strokeWidth={1.7} />}
            >
              New Project
            </Button>
          </>
        }
      />

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-5">
          {/* Error & Success Feedback */}
          <FeedbackBanner
            error={error}
            notice={notice}
            onDismissError={clearError}
            onDismissNotice={clearNotice}
            onRetry={() => void loadProjects()}
          />

          {/* Inline Create Project Form */}
          {showCreateForm ? (
            <CreateProjectForm
              isSubmitting={isMutating}
              onSubmit={handleCreate}
              onCancel={() => setShowCreateForm(false)}
            />
          ) : null}

          {/* Loading State */}
          {isLoadingProjects && projects.length === 0 ? (
            <div
              role="status"
              className="flex flex-col items-center justify-center gap-2.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] py-14 text-center"
            >
              <Loader2
                className="h-5 w-5 animate-spin text-[var(--accent-primary-bright)]"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Loading local projects...
              </p>
            </div>
          ) : null}

          {/* Empty State */}
          {!isLoadingProjects && projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)]/65 px-6 py-14 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)]">
                <FolderOpen
                  className="h-5 w-5 text-[var(--text-secondary)]"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </div>
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                  No local projects yet
                </h2>
                <p className="mt-1 max-w-md text-[12px] leading-5 text-[var(--text-secondary)]">
                  Create your first local Video Ranking project. Each project stores its own SQLite
                  database and backups cleanly on your Mac.
                </p>
              </div>
              {!showCreateForm ? (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setShowCreateForm(true)}
                  leadingIcon={<FolderPlus className="h-3.5 w-3.5" strokeWidth={1.7} />}
                >
                  Create First Project
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* Recent Projects Grid */}
          {projects.length > 0 ? (
            <section aria-labelledby="recent-projects-heading" className="space-y-3">
              <h2
                id="recent-projects-heading"
                className="text-[12.5px] font-semibold text-[var(--text-secondary)]"
              >
                Recently Opened Projects
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {projects.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    isActive={activeProject?.config.id === project.id}
                    isBusy={isMutating}
                    onOpen={() => void handleOpen(project.id)}
                    onClose={() => void closeProject()}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
