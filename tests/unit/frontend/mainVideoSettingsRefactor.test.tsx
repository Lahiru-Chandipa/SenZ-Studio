import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  type ProjectSettings,
  type RankingClip,
  type RankingClipProperties,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const mockInvoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => true,
}));

function makeAsset(id: string): MediaAsset {
  return {
    id,
    kind: "video",
    display_name: `${id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/Users/tester/Movies/${id}.mp4`,
    file_size_bytes: 2_000_000,
    content_hash: "e".repeat(64),
    duration_us: 8_000_000,
    width: 1920,
    height: 1080,
    fps_num: 30,
    fps_den: 1,
    has_audio: true,
    codec_name: "h264",
    thumbnail_path: null,
    waveform_path: null,
    proxy_path: null,
    is_missing: false,
    imported_at: "2026-12-15T00:00:00Z",
  };
}

function makeClip(
  rankNumber: number,
  playbackOrder: number,
  mediaAssetId: string | null,
  props: RankingClipProperties = DEFAULT_RANKING_CLIP_PROPERTIES,
  titleText = "",
): RankingClip {
  return {
    id: `slot-${rankNumber}`,
    ranking_config_id: "rc-1",
    rank_number: rankNumber,
    playback_order: playbackOrder,
    media_asset_id: mediaAssetId,
    start_us: 0,
    end_us: mediaAssetId ? 4_000_000 : 0,
    volume: 1.0,
    title_text: titleText,
    properties_json: JSON.stringify(props),
    created_at: "2026-12-15T00:00:00Z",
    updated_at: "2026-12-15T00:00:00Z",
  };
}

function makeReadySource(grantChar: string): MediaPlaybackSource {
  const grantId = grantChar.repeat(64);
  return {
    status: "ready",
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    scope: "project",
    kind: "video",
    format: "mp4",
    mime_type: "video/mp4",
    file_size_bytes: 2_000_000,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
  };
}

function makeProject(
  assets: MediaAsset[],
  clips: RankingClip[],
  settings: ProjectSettings = DEFAULT_PROJECT_SETTINGS,
  customPlaybackOrder = true,
): ProjectDetails {
  return {
    summary: {
      id: "proj-main-settings",
      name: "Global Settings Project",
      project_dir: "/Users/tester/Projects/global-settings",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 8_000_000,
      preview_thumb_path: null,
      last_opened_at: "2026-12-15T00:00:00Z",
      created_at: "2026-12-15T00:00:00Z",
      updated_at: "2026-12-15T00:00:00Z",
    },
    config: {
      id: "proj-main-settings",
      name: "Global Settings Project",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify(settings),
      created_at: "2026-12-15T00:00:00Z",
      updated_at: "2026-12-15T00:00:00Z",
    },
    ranking_config: {
      id: "rc-1",
      project_id: "proj-main-settings",
      title_text: "Top 3 Stunts",
      title_style_json: JSON.stringify(DEFAULT_RANKING_HEADER_STYLE),
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: customPlaybackOrder,
      playback_mode: "manual",
      updated_at: "2026-12-15T00:00:00Z",
    },
    media_assets: assets,
    ranking_clips: clips,
    schema_version: 3,
  };
}

