import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInvoke, mockIsTauri } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockIsTauri: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mockInvoke,
  isTauri: mockIsTauri,
}));

import { IpcError, normalizeIpcError } from "../../../src/lib/ipc/client";
import {
  closeProject,
  createProject,
  getProjectDetails,
  listProjects,
  openProject,
  saveProjectDraft,
} from "../../../src/lib/ipc/projects";
import type { ProjectDetails, ProjectRegistryEntry } from "../../../src/lib/schemas/project";

const SAMPLE_SUMMARY: ProjectRegistryEntry = {
  id: "proj-1",
  name: "Top 3 Weather",
  project_dir: "/tmp/senz-test/projects/top-3-weather",
  width: 1080,
  height: 1920,
  fps: { num: 30, den: 1 },
  duration_us: 0,
  preview_thumb_path: null,
  last_opened_at: "2026-12-11T12:00:00Z",
  created_at: "2026-12-11T11:00:00Z",
  updated_at: "2026-12-11T12:00:00Z",
};

const SAMPLE_DETAILS: ProjectDetails = {
  summary: SAMPLE_SUMMARY,
  config: {
    id: "proj-1",
    name: "Top 3 Weather",
    width: 1080,
    height: 1920,
    fps: { num: 30, den: 1 },
    background_color: "#2B2A2A",
    settings_json: '{"schemaVersion":1}',
    created_at: "2026-12-11T11:00:00Z",
    updated_at: "2026-12-11T12:00:00Z",
  },
  ranking_config: {
    id: "rc-1",
    project_id: "proj-1",
    title_text: "Ranking the Top 3 Weather Moments",
    title_style_json: '{"schemaVersion":1}',
    video_height_percent: 80,
    background_color: "#2B2A2A",
    enable_caption: false,
    custom_playback_order: true,
    playback_mode: "manual",
    updated_at: "2026-12-11T12:00:00Z",
  },
  ranking_clips: [],
  media_assets: [],
  schema_version: 3,
};

describe("Typed Tauri IPC client and Zod project contracts", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReset();
    mockIsTauri.mockReturnValue(true);
  });

  it("validates and invokes create_project, list_projects, open_project, close_project, get_project_details, and save_project_draft", async () => {
    mockInvoke
      .mockResolvedValueOnce(SAMPLE_DETAILS)
      .mockResolvedValueOnce([SAMPLE_SUMMARY])
      .mockResolvedValueOnce(SAMPLE_DETAILS)
      .mockResolvedValueOnce(SAMPLE_DETAILS)
      .mockResolvedValueOnce(SAMPLE_DETAILS)
      .mockResolvedValueOnce(null);

    const created = await createProject({
      name: "  Top 3 Weather  ",
      width: 1080,
      height: 1920,
      fps_num: 30,
      fps_den: 1,
      background_color: "#2B2A2A",
    });
    expect(created.config.id).toBe("proj-1");
    expect(mockInvoke).toHaveBeenNthCalledWith(1, "create_project", {
      input: {
        name: "Top 3 Weather",
        width: 1080,
        height: 1920,
        fps_num: 30,
        fps_den: 1,
        background_color: "#2B2A2A",
      },
    });

    const list = await listProjects(20);
    expect(list).toHaveLength(1);
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "list_projects", { limit: 20 });

    const opened = await openProject("proj-1");
    expect(opened.ranking_config.title_text).toBe("Ranking the Top 3 Weather Moments");
    expect(mockInvoke).toHaveBeenNthCalledWith(3, "open_project", { projectId: "proj-1" });

    const active = await getProjectDetails();
    expect(active?.config.name).toBe("Top 3 Weather");
    expect(mockInvoke).toHaveBeenNthCalledWith(4, "get_project_details", {});

    const saved = await saveProjectDraft({
      ranking_title: "Updated Title",
      video_height_percent: 75,
      playback_mode: "shuffle",
    });
    expect(saved.config.id).toBe("proj-1");
    expect(mockInvoke).toHaveBeenNthCalledWith(5, "save_project_draft", {
      input: {
        ranking_title: "Updated Title",
        video_height_percent: 75,
        playback_mode: "shuffle",
      },
    });

    await closeProject();
    expect(mockInvoke).toHaveBeenNthCalledWith(6, "close_project");
  });

  it("rejects invalid inputs client-side before invoking Rust IPC", async () => {
    await expect(createProject({ name: "   " })).rejects.toMatchObject({
      name: "IpcError",
      code: "VALIDATION_ERROR",
      retryable: false,
    });

    await expect(
      createProject({ name: "Valid Name", folder_slug: "../escape" }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await expect(openProject("   ")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("normalizes structured Rust AppErrorPayload responses including retryable errors", async () => {
    mockInvoke.mockRejectedValueOnce({
      code: "DB_BUSY",
      message: "Database is temporarily busy; please retry.",
      details: "SQLITE_BUSY",
      retryable: true,
    });

    await expect(listProjects()).rejects.toMatchObject({
      name: "IpcError",
      code: "DB_BUSY",
      message: "Database is temporarily busy; please retry.",
      details: "SQLITE_BUSY",
      retryable: true,
    });

    // Also verifies JSON-stringified error payloads normalize cleanly
    const fromJson = normalizeIpcError(
      JSON.stringify({
        code: "NOT_FOUND",
        message: "Project was not found",
        retryable: false,
      }),
    );
    expect(fromJson).toBeInstanceOf(IpcError);
    expect(fromJson.code).toBe("NOT_FOUND");
    expect(fromJson.retryable).toBe(false);
  });

  it("rejects malformed IPC responses that violate the Zod contract", async () => {
    mockInvoke.mockResolvedValueOnce({ unexpected: "shape" });

    await expect(openProject("proj-1")).rejects.toMatchObject({
      name: "IpcError",
      code: "INVALID_IPC_RESPONSE",
      retryable: false,
    });
  });

  it("returns DESKTOP_RUNTIME_UNAVAILABLE outside the Tauri desktop runtime", async () => {
    mockIsTauri.mockReturnValue(false);

    await expect(listProjects()).rejects.toMatchObject({
      name: "IpcError",
      code: "DESKTOP_RUNTIME_UNAVAILABLE",
      retryable: false,
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });
});
