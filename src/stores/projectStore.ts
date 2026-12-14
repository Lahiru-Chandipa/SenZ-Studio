import { create } from "zustand";
import { IpcError, isTauriRuntime, normalizeIpcError } from "../lib/ipc/client";
import * as mediaIpc from "../lib/ipc/media";
import * as projectIpc from "../lib/ipc/projects";
import * as rankingIpc from "../lib/ipc/ranking";
import type {
  ImportLocalMediaInput,
  ImportedMediaItem,
  MediaAsset,
  MediaKind,
  RejectedLocalMedia,
  ValidatedLocalMedia,
} from "../lib/schemas/media";
import type {
  CreateProjectFromDraftInput,
  CreateProjectInput,
  ProjectDetails,
  ProjectRegistryEntry,
  SaveProjectDraftInput,
} from "../lib/schemas/project";
import type {
  RankingClip,
  RankingClipProperties,
  RemoveProjectMediaOutcome,
  UpdateRankingClipInput,
} from "../lib/schemas/ranking";
import { usePlaybackStore } from "./playbackStore";

export type LocalMediaSelectionOutcome =
  | { mode: "cancelled" }
  | {
      mode: "persisted";
      projectName: string;
      imported: ImportedMediaItem[];
      rejected: RejectedLocalMedia[];
    }
  | {
      mode: "temporary";
      accepted: ValidatedLocalMedia[];
      rejected: RejectedLocalMedia[];
    }
  | {
      mode: "error";
      error: IpcError;
    };

export type SlotMediaImportOutcome =
  | { mode: "cancelled" }
  | {
      mode: "assigned";
      projectName: string;
      imported: ImportedMediaItem[];
      rejected: RejectedLocalMedia[];
      updatedClip: RankingClip | null;
    }
  | {
      mode: "error";
      error: IpcError;
    };

export interface ProjectStoreState {
  projects: ProjectRegistryEntry[];
  activeProject: ProjectDetails | null;
  hasLoadedProjects: boolean;
  isLoadingProjects: boolean;
  isMutating: boolean;
  isImportingMedia: boolean;
  mutatingSlotIds: Record<string, boolean>;
  error: IpcError | null;
  notice: string | null;

  loadProjects: (limit?: number) => Promise<void>;
  refreshActiveProject: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<ProjectDetails | null>;
  saveTemporaryDraftAsProject: (
    input: CreateProjectFromDraftInput,
  ) => Promise<ProjectDetails | null>;
  openProject: (projectId: string) => Promise<ProjectDetails | null>;
  closeProject: () => Promise<boolean>;
  saveDraft: (input: SaveProjectDraftInput) => Promise<ProjectDetails | null>;
  importLocalMedia: (input?: ImportLocalMediaInput) => Promise<LocalMediaSelectionOutcome>;
  relinkProjectMedia: (assetId: string) => Promise<MediaAsset | null>;
  removeProjectMediaAsset: (
    assetId: string,
    unassignRankingSlots?: boolean,
  ) => Promise<RemoveProjectMediaOutcome | null>;
  removeAllProjectMediaAssets: (
    unassignRankingSlots?: boolean,
  ) => Promise<RemoveProjectMediaOutcome | null>;
  addRankingSlot: () => Promise<RankingClip[] | null>;
  assignMediaToSlot: (clipId: string, mediaAssetId: string | null) => Promise<RankingClip | null>;
  importAndAssignMediaToSlot: (
    clipId: string,
    allowedKinds?: readonly MediaKind[],
  ) => Promise<SlotMediaImportOutcome>;
  updateRankingSlot: (
    input: UpdateRankingClipInput,
    options?: { silentNotice?: boolean },
  ) => Promise<RankingClip | null>;
  /** Optimistically updates a slot's visual/label fields in memory for instant live preview without SQLite keystroke writes. */
  patchRankingSlotLocal: (
    clipId: string,
    patch: { title_text?: string; properties?: RankingClipProperties },
  ) => void;
  reorderRankingSlots: (
    orderedClipIds: readonly string[],
    updateRankNumbers?: boolean,
  ) => Promise<RankingClip[] | null>;
  deleteRankingSlot: (clipId: string) => Promise<RankingClip[] | null>;
  upsertProjectMediaAssets: (assets: readonly MediaAsset[]) => void;
  replaceProjectMediaAsset: (updated: MediaAsset) => void;
  clearError: () => void;
  clearNotice: () => void;
  clearFeedback: () => void;
  reset: () => void;
}

