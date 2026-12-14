import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInvoke, mockIsTauri } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockIsTauri: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mockInvoke,
  isTauri: mockIsTauri,
}));

import { App } from "../../../src/app/App";
import type { ProjectDetails, ProjectRegistryEntry } from "../../../src/lib/schemas/project";
import { DEFAULT_RANKING_HEADER_STYLE } from "../../../src/lib/schemas/ranking";
import { useProjectStore } from "../../../src/stores/projectStore";

function makeProjectDetails(overrides?: {
  id?: string;
  name?: string;
  titleText?: string;
  videoHeight?: number;
  backgroundColor?: string;
  enableCaption?: boolean;
  playbackMode?: "manual" | "shuffle";
  updatedAt?: string;
}): ProjectDetails {
  const id = overrides?.id ?? "proj-weather";
  const name = overrides?.name ?? "Top 3 Weather";
  const bg = overrides?.backgroundColor ?? "#2B2A2A";
  const updatedAt = overrides?.updatedAt ?? "2026-12-11T12:00:00Z";

  const summary: ProjectRegistryEntry = {
    id,
    name,
    project_dir: `/tmp/senz-test/projects/${id}`,
    width: 1080,
    height: 1920,
    fps: { num: 30, den: 1 },
    duration_us: 0,
    preview_thumb_path: null,
    last_opened_at: updatedAt,
    created_at: "2026-12-11T10:00:00Z",
    updated_at: updatedAt,
  };

  return {
    summary,
    config: {
      id,
      name,
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: bg,
      settings_json: '{"schemaVersion":1}',
      created_at: "2026-12-11T10:00:00Z",
      updated_at: updatedAt,
    },
    ranking_config: {
      id: `rc-${id}`,
      project_id: id,
      title_text: overrides?.titleText ?? "",
      title_style_json: '{"schemaVersion":1}',
      video_height_percent: overrides?.videoHeight ?? 80,
      background_color: bg,
      enable_caption: overrides?.enableCaption ?? false,
      custom_playback_order: true,
      playback_mode: overrides?.playbackMode ?? "manual",
      updated_at: updatedAt,
    },
    ranking_clips: [],
    media_assets: [],
    schema_version: 3,
  };
}

