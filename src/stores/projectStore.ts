import { create } from "zustand";
import { IpcError, normalizeIpcError } from "../lib/ipc/client";
import * as projectIpc from "../lib/ipc/projects";
import type {
  CreateProjectInput,
  ProjectDetails,
  ProjectRegistryEntry,
  SaveProjectDraftInput,
} from "../lib/schemas/project";

export interface ProjectStoreState {
  projects: ProjectRegistryEntry[];
  activeProject: ProjectDetails | null;
  hasLoadedProjects: boolean;
  isLoadingProjects: boolean;
  isMutating: boolean;
  error: IpcError | null;
  notice: string | null;

  loadProjects: (limit?: number) => Promise<void>;
  refreshActiveProject: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<ProjectDetails | null>;
  openProject: (projectId: string) => Promise<ProjectDetails | null>;
  closeProject: () => Promise<boolean>;
  saveDraft: (input: SaveProjectDraftInput) => Promise<ProjectDetails | null>;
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

const INITIAL_STATE = {
  projects: [] as ProjectRegistryEntry[],
  activeProject: null as ProjectDetails | null,
  hasLoadedProjects: false,
  isLoadingProjects: false,
  isMutating: false,
  error: null as IpcError | null,
  notice: null as string | null,
};

export const useProjectStore = create<ProjectStoreState>((set) => ({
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

  clearFeedback: () => set({ error: null, notice: null }),

  reset: () => set({ ...INITIAL_STATE }),
}));