describe("Main Video Settings Refactor — Global Sections Architecture & Behaviour", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlaybackStore.getState().resetPlayback();
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });

    mockInvoke.mockImplementation(
      async (cmd: string, payload?: { input?: { asset_id?: string } }) => {
        if (cmd === "resolve_media_playback_source") {
          return makeReadySource(payload?.input?.asset_id === "vid-2" ? "2" : "1");
        }
        return null;
      },
    );
  });

  it("preserves canonical headings and section order, preserves title text when Header Bar is toggled off, and resets Title Stroke & Backdrop cleanly", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id, DEFAULT_RANKING_CLIP_PROPERTIES, "My Custom Clip Label");
    useProjectStore.setState({ activeProject: makeProject([vid1], [clip1]) });

    render(<VideoRankingPage />);

    // Verify canonical 3-section structure inside Main Video Settings
    const mainSettings = screen.getByLabelText("Main Video Settings");
    const headings = within(mainSettings)
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["Video Ranking Title", "General Setting", "Playback Order"]);

    // Verify Header Bar toggle hides preview header WITHOUT deleting or resetting title text/formatting
    const titleEditor = screen.getByTestId("ranking-title-rich-editor");
    expect(titleEditor.textContent).toBe("Top 3 Stunts");
    expect(screen.getByTestId("preview-ranking-header-bar")).toBeInTheDocument();

    const headerToggle = screen.getByRole("switch", { name: "Toggle Ranking Header Bar" });
    await user.click(headerToggle);
    expect(screen.queryByTestId("preview-ranking-header-bar")).not.toBeInTheDocument();
    expect(titleEditor.textContent).toBe("Top 3 Stunts");

    // Re-enabling restores the exact header title immediately
    await user.click(headerToggle);
    expect(screen.getByTestId("preview-ranking-header-bar")).toBeInTheDocument();
    expect(screen.getByTestId("preview-ranking-title").textContent).toBe("Top 3 Stunts");

    // Separate Title Stroke group: modify stroke color & thickness, then Reset Stroke
    await user.click(
      screen.getByRole("button", { name: "Set ranking title stroke color #EF4444" }),
    );
    const strokeInput = screen.getByRole("spinbutton", { name: "Ranking title stroke thickness" });
    await user.clear(strokeInput);
    await user.type(strokeInput, "8");
    fireEvent.blur(strokeInput);
    expect(screen.getByTestId("preview-ranking-title")).toHaveAttribute("data-stroke-width", "8");

    await user.click(screen.getByRole("button", { name: "Reset title stroke" }));
    expect(screen.getByTestId("preview-ranking-title")).toHaveAttribute("data-stroke-width", "2");

    // Separate Backdrop & Geometry group: change width & radius, then Reset Backdrop
    const widthInput = screen.getByRole("spinbutton", { name: "Ranking header width" });
    await user.clear(widthInput);
    await user.type(widthInput, "70");
    fireEvent.blur(widthInput);
    expect(screen.getByTestId("preview-ranking-header-bar")).toHaveStyle({ width: "70%" });

    await user.click(screen.getByRole("button", { name: "Reset title backdrop and geometry" }));
    expect(screen.getByTestId("preview-ranking-header-bar")).toHaveStyle({ width: "100%" });

    // Individual clip label MUST remain completely untouched by global title edits!
    expect(screen.getByTestId("preview-active-clip-title").textContent).toBe(
      "My Custom Clip Label",
    );
  });

  it("supports Video height +/- controls, honest Caption status, and global Background reset without overwriting per-clip background overrides", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clipWithOverrideProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      background_override: {
        inherit_global: false,
        mode: "solid",
        solid_color: "#1E3A8A",
      },
    };
    const clip1 = makeClip(1, 0, vid1.id, clipWithOverrideProps);
    useProjectStore.setState({ activeProject: makeProject([vid1], [clip1]) });

    render(<VideoRankingPage />);

    // Video height +/- increment & decrement controls (step 5%, clamped 10..100%)
    const heightInput = screen.getByLabelText("Video height") as HTMLInputElement;
    expect(heightInput.value).toBe("80");
    await user.click(screen.getByRole("button", { name: "Increase Video height" }));
    expect(heightInput.value).toBe("85");
    expect(screen.getByTestId("preview-media-viewport")).toHaveStyle({ height: "85%" });
    await user.click(screen.getByRole("button", { name: "Decrease Video height" }));
    expect(heightInput.value).toBe("80");

    // Global Background colour & Canvas Background Reset NEVER overwrite Clip 1's individual override (#1E3A8A)
    await user.click(screen.getByTestId("general-bg-mode-blurred"));
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "solid",
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-color",
      "#1E3A8A",
    );

    await user.click(screen.getByRole("button", { name: "Reset canvas background to default" }));
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-color",
      "#1E3A8A",
    );

    // Enable Caption toggle persists cleanly and shows honest planned-feature disclaimer
    const captionToggle = screen.getByRole("switch", { name: "Enable Caption" });
    expect(captionToggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/live caption rendering planned/i)).toBeInTheDocument();
    await user.click(captionToggle);
    expect(captionToggle).toHaveAttribute("aria-checked", "true");
  });

  it("toggles Playback Order help, preserves saved custom order when Custom Playback Order is disabled, and preserves empty slots", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const vid2 = makeAsset("vid-2");
    // Custom saved order: Rank 2 plays first (playback_order=0), Rank 1 second (1), Empty Rank 3 third (2)
    const clip1 = makeClip(1, 1, vid1.id);
    const clip2 = makeClip(2, 0, vid2.id);
    const clip3Empty = makeClip(3, 2, null);
    useProjectStore.setState({
      activeProject: makeProject([vid1, vid2], [clip1, clip2, clip3Empty], DEFAULT_PROJECT_SETTINGS, true),
    });

    render(<VideoRankingPage />);

    // Interactive Info/Help button toggles explanation note
    const helpBtn = screen.getByRole("button", { name: "Playback order help" });
    expect(screen.queryByTestId("playback-order-help-note")).not.toBeInTheDocument();
    await user.click(helpBtn);
    expect(screen.getByTestId("playback-order-help-note")).toBeInTheDocument();

    // Verify custom sequence displays #2 first, #1 second, and preserves empty slot #3
    const orderList = screen.getByRole("list", { name: "Playback order items" });
    const initialRows = within(orderList).getAllByRole("listitem");
    expect(initialRows.map((row) => row.getAttribute("data-rank-number"))).toEqual(["2", "1", "3"]);
    expect(within(initialRows[2]!).getByText("Empty slot")).toBeInTheDocument();
    expect(screen.getByTestId("preview-active-clip-title").textContent).toBe("Rank clip 02");

    // Disable Custom Playback Order -> restores default rank order (Rank 1 plays first) WITHOUT destroying saved custom order!
    const customToggle = screen.getByRole("switch", { name: "Toggle Custom Playback Order" });
    await user.click(customToggle);
    expect(screen.getByTestId("playback-order-default-notice")).toHaveTextContent(
      /default rank order/i,
    );
    expect(screen.getByTestId("preview-active-clip-title").textContent).toBe("Rank clip 01");

    // Re-enable Custom Playback Order -> saved custom sequence (#2, #1, #3) is restored intact!
    await user.click(customToggle);
    const restoredList = screen.getByRole("list", { name: "Playback order items" });
    const restoredRows = within(restoredList).getAllByRole("listitem");
    expect(restoredRows.map((row) => row.getAttribute("data-rank-number"))).toEqual([
      "2",
      "1",
      "3",
    ]);
    expect(screen.getByTestId("preview-active-clip-title").textContent).toBe("Rank clip 02");
  });
});