describe("Project Hub (Library) and Video Ranking IPC integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
  });

  it("displays loading state, empty state, and allows creating a project from Library", async () => {
    const user = userEvent.setup();

    let resolveInitialList!: (value: ProjectRegistryEntry[]) => void;
    const initialListPromise = new Promise<ProjectRegistryEntry[]>((resolve) => {
      resolveInitialList = resolve;
    });

    const createdProject = makeProjectDetails({
      id: "proj-new",
      name: "Top 5 Cities",
      titleText: "",
    });

    mockInvoke.mockImplementation((command: string) => {
      if (command === "list_projects") return initialListPromise;
      if (command === "create_project") return Promise.resolve(createdProject);
      if (command === "get_project_details") return Promise.resolve(createdProject);
      return Promise.resolve(null);
    });

    render(<App />);

    const sidebar = screen.getByRole("navigation", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("button", { name: "Library" }));

    // Loading state appears immediately while IPC resolves
    expect(screen.getByText("Loading local projects...")).toBeInTheDocument();

    // Resolve empty project list -> Empty state renders
    resolveInitialList([]);
    expect(await screen.findByText("No local projects yet")).toBeInTheDocument();

    // Open Create Project form and verify client-side validation on empty name
    await user.click(screen.getByRole("button", { name: "Create First Project" }));
    await user.click(screen.getByRole("button", { name: "Create Project" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/cannot be empty/i);

    // Fill valid project name and create -> navigates straight into Video Ranking workspace
    await user.type(screen.getByLabelText("Project Name"), "Top 5 Cities");
    await user.click(screen.getByRole("button", { name: "Create Project" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Video Ranking" }),
    ).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByText("Top 5 Cities")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Created project "Top 5 Cities"/);
  });

  it("opens an existing project, hydrates persisted settings, saves draft edits, and closes cleanly", async () => {
    const user = userEvent.setup();

    const existingDetails = makeProjectDetails({
      id: "proj-weather",
      name: "Top 3 Weather",
      titleText: "Ranking the Top 3 Storms",
      videoHeight: 75,
      backgroundColor: "#111317",
      enableCaption: true,
      playbackMode: "shuffle",
      updatedAt: "2026-12-11T12:00:00Z",
    });

    const savedDetails = makeProjectDetails({
      id: "proj-weather",
      name: "Top 3 Weather",
      titleText: "Ranking the Top 3 Storms — Final",
      videoHeight: 75,
      backgroundColor: "#111317",
      enableCaption: true,
      playbackMode: "shuffle",
      updatedAt: "2026-12-11T12:05:00Z",
    });

    mockInvoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([existingDetails.summary]);
      if (command === "open_project") return Promise.resolve(existingDetails);
      if (command === "save_project_draft") return Promise.resolve(savedDetails);
      if (command === "close_project") return Promise.resolve(null);
      if (command === "get_project_details") return Promise.resolve(null);
      return Promise.resolve(null);
    });

    render(<App />);

    const sidebar = screen.getByRole("navigation", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("button", { name: "Library" }));

    expect(await screen.findByText("Top 3 Weather")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open Project" }));

    // Video Ranking workspace opens with hydrated persisted values
    expect(
      await screen.findByRole("heading", { level: 1, name: "Video Ranking" }),
    ).toBeInTheDocument();
    const titleInput = screen.getByRole("textbox", { name: "Video Ranking Title" });
    expect(titleInput).toHaveTextContent("Ranking the Top 3 Storms");
    expect(screen.getByLabelText("Video height")).toHaveValue(75);
    expect(screen.getByLabelText("Background")).toHaveValue("#111317");
    expect(screen.getByRole("switch", { name: "Enable Caption" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Edit title and click Save as Draft
    await user.clear(titleInput);
    await user.type(titleInput, "Ranking the Top 3 Storms — Final");
    await user.click(screen.getByRole("button", { name: "Save as Draft" }));

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("save_project_draft", {
        input: expect.objectContaining({
          ranking_title: "Ranking the Top 3 Storms — Final",
          title_style: expect.objectContaining({
            ...DEFAULT_RANKING_HEADER_STYLE,
            rich_text: expect.objectContaining({
              schemaVersion: 1,
            }),
          }),
          video_height_percent: 75,
          background_color: "#111317",
          enable_caption: true,
          custom_playback_order: true,
          playback_mode: "shuffle",
        }),
      });
    });

    expect(screen.getByRole("status")).toHaveTextContent(/Saved draft for "Top 3 Weather"/);

    // Close active project from header control
    await user.click(screen.getByRole("button", { name: "Close active project" }));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("close_project");
    });
    expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent("");
  });

  it("surfaces structured backend IPC errors with retry support in Library", async () => {
    const user = userEvent.setup();
    const recovered = makeProjectDetails({ id: "proj-rec", name: "Recovered Project" });

    mockInvoke
      .mockRejectedValueOnce({
        code: "DB_BUSY",
        message: "Database is temporarily busy.",
        retryable: true,
      })
      .mockResolvedValueOnce([recovered.summary]);

    render(<App />);

    const sidebar = screen.getByRole("navigation", { name: "Primary navigation" });
    await user.click(within(sidebar).getByRole("button", { name: "Library" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Database is temporarily busy.");
    expect(alert).toHaveTextContent("Code: DB_BUSY");

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Recovered Project")).toBeInTheDocument();
  });

  it("opens Recently Created drawer inside Video Ranking to switch projects", async () => {
    const user = userEvent.setup();
    const recent = makeProjectDetails({
      id: "proj-recent",
      name: "Recent Draft",
      titleText: "Saved Headline",
    });

    mockInvoke.mockImplementation((command: string) => {
      if (command === "get_project_details") return Promise.resolve(null);
      if (command === "list_projects") return Promise.resolve([recent.summary]);
      if (command === "open_project") return Promise.resolve(recent);
      return Promise.resolve(null);
    });

    render(<App />);

    await user.click(screen.getByRole("button", { name: "Open Video Ranking" }));
    await user.click(screen.getByRole("button", { name: "Recently Created" }));

    const dialog = await screen.findByRole("dialog", { name: "Recently Created Projects" });
    expect(within(dialog).getByText("Recent Draft")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Open" }));
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent(
        "Saved Headline",
      );
    });
  });
});
