import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import { normalizeRankingHeaderStyle } from "../../../src/lib/composition/rankingComposition";
import {
  CLIP_TEXT_STYLE_PRESETS,
  applyTextPresetToHeaderStyle,
} from "../../../src/lib/composition/textPresets";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  RankingHeaderStyleSchema,
  type RankingClip,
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
    content_hash: "c".repeat(64),
    duration_us: 8_000_000,
    width: 1080,
    height: 1920,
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

function makeClip(rankNumber: number, assetId: string, titleText: string): RankingClip {
  return {
    id: `slot-${rankNumber}`,
    ranking_config_id: "rc-main-adv",
    media_asset_id: assetId,
    rank_number: rankNumber,
    playback_order: rankNumber - 1,
    start_us: 0,
    end_us: 4_000_000,
    volume: 1.0,
    title_text: titleText,
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-15T00:00:00Z",
    updated_at: "2026-12-15T00:00:00Z",
  };
}

function makeReadySource(): MediaPlaybackSource {
  const grantId = "b".repeat(64);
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

function makeProject(asset: MediaAsset, clips: RankingClip[]): ProjectDetails {
  return {
    summary: {
      id: "proj-main-title-adv",
      name: "Main Title Advanced Test",
      project_dir: "/Users/tester/Projects/main-title-adv",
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
      id: "proj-main-title-adv",
      name: "Main Title Advanced Test",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify(DEFAULT_PROJECT_SETTINGS),
      created_at: "2026-12-15T00:00:00Z",
      updated_at: "2026-12-15T00:00:00Z",
    },
    ranking_config: {
      id: "rc-main-adv",
      project_id: "proj-main-title-adv",
      title_text: "Ranking Funny\nBaby Moments",
      title_style_json: JSON.stringify(DEFAULT_RANKING_HEADER_STYLE),
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: false,
      playback_mode: "manual",
      updated_at: "2026-12-15T00:00:00Z",
    },
    media_assets: [asset],
    ranking_clips: clips,
    schema_version: 3,
  };
}

describe("Main Ranking Title Advanced Text Editor (Basic, Bubble, Effects & Strict Isolation)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePlaybackStore.getState().resetPlayback();
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });

    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "resolve_media_playback_source") {
        return makeReadySource();
      }
      return null;
    });
  });

  it("renders Basic, Bubble, and Effects tabs immediately after the existing Main Ranking Title toolbar/editor, applies all formatting/bubble/effects to Main Preview, preserves independent Undo/Redo, and maintains 100% isolation from Individual Clip Titles", async () => {
    const user = userEvent.setup();
    const asset = makeAsset("vid-main-1");
    const clip1 = makeClip(1, asset.id, "Clip One Label");
    const clip2 = makeClip(2, asset.id, "Clip Two Label");
    useProjectStore.setState({ activeProject: makeProject(asset, [clip1, clip2]) });

    render(<VideoRankingPage />);

    // 1. Existing toolbar + multiline editor preserved; new Basic/Bubble/Effects tabs placed immediately after editor
    const titleSection = screen.getByRole("region", { name: "Video Ranking Title" });
    const mainTablist = within(titleSection).getByRole("tablist", {
      name: "Main ranking title advanced tabs",
    });
    expect(within(mainTablist).getByRole("tab", { name: "Basic" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(mainTablist).getByRole("tab", { name: "Bubble" })).toBeInTheDocument();
    expect(within(mainTablist).getByRole("tab", { name: "Effects" })).toBeInTheDocument();

    const previewHeaderBar = screen.getByTestId("preview-ranking-header-bar");
    const previewMainTitle = screen.getByTestId("preview-ranking-title");
    const previewClipTitle = screen.getByTestId("preview-active-clip-title");
    const rank1Badge = screen.getByTestId("preview-ladder-rank-1");
    expect(previewClipTitle.textContent).toBe("Clip One Label");
    expect(rank1Badge.textContent).toBe("1.");

    // 2. Basic Tab: Underline, Case conversion (preserving 2 lines), Character & Line spacing, Position X/Y sync, Stroke sync, Preset style
    await user.click(
      within(titleSection).getByRole("button", { name: "Toggle main ranking title underline" }),
    );
    await user.click(
      within(titleSection).getByRole("button", {
        name: "Convert main ranking title to uppercase",
      }),
    );
    expect(previewMainTitle.querySelector("[data-rich-line='0']")?.textContent).toBe(
      "RANKING FUNNY",
    );
    expect(previewMainTitle.querySelector("[data-rich-line='1']")?.textContent).toBe(
      "BABY MOMENTS",
    );

    const charSpacing = within(titleSection).getByRole("spinbutton", {
      name: "Main ranking title character spacing",
    });
    await user.clear(charSpacing);
    await user.type(charSpacing, "6");
    fireEvent.blur(charSpacing);

    const lineSpacing = within(titleSection).getByRole("spinbutton", {
      name: "Main ranking title line spacing",
    });
    await user.clear(lineSpacing);
    await user.type(lineSpacing, "145");
    fireEvent.blur(lineSpacing);

    expect(previewMainTitle.style.letterSpacing).toBe("3.3px");
    expect(previewMainTitle.style.lineHeight).toBe("145%");

    // Basic Title Position X syncs canonically with Backdrop & Geometry X
    const basicPosX = within(titleSection).getByRole("spinbutton", {
      name: "Main ranking title X position",
    });
    await user.clear(basicPosX);
    await user.type(basicPosX, "44");
    fireEvent.blur(basicPosX);
    expect(
      within(titleSection).getByRole("spinbutton", { name: "Ranking header X position" }),
    ).toHaveValue("44");

    // Apply shared 23-preset style (Yellow Bold) -> updates Main Title only, preserves text & lines
    await user.click(
      within(titleSection).getByRole("button", {
        name: "Apply Main ranking title preset Yellow Bold",
      }),
    );
    expect(previewMainTitle.querySelector("[data-rich-line='0']")?.textContent).toBe(
      "RANKING FUNNY",
    );
    expect(previewMainTitle).toHaveAttribute("data-stroke-width", "6");

    // 3. Bubble Tab: Per-Line Strip renders per-line backdrops on Main Title ONLY (not Clip Title!)
    await user.click(within(mainTablist).getByRole("tab", { name: "Bubble" }));
    await user.click(
      within(titleSection).getByRole("button", {
        name: "Apply Main ranking title bubble preset Per-Line Strip",
      }),
    );
    expect(previewMainTitle.querySelectorAll("[data-rich-line-bg='true']").length).toBe(2);
    expect(previewClipTitle.querySelectorAll("[data-rich-line-bg='true']").length).toBe(0);

    // 4. Effects Tab: Verify synced Position/Background + enable Blend, Glow, Shadow, Rotation & Curve SVG
    await user.click(within(mainTablist).getByRole("tab", { name: "Effects" }));
    expect(
      within(titleSection).getByRole("spinbutton", {
        name: "Main ranking title effects X position",
      }),
    ).toHaveValue("44");
    expect(
      within(titleSection).getByRole("switch", {
        name: "Enable Main ranking title Background effect",
      }),
    ).toBeChecked();

    // Rotation on Main Title transforms preview-ranking-title-transform ONLY
    const rotInput = within(titleSection).getByRole("spinbutton", {
      name: "Main ranking title rotation",
    });
    await user.clear(rotInput);
    await user.type(rotInput, "-10");
    fireEvent.blur(rotInput);
    expect(screen.getByTestId("preview-ranking-title-transform").style.transform).toContain(
      "rotate(-10deg)",
    );
    expect(previewClipTitle.style.transform).not.toContain("rotate(-10deg)");

    // Blend mode on Main Title header bar
    await user.click(
      within(titleSection).getByRole("switch", { name: "Enable Main ranking title Blend effect" }),
    );
    await user.click(
      within(titleSection).getByRole("button", { name: "Toggle Main ranking title Blend section" }),
    );
    await user.selectOptions(
      within(titleSection).getByRole("combobox", { name: "Main ranking title blend mode" }),
      "screen",
    );
    expect(previewHeaderBar).toHaveStyle({ mixBlendMode: "screen" });

    // Glow + Shadow
    await user.click(
      within(titleSection).getByRole("switch", { name: "Enable Main ranking title Glow effect" }),
    );
    await user.click(
      within(titleSection).getByRole("switch", { name: "Enable Main ranking title Shadow effect" }),
    );
    expect(previewMainTitle).toHaveAttribute("data-glow-enabled", "true");
    expect(previewMainTitle).toHaveAttribute("data-shadow-enabled", "true");

    // Curve SVG <textPath> on Main Title only
    await user.click(
      within(titleSection).getByRole("switch", { name: "Enable Main ranking title Curve effect" }),
    );
    const curvedMainSvg = within(previewHeaderBar).getByTestId("rich-text-curved-svg");
    expect(curvedMainSvg.querySelector("textPath")).not.toBeNull();
    expect(within(previewClipTitle).queryByTestId("rich-text-curved-svg")).not.toBeInTheDocument();

    // 5. Independent Undo/Redo on Main Ranking Title (surviving Basic/Bubble/Effects tab switches!)
    const mainUndo = within(titleSection).getByRole("button", { name: "Undo ranking title edit" });
    expect(mainUndo).not.toBeDisabled();
    await user.click(mainUndo);
    expect(within(previewHeaderBar).queryByTestId("rich-text-curved-svg")).not.toBeInTheDocument();

    // 6. Reverse isolation: Editing Individual Clip 1's Video Title NEVER modifies Main Ranking Title!
    const clip1Heading = screen.getByText("Video Rank 1").closest("article")!;
    await user.click(within(clip1Heading).getByRole("tab", { name: "Video Title" }));
    await user.click(
      within(clip1Heading).getByRole("button", {
        name: "Convert Video Rank 1 clip label to uppercase",
      }),
    );
    expect(previewClipTitle.textContent).toBe("CLIP ONE LABEL");
    // Main Ranking Title still intact with its own independent settings!
    expect(screen.getByTestId("preview-ranking-title").querySelector("[data-rich-line='0']")?.textContent).toBe(
      "RANKING FUNNY",
    );
    expect(previewHeaderBar).toHaveStyle({ mixBlendMode: "screen" });
    expect(rank1Badge.textContent).toBe("1.");
  });

  it("preserves legacy RankingHeaderStyle compatibility, preset reuse, and Temporary Draft persistence", () => {
    // 1. Legacy project JSON without any new Basic/Bubble/Effects keys hydrates cleanly
    const legacy = normalizeRankingHeaderStyle({
      font_size: 38,
      text_color: "#FACC15",
    });
    expect(legacy.font_size).toBe(38);
    expect(legacy.text_color).toBe("#FACC15");
    expect(legacy.background).toBeUndefined();
    expect(legacy.curve).toBeUndefined();

    // 2. Shared preset helper updates header style cleanly without touching unrelated fields
    const neonPreset = CLIP_TEXT_STYLE_PRESETS.find((p) => p.id === "neon-pink")!;
    const styledHeader = applyTextPresetToHeaderStyle(DEFAULT_RANKING_HEADER_STYLE, neonPreset);
    const parsed = RankingHeaderStyleSchema.parse(styledHeader);
    expect(parsed.preset_id).toBe("neon-pink");
    expect(parsed.glow?.enabled).toBe(true);
    expect(parsed.background_color).toBe(DEFAULT_RANKING_HEADER_STYLE.background_color);

    // 3. Temporary Draft store persists all new Main Ranking Title settings cleanly
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    useDraftRankingStore.getState().setTitle("Draft Main Title");
    useDraftRankingStore.getState().setTitleStyle({
      ...parsed,
      underline: true,
      letter_spacing_px: 4,
      line_height_percent: 130,
      curve: { enabled: true, style: "arc_down", strength_deg: 35 },
    });

    const draftState = useDraftRankingStore.getState();
    expect(draftState.title).toBe("Draft Main Title");
    expect(draftState.titleStyle.underline).toBe(true);
    expect(draftState.titleStyle.letter_spacing_px).toBe(4);
    expect(draftState.titleStyle.curve?.style).toBe("arc_down");
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
  });
});