function upsertProjectSummaryFirst(
  existing: readonly ProjectRegistryEntry[],
  updated: ProjectRegistryEntry,
): ProjectRegistryEntry[] {
  const withoutDuplicate = existing.filter((item) => item.id !== updated.id);
  return [updated, ...withoutDuplicate];
}

function mergeMediaAssetsNewestFirst(
  existing: readonly MediaAsset[],
  incoming: readonly MediaAsset[],
): MediaAsset[] {
  const incomingIds = new Set(incoming.map((asset) => asset.id));
  const remaining = existing.filter((asset) => !incomingIds.has(asset.id));
  return [...incoming, ...remaining];
}

function replaceSingleRankingClip(
  existing: readonly RankingClip[],
  updated: RankingClip,
): RankingClip[] {
  const found = existing.some((clip) => clip.id === updated.id);
  if (!found) {
    return [...existing, updated].sort((a, b) => a.rank_number - b.rank_number);
  }
  return existing.map((clip) => (clip.id === updated.id ? updated : clip));
}

function setSlotMutating(
  prev: Record<string, boolean>,
  clipId: string,
  busy: boolean,
): Record<string, boolean> {
  if (busy) {
    return { ...prev, [clipId]: true };
  }
  const next = { ...prev };
  delete next[clipId];
  return next;
}

