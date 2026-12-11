import { useEffect, useState } from "react";
import { History, Loader2, LogOut, Plus, Save, Sparkles } from "lucide-react";
import type { AppRouteId } from "../../app/navigation";
import { Badge } from "../../components/ui/Badge";
import { FeedbackBanner } from "../../components/ui/FeedbackBanner";
import { isTauriRuntime } from "../../lib/ipc/client";
import { formatFpsLabel } from "../../lib/schemas/project";
import { useProjectStore } from "../../stores/projectStore";
import { GeneralSettingsSection } from "./GeneralSettingsSection";
import { PlaybackOrderSection } from "./PlaybackOrderSection";
import { ProjectMediaStrip } from "./ProjectMediaStrip";
import { RankingClipCard } from "./RankingClipCard";
import { RankingPreviewPanel } from "./RankingPreviewPanel";
import { RankingTitleSection } from "./RankingTitleSection";
import { RecentlyCreatedDrawer } from "./RecentlyCreatedDrawer";

interface VideoRankingPageProps {
  onNavigate?: (route: AppRouteId) => void;
}

const DEFAULT_VIDEO_HEIGHT = 80;
const DEFAULT_BACKGROUND_COLOR = "#2B2A2A";

export function VideoRankingPage({ onNavigate }: VideoRankingPageProps) {
  const activeProject = useProjectStore((s) => s.activeProject);
  const isMutating = useProjectStore((s) => s.isMutating);
  const error = useProjectStore((s) => s.error);
  const notice = useProjectStore((s) => s.notice);
  const createProject = useProjectStore((s) => s.createProject);
  const saveDraft = useProjectStore((s) => s.saveDraft);
  const closeProject = useProjectStore((s) => s.closeProject);
  const refreshActiveProject = useProjectStore((s) => s.refreshActiveProject);
  const clearError = useProjectStore((s) => s.clearError);
  const clearNotice = useProjectStore((s) => s.clearNotice);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerShowCreate, setDrawerShowCreate] = useState(false);

  const [rankingTitle, setRankingTitle] = useState(
    () => activeProject?.ranking_config.title_text ?? "",
  );
  const [videoHeightPercent, setVideoHeightPercent] = useState(
    () => activeProject?.ranking_config.video_height_percent ?? DEFAULT_VIDEO_HEIGHT,
  );
  const [backgroundColor, setBackgroundColor] = useState(
    () => activeProject?.config.background_color ?? DEFAULT_BACKGROUND_COLOR,
  );
  const [enableCaption, setEnableCaption] = useState(
    () => activeProject?.ranking_config.enable_caption ?? false,
  );
  const [customPlaybackOrder, setCustomPlaybackOrder] = useState(
    () => activeProject?.ranking_config.custom_playback_order ?? true,
  );
  const [playbackMode, setPlaybackMode] = useState<"manual" | "shuffle">(
    () => activeProject?.ranking_config.playback_mode ?? "manual",
  );

  // Sync active project state from Rust once on mount when inside the Tauri desktop runtime
  useEffect(() => {
    if (!useProjectStore.getState().activeProject && isTauriRuntime()) {
      void refreshActiveProject();
    }
  }, [refreshActiveProject]);

  // Hydrate form controls ONLY when switching projects or after a saved draft update,
  // so importing media into activeProject.media_assets never overwrites unsaved form edits.
  const activeProjectId = activeProject?.config.id ?? null;
  const activeRankingUpdatedAt = activeProject?.ranking_config.updated_at ?? null;
  useEffect(() => {
    const current = useProjectStore.getState().activeProject;
    if (!current) {
      setRankingTitle("");
      setVideoHeightPercent(DEFAULT_VIDEO_HEIGHT);
      setBackgroundColor(DEFAULT_BACKGROUND_COLOR);
      setEnableCaption(false);
      setCustomPlaybackOrder(true);
      setPlaybackMode("manual");
      return;
    }

    setRankingTitle(current.ranking_config.title_text);
    setVideoHeightPercent(current.ranking_config.video_height_percent);
    setBackgroundColor(current.config.background_color);
    setEnableCaption(current.ranking_config.enable_caption);
    setCustomPlaybackOrder(current.ranking_config.custom_playback_order);
    setPlaybackMode(current.ranking_config.playback_mode);
  }, [activeProjectId, activeRankingUpdatedAt]);

  const handleSaveAsDraft = async () => {
    const normalizedColor = backgroundColor.trim().toUpperCase();

    if (!activeProject) {
      const candidateName = rankingTitle.trim();
      if (!candidateName) {
        setDrawerShowCreate(true);
        setDrawerOpen(true);
        return;
      }

      const created = await createProject({
        name: candidateName,
        background_color: normalizedColor,
      });
      if (!created) {
        return;
      }
    }

    await saveDraft({
      ranking_title: rankingTitle,
      video_height_percent: videoHeightPercent,
      background_color: normalizedColor,
      enable_caption: enableCaption,
      custom_playback_order: customPlaybackOrder,
      playback_mode: playbackMode,
    });
  };

  const previewWidth = activeProject?.config.width ?? 1080;
  const previewHeight = activeProject?.config.height ?? 1920;
  const previewFps = activeProject ? formatFpsLabel(activeProject.config.fps) : "30 fps";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-app)] lg:flex-row">
      {/* Central Scrollable Editor Column (Screenshots 2-5 as one continuous interface) */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar matching Screenshots 2-5 */}
        <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="shrink-0 text-[14px] leading-5 font-semibold text-[var(--text-primary)]">
              Video Ranking
            </h1>
            {activeProject ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <Badge tone="primary">
                  <span className="max-w-[180px] truncate">{activeProject.config.name}</span>
                </Badge>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => void closeProject()}
                  title="Close active project"
                  aria-label="Close active project"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            aria-expanded={drawerOpen}
            onClick={() => {
              setDrawerShowCreate(false);
              setDrawerOpen((prev) => !prev);
            }}
            className={[
              "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-[11.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
              drawerOpen
                ? "border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] text-[var(--accent-primary-bright)]"
                : "border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--accent-primary-bright)] hover:bg-[var(--bg-hover)]",
            ].join(" ")}
          >
            <History className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>Recently Created</span>
          </button>
        </header>

        {/* Collapsible Recently Created & Quick Project Drawer */}
        <RecentlyCreatedDrawer
          open={drawerOpen}
          initialShowCreate={drawerShowCreate}
          onClose={() => {
            setDrawerOpen(false);
            setDrawerShowCreate(false);
          }}
          onOpenLibrary={() => onNavigate?.("library")}
        />

        {/* Continuous Scrollable Editor Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mx-auto flex max-w-[780px] flex-col gap-4 pb-8">
            <FeedbackBanner
              error={error}
              notice={notice}
              onDismissError={clearError}
              onDismissNotice={clearNotice}
            />

            {/* Active Project Media Assets (visible immediately on open/reopen with Import & Relink) */}
            {activeProject ? (
              <ProjectMediaStrip
                projectName={activeProject.config.name}
                assets={activeProject.media_assets}
              />
            ) : null}

            {/* 1. Video Ranking Title & Formatting Toolbar */}
            <RankingTitleSection
              title={rankingTitle}
              disabled={isMutating}
              onTitleChange={setRankingTitle}
            />

            {/* 2. General Setting */}
            <GeneralSettingsSection
              videoHeightPercent={videoHeightPercent}
              backgroundColor={backgroundColor}
              enableCaption={enableCaption}
              disabled={isMutating}
              onVideoHeightChange={setVideoHeightPercent}
              onBackgroundColorChange={setBackgroundColor}
              onEnableCaptionChange={setEnableCaption}
            />

            {/* 3. Playback Order */}
            <PlaybackOrderSection
              customPlaybackOrder={customPlaybackOrder}
              playbackMode={playbackMode}
              disabled={isMutating}
              onCustomPlaybackOrderChange={setCustomPlaybackOrder}
              onPlaybackModeChange={setPlaybackMode}
            />

            {/* 4. Individual Ranking Clip Cards (keyed by project so stale temporary selections never leak across projects) */}
            <div key={activeProjectId ?? "no-project"} className="flex flex-col gap-4">
              <RankingClipCard rankNumber={1} defaultExpanded />
              <RankingClipCard rankNumber={2} defaultExpanded={false} />
            </div>

            {/* 5. Add More Video (Full-width dashed action bar matching Screenshot 5) */}
            <button
              type="button"
              disabled
              title="Adding clips activates once local media import is implemented"
              className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-panel)]/70 py-3.5 text-[12.5px] font-medium text-[var(--accent-primary-bright)] opacity-70 cursor-not-allowed"
            >
              <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              <span>Add More Video</span>
            </button>

            {/* 6. Save as Draft & 7. Generate Video Ranking (Bottom Action Bar matching Screenshot 5) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => void handleSaveAsDraft()}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-[var(--accent-primary)] px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-[var(--accent-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isMutating ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{isMutating ? "Saving..." : "Save as Draft"}</span>
              </button>

              <button
                type="button"
                disabled
                title="Video export activates once the local FFmpeg render pipeline is implemented"
                style={{ background: "var(--accent-gradient)" }}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] px-5 text-[12.5px] font-semibold text-white shadow-lg opacity-60 cursor-not-allowed"
              >
                <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Generate Video Ranking</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed Right-Side Live Preview Panel */}
      <RankingPreviewPanel
        width={previewWidth}
        height={previewHeight}
        fpsLabel={previewFps}
      />
    </div>
  );
}
