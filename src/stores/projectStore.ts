import { create } from "zustand";
import { IpcError, isTauriRuntime, normalizeIpcError } from "../lib/ipc/client";
import * as mediaIpc from "../lib/ipc/media";
import * as projectIpc from "../lib/ipc/projects";
import type {
  ImportLocalMediaInput,
  ImportedMediaItem,
  MediaAsset,
  RejectedLocalMedia,
  ValidatedLocalMedia,
} from "../lib/schemas/media";
import type {
  CreateProjectInput,
  ProjectDetails,
  ProjectRegistryEntry,
  SaveProjectDraftInput,
} from "../lib/schemas/project";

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

export interface ProjectStoreState {
  projects: ProjectRegistryEntry[];
  activeProject: ProjectDetails | null;
  hasLoadedProjects: boolean;
  isLoadingProjects: boolean;
  isMutating: boolean;
  isImportingMedia: boolean;
  error: IpcError | null;
  notice: string | null;

  loadProjects: (limit?: number) => Promise<void>;
  refreshActiveProject: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<ProjectDetails | null>;
  openProject: (projectId: string) => Promise<ProjectDetails | null>;
  closeProject: () => Promise<boolean>;
  saveDraft: (input: SaveProjectDraftInput) => Promise<ProjectDetails | null>;
  importLocalMedia: (input?: ImportLocalMediaInput) => Promise<LocalMediaSelectionOutcome>;
  relinkProjectMedia: (assetId: string) => Promise<MediaAsset | null>;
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

const INITIAL_STATE = {
  projects: [] as ProjectRegistryEntry[],
  activeProject: null as ProjectDetails | null,
  hasLoadedProjects: false,
  isLoadingProjects: false,
  isMutating: false,
  isImportingMedia: false,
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

  openProject: async (projectId) => {
    set({ isMutating: true, error: null, notice: null });
    try {
      const details = await projectIpc.openProject(projectId);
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
