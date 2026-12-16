import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Loader2, LogOut, Plus, Save, Sparkles } from "lucide-react";
import type { AppRouteId } from "../../app/navigation";
import { Badge } from "../../components/ui/Badge";
import { FeedbackBanner } from "../../components/ui/FeedbackBanner";
import { isTauriRuntime } from "../../lib/ipc/client";
import type { MediaAsset } from "../../lib/schemas/media";
import { formatFpsLabel, type CreateProjectInput } from "../../lib/schemas/project";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_HEADER_STYLE,
  parseProjectSettings,
  parseRankingHeaderStyle,
  type ProjectSettings,
  type RankingClip,
  type RankingHeaderStyle,
} from "../../lib/schemas/ranking";
import { useDraftRankingStore } from "../../stores/draftRankingStore";
import { usePlaybackStore } from "../../stores/playbackStore";
import { useProjectStore } from "../../stores/projectStore";
import { CreateProjectForm } from "../projects/CreateProjectForm";
import { MainVideoSettings } from "./main-settings/MainVideoSettings";
import { ProjectMediaStrip } from "./ProjectMediaStrip";
import { RankingClipCard } from "./RankingClipCard";
import { RankingPreviewPanel } from "./RankingPreviewPanel";
import { RecentlyCreatedDrawer } from "./RecentlyCreatedDrawer";

interface VideoRankingPageProps {
  onNavigate?: (route: AppRouteId) => void;
}

const DEFAULT_VIDEO_HEIGHT = 80;
const DEFAULT_BACKGROUND_COLOR = "#2B2A2A";
const EMPTY_MEDIA_ASSETS: readonly MediaAsset[] = [];
const EMPTY_RANKING_CLIPS: readonly RankingClip[] = [];