const INITIAL_STATE = {
  projects: [] as ProjectRegistryEntry[],
  activeProject: null as ProjectDetails | null,
  hasLoadedProjects: false,
  isLoadingProjects: false,
  isMutating: false,
  isImportingMedia: false,
  mutatingSlotIds: {} as Record<string, boolean>,
  error: null as IpcError | null,
  notice: null as string | null,
};

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  ...INITIAL_STATE,

  loadProjects: async (limit) => {
    set({ isLoadingProjects: true, error: null });
    try {
      const projects = await projectIpc.listProjects(limit);
      set({
        projects,
        hasLoadedProjects: true,
        isLoadingProjects: false,
      });
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        hasLoadedProjects: true,
        isLoadingProjects: false,
      });
    }
  },

  refreshActiveProject: async () => {
    try {
      const active = await projectIpc.getProjectDetails();
      set({ activeProject: active });
    } catch (err: unknown) {
      set({ error: normalizeIpcError(err) });
    }
  },

  createProject: async (input) => {
    set({ isMutating: true, error: null, notice: null });
    try {
      const details = await projectIpc.createProject(input);
      usePlaybackStore.getState().resetPlayback();
      set((state) => ({
        activeProject: details,
        projects: upsertProjectSummaryFirst(state.projects, details.summary),
        hasLoadedProjects: true,
        isMutating: false,
        notice: `Created project "${details.config.name}".`,
      }));
      return details;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  saveTemporaryDraftAsProject: async (input) => {
    set({ isMutating: true, error: null, notice: null });
    try {
      const details = await projectIpc.createProjectFromRankingDraft(input);
      usePlaybackStore.getState().resetPlayback();
      set((state) => ({
        activeProject: details,
        projects: upsertProjectSummaryFirst(state.projects, details.summary),
        hasLoadedProjects: true,
        isMutating: false,
        notice: `Saved draft as project "${details.config.name}".`,
      }));
      return details;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  openProject: async (projectId) => {
    set({ isMutating: true, error: null, notice: null });
    try {
      const details = await projectIpc.openProject(projectId);
      usePlaybackStore.getState().resetPlayback();
      set((state) => ({
        activeProject: details,
        projects: upsertProjectSummaryFirst(state.projects, details.summary),
        hasLoadedProjects: true,
        isMutating: false,
        notice: `Opened "${details.config.name}".`,
      }));
      return details;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  closeProject: async () => {
    set({ isMutating: true, error: null, notice: null });
    try {
      await projectIpc.closeProject();
      usePlaybackStore.getState().resetPlayback();
      set({
        activeProject: null,
        isMutating: false,
        notice: "Closed active project.",
      });
      return true;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return false;
    }
  },

  saveDraft: async (input) => {
    set({ isMutating: true, error: null, notice: null });
    try {
      const details = await projectIpc.saveProjectDraft(input);
      set((state) => ({
        activeProject: details,
        projects: upsertProjectSummaryFirst(state.projects, details.summary),
        isMutating: false,
        notice: `Saved draft for "${details.config.name}".`,
      }));
      return details;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  importLocalMedia: async (input) => {
    set({ isImportingMedia: true, error: null });
    try {
      // Ensure frontend active project is synced with Rust before deciding persist vs. temporary
      let currentActive = get().activeProject;
      if (!currentActive && isTauriRuntime()) {
        const synced = await projectIpc.getProjectDetails();
        if (synced) {
          set({ activeProject: synced });
          currentActive = synced;
        }
      }

      if (currentActive) {
        const outcome = await mediaIpc.importLocalMediaFiles(input);
        if (outcome.cancelled) {
          set({ isImportingMedia: false });
          return { mode: "cancelled" };
        }

        const projectName = currentActive.config.name;
        if (outcome.imported.length > 0) {
          const importedAssets = outcome.imported.map((item) => item.asset);
          const first = outcome.imported[0]!;
          const notice =
            outcome.imported.length === 1
              ? first.deduplicated
                ? `"${first.asset.display_name}" is already in "${projectName}" — reused existing Project Media asset.`
                : `Saved "${first.asset.display_name}" to "${projectName}" (Project Media).`
              : `Saved ${outcome.imported.length} media files to "${projectName}" (Project Media).`;

          set((state) => ({
            activeProject: state.activeProject
              ? {
                  ...state.activeProject,
                  media_assets: mergeMediaAssetsNewestFirst(
                    state.activeProject.media_assets,
                    importedAssets,
                  ),
                }
              : state.activeProject,
            isImportingMedia: false,
            notice,
            error:
              outcome.rejected[0] !== undefined
                ? new IpcError(outcome.rejected[0].code, outcome.rejected[0].message, false)
                : null,
          }));
        } else if (outcome.rejected[0] !== undefined) {
          const rejected = outcome.rejected[0];
          set({
            isImportingMedia: false,
            error: new IpcError(rejected.code, rejected.message, false),
          });
        } else {
          set({ isImportingMedia: false });
        }

        return {
          mode: "persisted",
          projectName,
          imported: outcome.imported,
          rejected: outcome.rejected,
        };
      }

      // No active project open: validate + probe only, explicitly reporting temporary selection
      const pickerInput =
        input !== undefined
          ? {
              ...(input.multiple !== undefined ? { multiple: input.multiple } : {}),
              ...(input.allowed_kinds !== undefined ? { allowed_kinds: input.allowed_kinds } : {}),
            }
          : undefined;
      const result = await mediaIpc.pickAndValidateLocalMedia(pickerInput);
      if (result.cancelled) {
        set({ isImportingMedia: false });
        return { mode: "cancelled" };
      }

      if (result.accepted.length === 0 && result.rejected[0] !== undefined) {
        const rejected = result.rejected[0];
        set({
          isImportingMedia: false,
          error: new IpcError(rejected.code, rejected.message, false),
        });
      } else {
        set({ isImportingMedia: false });
      }

      return {
        mode: "temporary",
        accepted: result.accepted,
        rejected: result.rejected,
      };
    } catch (err: unknown) {
      const normalized = normalizeIpcError(err);
      set({
        error: normalized,
        isImportingMedia: false,
      });
      return { mode: "error", error: normalized };
    }
  },

  relinkProjectMedia: async (assetId) => {
    set({ error: null });
    try {
      const updated = await mediaIpc.relinkMediaAsset(assetId);
      if (!updated) {
        return null;
      }
      set((state) => {
        if (!state.activeProject) {
          return { notice: `Relinked "${updated.display_name}" (SHA-256 verified).` };
        }
        const exists = state.activeProject.media_assets.some((a) => a.id === updated.id);
        const nextAssets = exists
          ? state.activeProject.media_assets.map((a) => (a.id === updated.id ? updated : a))
          : [updated, ...state.activeProject.media_assets];
        return {
          activeProject: {
            ...state.activeProject,
            media_assets: nextAssets,
          },
          notice: `Relinked "${updated.display_name}" (SHA-256 verified).`,
        };
      });
      return updated;
    } catch (err: unknown) {
      const normalized = normalizeIpcError(err);
      set({ error: normalized });
      return null;
    }
  },

  removeProjectMediaAsset: async (assetId, unassignRankingSlots = true) => {
    set({ isMutating: true, error: null });
    try {
      const targetName =
        get().activeProject?.media_assets.find((a) => a.id === assetId)?.display_name ?? "asset";
      const outcome = await mediaIpc.removeProjectMediaAsset({
        asset_id: assetId,
        unassign_ranking_slots: unassignRankingSlots,
      });

      const playback = usePlaybackStore.getState();
      if (outcome.affected_clip_ids.length > 0) {
        playback.stopMainPreviewPlayback();
      }
      for (const affectedClipId of outcome.affected_clip_ids) {
        if (playback.activePlaybackClipId === affectedClipId) {
          playback.setActivePlaybackClip(null);
        }
        if (playback.pendingPlayRequest?.clipId === affectedClipId) {
          playback.clearPendingPlay(playback.pendingPlayRequest.requestId);
        }
      }

      const notice =
        outcome.affected_clip_ids.length > 0
          ? `Removed "${targetName}" from Project Media and cleared ${outcome.affected_clip_ids.length} assigned ${outcome.affected_clip_ids.length === 1 ? "slot" : "slots"}. Original file on disk was not deleted.`
          : `Removed "${targetName}" from Project Media. Original file on disk was not deleted.`;

      set((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              media_assets: outcome.media_assets,
              ranking_clips: outcome.ranking_clips,
            }
          : state.activeProject,
        isMutating: false,
        notice,
      }));
      return outcome;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  removeAllProjectMediaAssets: async (unassignRankingSlots = true) => {
    set({ isMutating: true, error: null });
    try {
      const outcome = await mediaIpc.removeAllProjectMediaAssets({
        unassign_ranking_slots: unassignRankingSlots,
      });

      const playback = usePlaybackStore.getState();
      playback.stopMainPreviewPlayback();
      playback.setActivePlaybackClip(null);
      playback.clearPendingPlay();

      const removedCount = outcome.removed_asset_ids.length;
      const notice =
        removedCount === 0
          ? "Project Media is already empty."
          : outcome.affected_clip_ids.length > 0
            ? `Removed all ${removedCount} ${removedCount === 1 ? "asset" : "assets"} from Project Media and cleared ${outcome.affected_clip_ids.length} assigned ${outcome.affected_clip_ids.length === 1 ? "slot" : "slots"}. Original files on disk were not deleted.`
            : `Removed all ${removedCount} ${removedCount === 1 ? "asset" : "assets"} from Project Media. Original files on disk were not deleted.`;

      set((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              media_assets: outcome.media_assets,
              ranking_clips: outcome.ranking_clips,
            }
          : state.activeProject,
        isMutating: false,
        notice,
      }));
      return outcome;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  addRankingSlot: async () => {
    set({ isMutating: true, error: null });
    try {
      const clips = await rankingIpc.addRankingClip();
      const addedRank = clips[clips.length - 1]?.rank_number ?? clips.length;
      set((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              ranking_clips: clips,
            }
          : state.activeProject,
        isMutating: false,
        notice: `Added Video Rank ${addedRank}.`,
      }));
      return clips;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  assignMediaToSlot: async (clipId, mediaAssetId) => {
    set((state) => ({
      mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, true),
      error: null,
    }));
    try {
      const updated = await rankingIpc.assignMediaToRankingClip({
        clip_id: clipId,
        media_asset_id: mediaAssetId,
      });
      usePlaybackStore.getState().stopMainPreviewPlayback();
      set((state) => {
        if (!state.activeProject) {
          return {
            mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
          };
        }
        const assignedAsset = mediaAssetId
          ? state.activeProject.media_assets.find((a) => a.id === mediaAssetId)
          : null;
        const notice = mediaAssetId
          ? assignedAsset
            ? `Assigned "${assignedAsset.display_name}" to Video Rank ${updated.rank_number}.`
            : `Assigned media to Video Rank ${updated.rank_number}.`
          : `Removed media from Video Rank ${updated.rank_number}.`;
        return {
          activeProject: {
            ...state.activeProject,
            ranking_clips: replaceSingleRankingClip(state.activeProject.ranking_clips, updated),
          },
          mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
          notice,
        };
      });
      return updated;
    } catch (err: unknown) {
      const normalized = normalizeIpcError(err);
      set((state) => ({
        mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
        error: normalized,
      }));
      return null;
    }
  },

  importAndAssignMediaToSlot: async (clipId, allowedKinds) => {
    const active = get().activeProject;
    if (!active) {
      const err = new IpcError(
        "NOT_FOUND",
        "Open or create a project before assigning media to a ranking slot.",
        false,
      );
      set({ error: err });
      return { mode: "error", error: err };
    }

    set((state) => ({
      isImportingMedia: true,
      mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, true),
      error: null,
    }));
    try {
      const outcome = await rankingIpc.importAndAssignMediaToRankingClip({
        clip_id: clipId,
        ...(allowedKinds && allowedKinds.length > 0 ? { allowed_kinds: [...allowedKinds] } : {}),
      });
      if (outcome.cancelled) {
        set((state) => ({
          isImportingMedia: false,
          mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
        }));
        return { mode: "cancelled" };
      }

      const projectName = active.config.name;
      const importedAssets = outcome.imported.map((item) => item.asset);
      const firstImported = outcome.imported[0];
      const firstRejected = outcome.rejected[0];

      set((state) => {
        if (!state.activeProject) {
          return {
            isImportingMedia: false,
            mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
          };
        }
        const nextMediaAssets =
          importedAssets.length > 0
            ? mergeMediaAssetsNewestFirst(state.activeProject.media_assets, importedAssets)
            : state.activeProject.media_assets;
        const nextClips = outcome.updated_clip
          ? replaceSingleRankingClip(state.activeProject.ranking_clips, outcome.updated_clip)
          : state.activeProject.ranking_clips;

        let notice: string | null = state.notice;
        if (firstImported && outcome.updated_clip) {
          notice = firstImported.deduplicated
            ? `Reused "${firstImported.asset.display_name}" from "${projectName}" and assigned to Video Rank ${outcome.updated_clip.rank_number}.`
            : `Saved "${firstImported.asset.display_name}" to "${projectName}" and assigned to Video Rank ${outcome.updated_clip.rank_number}.`;
        }

        return {
          activeProject: {
            ...state.activeProject,
            media_assets: nextMediaAssets,
            ranking_clips: nextClips,
          },
          isImportingMedia: false,
          mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
          notice,
          error: firstRejected
            ? new IpcError(firstRejected.code, firstRejected.message, false)
            : null,
        };
      });

      return {
        mode: "assigned",
        projectName,
        imported: outcome.imported,
        rejected: outcome.rejected,
        updatedClip: outcome.updated_clip,
      };
    } catch (err: unknown) {
      const normalized = normalizeIpcError(err);
      set((state) => ({
        isImportingMedia: false,
        mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
        error: normalized,
      }));
      return { mode: "error", error: normalized };
    }
  },

  updateRankingSlot: async (input, options) => {
    set((state) => ({
      mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, input.clip_id, true),
      error: null,
    }));
    try {
      const updated = await rankingIpc.updateRankingClip(input);
      set((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              ranking_clips: replaceSingleRankingClip(state.activeProject.ranking_clips, updated),
            }
          : state.activeProject,
        mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, input.clip_id, false),
        ...(options?.silentNotice
          ? {}
          : { notice: `Updated Video Rank ${updated.rank_number} settings.` }),
      }));
      return updated;
    } catch (err: unknown) {
      const normalized = normalizeIpcError(err);
      set((state) => ({
        mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, input.clip_id, false),
        error: normalized,
      }));
      return null;
    }
  },

  patchRankingSlotLocal: (clipId, patch) => {
    set((state) => {
      if (!state.activeProject) {
        return state;
      }
      let changed = false;
      const nextClips = state.activeProject.ranking_clips.map((clip) => {
        if (clip.id !== clipId) {
          return clip;
        }
        changed = true;
        return {
          ...clip,
          ...(patch.title_text !== undefined ? { title_text: patch.title_text } : {}),
          ...(patch.properties !== undefined
            ? { properties_json: JSON.stringify(patch.properties) }
            : {}),
        };
      });
      if (!changed) {
        return state;
      }
      return {
        activeProject: {
          ...state.activeProject,
          ranking_clips: nextClips,
        },
      };
    });
  },

  reorderRankingSlots: async (orderedClipIds, updateRankNumbers = false) => {
    set({ isMutating: true, error: null });
    try {
      const clips = await rankingIpc.reorderRankingClips({
        ordered_clip_ids: [...orderedClipIds],
        update_rank_numbers: updateRankNumbers,
      });
      set((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              ranking_clips: clips,
            }
          : state.activeProject,
        isMutating: false,
        notice: updateRankNumbers ? "Updated ranking slot order." : "Updated playback order.",
      }));
      return clips;
    } catch (err: unknown) {
      set({
        error: normalizeIpcError(err),
        isMutating: false,
      });
      return null;
    }
  },

  deleteRankingSlot: async (clipId) => {
    set((state) => ({
      isMutating: true,
      mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, true),
      error: null,
    }));
    try {
      const clips = await rankingIpc.deleteRankingClip(clipId);
      set((state) => ({
        activeProject: state.activeProject
          ? {
              ...state.activeProject,
              ranking_clips: clips,
            }
          : state.activeProject,
        isMutating: false,
        mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
        notice: "Deleted ranking slot. Project Media assets were preserved.",
      }));
      return clips;
    } catch (err: unknown) {
      set((state) => ({
        error: normalizeIpcError(err),
        isMutating: false,
        mutatingSlotIds: setSlotMutating(state.mutatingSlotIds, clipId, false),
      }));
      return null;
    }
  },

  upsertProjectMediaAssets: (incoming) =>
    set((state) => {
      if (!state.activeProject || incoming.length === 0) {
        return state;
      }
      return {
        activeProject: {
          ...state.activeProject,
          media_assets: mergeMediaAssetsNewestFirst(state.activeProject.media_assets, incoming),
        },
      };
    }),

  replaceProjectMediaAsset: (updated) =>
    set((state) => {
      if (!state.activeProject) {
        return state;
      }
      const exists = state.activeProject.media_assets.some((a) => a.id === updated.id);
      const nextAssets = exists
        ? state.activeProject.media_assets.map((a) => (a.id === updated.id ? updated : a))
        : [updated, ...state.activeProject.media_assets];
      return {
        activeProject: {
          ...state.activeProject,
          media_assets: nextAssets,
        },
      };
    }),

  clearError: () => set({ error: null }),

  clearNotice: () => set({ notice: null }),

  clearFeedback: () => set({ error: null, notice: null }),

  reset: () => set({ ...INITIAL_STATE }),
}));