export function VideoRankingPage({ onNavigate }: VideoRankingPageProps) {
  // Narrow atomic selectors avoid unnecessary page re-renders when unrelated activeProject fields change
  const activeProjectId = useProjectStore((s) => s.activeProject?.config.id ?? null);
  const activeProjectName = useProjectStore((s) => s.activeProject?.config.name ?? null);
  const activeProjectWidth = useProjectStore((s) => s.activeProject?.config.width ?? 1080);
  const activeProjectHeight = useProjectStore((s) => s.activeProject?.config.height ?? 1920);
  const activeProjectFps = useProjectStore((s) => s.activeProject?.config.fps ?? null);
  const activeConfigUpdatedAt = useProjectStore((s) => s.activeProject?.config.updated_at ?? null);
  const activeRankingUpdatedAt = useProjectStore(
    (s) => s.activeProject?.ranking_config.updated_at ?? null,
  );
  const activeMediaAssets = useProjectStore(
    (s) => s.activeProject?.media_assets ?? EMPTY_MEDIA_ASSETS,
  );
  const activeRankingClips = useProjectStore(
    (s) => s.activeProject?.ranking_clips ?? EMPTY_RANKING_CLIPS,
  );
  const isMutating = useProjectStore((s) => s.isMutating);
  const error = useProjectStore((s) => s.error);
  const notice = useProjectStore((s) => s.notice);
  const saveTemporaryDraftAsProject = useProjectStore((s) => s.saveTemporaryDraftAsProject);
  const saveDraft = useProjectStore((s) => s.saveDraft);
  const closeProject = useProjectStore((s) => s.closeProject);
  const refreshActiveProject = useProjectStore((s) => s.refreshActiveProject);
  const addRankingSlot = useProjectStore((s) => s.addRankingSlot);
  const reorderRankingSlots = useProjectStore((s) => s.reorderRankingSlots);
  const deleteRankingSlot = useProjectStore((s) => s.deleteRankingSlot);
  const clearError = useProjectStore((s) => s.clearError);
  const clearNotice = useProjectStore((s) => s.clearNotice);

  // Explicit temporary draft session state (strictly separate from persisted activeProject)
  const draftTitle = useDraftRankingStore((s) => s.title);
  const draftTitleStyle = useDraftRankingStore((s) => s.titleStyle);
  const draftProjectSettings = useDraftRankingStore((s) => s.projectSettings);
  const draftVideoHeight = useDraftRankingStore((s) => s.videoHeightPercent);
  const draftBackgroundColor = useDraftRankingStore((s) => s.backgroundColor);
  const draftEnableCaption = useDraftRankingStore((s) => s.enableCaption);
  const draftCustomPlaybackOrder = useDraftRankingStore((s) => s.customPlaybackOrder);
  const draftPlaybackMode = useDraftRankingStore((s) => s.playbackMode);
  const draftMediaAssets = useDraftRankingStore((s) => s.mediaAssets);
  const draftClips = useDraftRankingStore((s) => s.clips);
  const setDraftTitle = useDraftRankingStore((s) => s.setTitle);
  const setDraftTitleStyle = useDraftRankingStore((s) => s.setTitleStyle);
  const setDraftProjectSettings = useDraftRankingStore((s) => s.setProjectSettings);
  const setDraftVideoHeight = useDraftRankingStore((s) => s.setVideoHeightPercent);
  const setDraftBackgroundColor = useDraftRankingStore((s) => s.setBackgroundColor);
  const setDraftEnableCaption = useDraftRankingStore((s) => s.setEnableCaption);
  const setDraftCustomPlaybackOrder = useDraftRankingStore((s) => s.setCustomPlaybackOrder);
  const setDraftPlaybackMode = useDraftRankingStore((s) => s.setPlaybackMode);
  const addDraftSlot = useDraftRankingStore((s) => s.addSlot);
  const reorderDraftSlots = useDraftRankingStore((s) => s.reorderSlots);
  const deleteDraftSlot = useDraftRankingStore((s) => s.deleteSlot);
  const resetDraft = useDraftRankingStore((s) => s.resetDraft);

  const selectedClipId = usePlaybackStore((s) => s.selectedClipId);
  const selectClip = usePlaybackStore((s) => s.selectClip);
  const clearPlaybackForClip = usePlaybackStore((s) => s.clearPlaybackForClip);
  const resetPlayback = usePlaybackStore((s) => s.resetPlayback);

  const isTemporarySession = activeProjectId === null;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerShowCreate, setDrawerShowCreate] = useState(false);
  const [showSaveDraftModal, setShowSaveDraftModal] = useState(false);

  // Active-project controlled form state (only used when activeProjectId !== null)
  const [projectRankingTitle, setProjectRankingTitle] = useState(
    () => useProjectStore.getState().activeProject?.ranking_config.title_text ?? "",
  );
  const [projectTitleStyle, setProjectTitleStyle] = useState<RankingHeaderStyle>(() => {
    const initial = useProjectStore.getState().activeProject;
    return initial
      ? parseRankingHeaderStyle(initial.ranking_config.title_style_json)
      : DEFAULT_RANKING_HEADER_STYLE;
  });
  const [projectSettings, setProjectSettings] = useState<ProjectSettings>(() => {
    const initial = useProjectStore.getState().activeProject;
    return initial ? parseProjectSettings(initial.config.settings_json) : DEFAULT_PROJECT_SETTINGS;
  });
  const [projectVideoHeight, setProjectVideoHeight] = useState(
    () =>
      useProjectStore.getState().activeProject?.ranking_config.video_height_percent ??
      DEFAULT_VIDEO_HEIGHT,
  );
  const [projectBackgroundColor, setProjectBackgroundColor] = useState(
    () =>
      useProjectStore.getState().activeProject?.config.background_color ??
      DEFAULT_BACKGROUND_COLOR,
  );
  const [projectEnableCaption, setProjectEnableCaption] = useState(
    () => useProjectStore.getState().activeProject?.ranking_config.enable_caption ?? false,
  );
  const [projectCustomPlaybackOrder, setProjectCustomPlaybackOrder] = useState(
    () => useProjectStore.getState().activeProject?.ranking_config.custom_playback_order ?? true,
  );
  const [projectPlaybackMode, setProjectPlaybackMode] = useState<"manual" | "shuffle">(
    () => useProjectStore.getState().activeProject?.ranking_config.playback_mode ?? "manual",
  );

  const slotFlushersRef = useRef<Map<string, () => Promise<void>>>(new Map());

  const registerFlushPendingSave = useCallback(
    (clipId: string, flushFn: () => Promise<void>) => {
      slotFlushersRef.current.set(clipId, flushFn);
      return () => {
        slotFlushersRef.current.delete(clipId);
      };
    },
    [],
  );

  // Sync active project state from Rust once on mount when inside the Tauri desktop runtime
  useEffect(() => {
    if (!useProjectStore.getState().activeProject && isTauriRuntime()) {
      void refreshActiveProject();
    }
  }, [refreshActiveProject]);

  // Hydrate persisted project form controls ONLY when switching projects or after a saved draft update,
  // so importing media or editing ranking slots never overwrites unsaved title/settings edits.
  useEffect(() => {
    const current = useProjectStore.getState().activeProject;
    if (!current) {
      setProjectRankingTitle("");
      setProjectTitleStyle(DEFAULT_RANKING_HEADER_STYLE);
      setProjectSettings(DEFAULT_PROJECT_SETTINGS);
      setProjectVideoHeight(DEFAULT_VIDEO_HEIGHT);
      setProjectBackgroundColor(DEFAULT_BACKGROUND_COLOR);
      setProjectEnableCaption(false);
      setProjectCustomPlaybackOrder(true);
      setProjectPlaybackMode("manual");
      return;
    }

    setShowSaveDraftModal(false);
    setProjectRankingTitle(current.ranking_config.title_text);
    setProjectTitleStyle(parseRankingHeaderStyle(current.ranking_config.title_style_json));
    setProjectSettings(parseProjectSettings(current.config.settings_json));
    setProjectVideoHeight(current.ranking_config.video_height_percent);
    setProjectBackgroundColor(current.config.background_color);
    setProjectEnableCaption(current.ranking_config.enable_caption);
    setProjectCustomPlaybackOrder(current.ranking_config.custom_playback_order);
    setProjectPlaybackMode(current.ranking_config.playback_mode);
  }, [activeConfigUpdatedAt, activeProjectId, activeRankingUpdatedAt]);

  const currentAssets = isTemporarySession ? draftMediaAssets : activeMediaAssets;

  const assetsById = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const asset of currentAssets) {
      map.set(asset.id, asset);
    }
    return map;
  }, [currentAssets]);

  const currentClips = useMemo(() => {
    const raw = isTemporarySession ? draftClips : activeRankingClips;
    return [...raw].sort((a, b) => a.rank_number - b.rank_number);
  }, [activeRankingClips, draftClips, isTemporarySession]);

  const effectiveSelectedClipId = useMemo(() => {
    if (selectedClipId && currentClips.some((clip) => clip.id === selectedClipId)) {
      return selectedClipId;
    }
    return currentClips[0]?.id ?? null;
  }, [currentClips, selectedClipId]);

  useEffect(() => {
    resetPlayback();
  }, [activeProjectId, resetPlayback]);

  const handleCloseActiveProject = async () => {
    resetPlayback();
    const closed = await closeProject();
    if (closed) {
      resetDraft();
    }
  };

  const handlePlaybackModeChange = useCallback(
    (nextMode: "manual" | "shuffle") => {
      if (isTemporarySession) {
        setDraftPlaybackMode(nextMode);
      } else {
        setProjectPlaybackMode(nextMode);
      }
    },
    [isTemporarySession, setDraftPlaybackMode],
  );

  const handleReorderPlaybackOrder = useCallback(
    (orderedIds: readonly string[]) => {
      if (isTemporarySession) {
        reorderDraftSlots(orderedIds, false);
        return;
      }
      void reorderRankingSlots(orderedIds, false);
    },
    [isTemporarySession, reorderDraftSlots, reorderRankingSlots],
  );

  const handleSelectClip = useCallback(
    (clipId: string) => {
      if (clipId) {
        selectClip(clipId);
      }
    },
    [selectClip],
  );

  // Read authoritative latest clip ordering from store state inside the click handler so
  // `handleMoveClipUp` / `handleMoveClipDown` stay referentially stable across all clip edits
  // and never defeat `React.memo(RankingClipCard)`.
  const handleMoveClipByDelta = useCallback(
    async (clipId: string, delta: -1 | 1) => {
      if (!clipId) {
        return;
      }
      const raw = isTemporarySession
        ? useDraftRankingStore.getState().clips
        : (useProjectStore.getState().activeProject?.ranking_clips ?? EMPTY_RANKING_CLIPS);
      const sorted = [...raw].sort((a, b) => a.rank_number - b.rank_number);
      const index = sorted.findIndex((clip) => clip.id === clipId);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= sorted.length) {
        return;
      }
      const ids = sorted.map((clip) => clip.id);
      const currentId = ids[index]!;
      ids[index] = ids[target]!;
      ids[target] = currentId;

      if (isTemporarySession) {
        reorderDraftSlots(ids, true);
        return;
      }
      await reorderRankingSlots(ids, true);
    },
    [isTemporarySession, reorderDraftSlots, reorderRankingSlots],
  );

  const handleMoveClipUp = useCallback(
    (clipId: string) => {
      void handleMoveClipByDelta(clipId, -1);
    },
    [handleMoveClipByDelta],
  );

  const handleMoveClipDown = useCallback(
    (clipId: string) => {
      void handleMoveClipByDelta(clipId, 1);
    },
    [handleMoveClipByDelta],
  );

  const handleDeleteSlot = useCallback(
    (clipId: string) => {
      clearPlaybackForClip(clipId);
      if (isTemporarySession) {
        deleteDraftSlot(clipId);
        return;
      }
      void deleteRankingSlot(clipId);
    },
    [clearPlaybackForClip, deleteDraftSlot, deleteRankingSlot, isTemporarySession],
  );

  const handleAddSlot = () => {
    if (isTemporarySession) {
      addDraftSlot();
      return;
    }
    void addRankingSlot();
  };

  const flushAllPendingSlotEdits = async () => {
    for (const flush of slotFlushersRef.current.values()) {
      await flush();
    }
  };

  const handleSaveAsDraftClick = async () => {
    await flushAllPendingSlotEdits();

    if (isTemporarySession) {
      clearError();
      setShowSaveDraftModal(true);
      return;
    }

    const normalizedColor = projectBackgroundColor.trim().toUpperCase();
    await saveDraft({
      ranking_title: projectRankingTitle,
      title_style: projectTitleStyle,
      project_settings: projectSettings,
      video_height_percent: projectVideoHeight,
      background_color: normalizedColor,
      enable_caption: projectEnableCaption,
      custom_playback_order: projectCustomPlaybackOrder,
      playback_mode: projectPlaybackMode,
    });
  };

  const handleCreateProjectFromDraft = async (projectInput: CreateProjectInput) => {
    await flushAllPendingSlotEdits();
    const payload = useDraftRankingStore.getState().buildCreateProjectPayload(projectInput);
    const created = await saveTemporaryDraftAsProject(payload);
    if (created) {
      // Only clear temporary draft AFTER SQLite persistence succeeds!
      // Rust already revoked temporary draft grants during project promotion.
      resetDraft({ revokeGrants: false });
      setShowSaveDraftModal(false);
    }
  };

  const rankingTitle = isTemporarySession ? draftTitle : projectRankingTitle;
  const rankingHeaderStyle = isTemporarySession ? draftTitleStyle : projectTitleStyle;
  const activeProjectSettings = isTemporarySession ? draftProjectSettings : projectSettings;
  const videoHeightPercent = isTemporarySession ? draftVideoHeight : projectVideoHeight;
  const backgroundColor = isTemporarySession ? draftBackgroundColor : projectBackgroundColor;
  const enableCaption = isTemporarySession ? draftEnableCaption : projectEnableCaption;
  const customPlaybackOrder = isTemporarySession
    ? draftCustomPlaybackOrder
    : projectCustomPlaybackOrder;
  const playbackMode = isTemporarySession ? draftPlaybackMode : projectPlaybackMode;

  const previewWidth = activeProjectWidth;
  const previewHeight = activeProjectHeight;
  const previewFps = activeProjectFps ? formatFpsLabel(activeProjectFps) : "30 fps";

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
            {activeProjectName !== null ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <Badge tone="primary">
                  <span className="max-w-[180px] truncate">{activeProjectName}</span>
                </Badge>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => void handleCloseActiveProject()}
                  title="Close active project"
                  aria-label="Close active project"
                  className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <Badge tone="ranking">Unsaved Draft</Badge>
            )}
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

            {/* Compact Collapsible Project Media Asset Library (always available in draft & project modes) */}
            <ProjectMediaStrip
              projectName={activeProjectName}
              isTemporarySession={isTemporarySession}
              assets={currentAssets}
              rankingClips={currentClips}
            />

            {/* Global Main Video Settings (1. Video Ranking Title, 2. General Setting, 3. Playback Order) */}
            <MainVideoSettings
              rankingTitle={rankingTitle}
              headerStyle={rankingHeaderStyle}
              projectSettings={activeProjectSettings}
              videoHeightPercent={videoHeightPercent}
              backgroundColor={backgroundColor}
              enableCaption={enableCaption}
              customPlaybackOrder={customPlaybackOrder}
              playbackMode={playbackMode}
              rankingClips={currentClips}
              assetsById={assetsById}
              disabled={isMutating}
              onRankingTitleChange={isTemporarySession ? setDraftTitle : setProjectRankingTitle}
              onHeaderStyleChange={isTemporarySession ? setDraftTitleStyle : setProjectTitleStyle}
              onProjectSettingsChange={
                isTemporarySession ? setDraftProjectSettings : setProjectSettings
              }
              onVideoHeightChange={isTemporarySession ? setDraftVideoHeight : setProjectVideoHeight}
              onBackgroundColorChange={
                isTemporarySession ? setDraftBackgroundColor : setProjectBackgroundColor
              }
              onEnableCaptionChange={
                isTemporarySession ? setDraftEnableCaption : setProjectEnableCaption
              }
              onCustomPlaybackOrderChange={
                isTemporarySession ? setDraftCustomPlaybackOrder : setProjectCustomPlaybackOrder
              }
              onPlaybackModeChange={handlePlaybackModeChange}
              onReorderPlaybackOrder={handleReorderPlaybackOrder}
            />

            {/* 4. Individual Ranking Clip Cards */}
            <div key={activeProjectId ?? "temp-draft-session"} className="flex flex-col gap-4">
              {currentClips.map((clip, index) => (
                <RankingClipCard
                  key={clip.id}
                  rankNumber={clip.rank_number}
                  totalSlots={currentClips.length}
                  defaultExpanded={index === 0}
                  isSelected={clip.id === effectiveSelectedClipId}
                  projectId={activeProjectId}
                  clip={clip}
                  isTemporarySession={isTemporarySession}
                  assignedAsset={
                    clip.media_asset_id ? (assetsById.get(clip.media_asset_id) ?? null) : null
                  }
                  projectAssets={currentAssets}
                  globalBackground={activeProjectSettings.canvas_background}
                  globalBackgroundColor={backgroundColor}
                  canMoveUp={index > 0}
                  canMoveDown={index < currentClips.length - 1}
                  canDelete={currentClips.length > 1}
                  onSelect={handleSelectClip}
                  onMoveUp={handleMoveClipUp}
                  onMoveDown={handleMoveClipDown}
                  onDelete={handleDeleteSlot}
                  registerFlushPendingSave={registerFlushPendingSave}
                />
              ))}
            </div>

            {/* 5. Add More Video (Full-width dashed action bar matching Screenshot 5) */}
            <button
              type="button"
              disabled={isMutating}
              onClick={handleAddSlot}
              title="Add a new Video Ranking slot"
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-panel)]/70 py-3.5 text-[12.5px] font-medium text-[var(--accent-primary-bright)] transition-colors hover:bg-[var(--bg-hover)]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              <span>Add More Video</span>
            </button>

            {/* Inline Project Creation Form when Saving a Project-less Draft */}
            {isTemporarySession && showSaveDraftModal ? (
              <div role="region" aria-label="Save Draft as New Project">
                <CreateProjectForm
                  compact
                  isSubmitting={isMutating}
                  initialName={draftTitle.trim()}
                  titleLabel="Save Draft as New Project"
                  submitLabel="Create & Save Draft"
                  onSubmit={handleCreateProjectFromDraft}
                  onCancel={() => setShowSaveDraftModal(false)}
                />
              </div>
            ) : null}

            {/* 6. Save as Draft & 7. Generate Video Ranking (Bottom Action Bar matching Screenshot 5) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => void handleSaveAsDraftClick()}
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
        backgroundColor={backgroundColor}
        videoHeightPercent={videoHeightPercent}
        rankingTitle={rankingTitle}
        headerStyle={rankingHeaderStyle}
        projectSettings={activeProjectSettings}
        customPlaybackOrder={customPlaybackOrder}
        playbackMode={playbackMode}
        clips={currentClips}
        assetsById={assetsById}
        projectId={activeProjectId}
        isTemporarySession={isTemporarySession}
      />
    </div>
  );
}
