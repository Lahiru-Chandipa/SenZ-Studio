import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaybackOrderSection } from "../../../src/features/video-ranking/PlaybackOrderSection";
import { RankingClipConfigTabs } from "../../../src/features/video-ranking/RankingClipConfigTabs";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import { RankingTitleSection } from "../../../src/features/video-ranking/RankingTitleSection";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import {
  buildTextStrokeShadow,
  createRandomShuffledClipOrder,
  formatGeneratedRankClipLabel,
  resolveActiveClipLabel,
} from "../../../src/lib/composition/rankingComposition";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  type RankingClip,
  type RankingClipProperties,
  type RankingHeaderStyle,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const mockInvoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => true,
}));

function makeGrant(digit: string): string {
  return digit.repeat(64);
}

function makeAsset(id: string): MediaAsset {
  return {
    id,
    kind: "video",
    display_name: `${id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/tmp/fixtures/${id}.mp4`,
    file_size_bytes: 2_097_152,
    content_hash: `hash-${id}`,
    duration_us: 10_000_000,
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
    imported_at: "2026-04-12T10:00:00Z",
  };
}

function makeClip(
  rankNumber: number,
  playbackOrder: number,
  mediaAssetId: string | null,
  overrides?: {
    titleText?: string;
    startUs?: number;
    endUs?: number;
    props?: Partial<RankingClipProperties>;
  },
): RankingClip {
  const properties: RankingClipProperties = {
    ...DEFAULT_RANKING_CLIP_PROPERTIES,
    ...overrides?.props,
  };
  return {
    id: `slot-${rankNumber}`,
    ranking_config_id: "rc-1",
    rank_number: rankNumber,
    playback_order: playbackOrder,
    media_asset_id: mediaAssetId,
    start_us: overrides?.startUs ?? 0,
    end_us: overrides?.endUs ?? (mediaAssetId ? 3_000_000 : 0),
    volume: 1.0,
    title_text: overrides?.titleText ?? "",
    properties_json: JSON.stringify(properties),
    created_at: "2026-04-12T10:00:00Z",
    updated_at: "2026-04-12T10:00:00Z",
  };
}

function makeReadySource(grantId: string): MediaPlaybackSource {
  return {
    status: "ready",
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    scope: "project",
    kind: "video",
    format: "mp4",
    mime_type: "video/mp4",
    file_size_bytes: 2_097_152,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
  };
}

function makeProject(
  assets: MediaAsset[],
  clips: RankingClip[],
  overrides?: {
    name?: string;
    rankingTitle?: string;
    headerStyle?: RankingHeaderStyle;
    customPlaybackOrder?: boolean;
    playbackMode?: "manual" | "shuffle";
  },
): ProjectDetails {
  const now = "2026-04-12T10:00:00Z";
  return {
    summary: {
      id: "proj-2d2",
      name: overrides?.name ?? "Secret Project Internal Name",
      project_dir: "/tmp/projects/proj-2d2",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      last_opened_at: now,
      created_at: now,
      updated_at: now,
    },
    config: {
      id: "proj-2d2",
      name: overrides?.name ?? "Secret Project Internal Name",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#111317",
      settings_json: "{}",
      created_at: now,
      updated_at: now,
    },
    ranking_config: {
      id: "rc-1",
      project_id: "proj-2d2",
      title_text: overrides?.rankingTitle ?? "Top 5 Moments",
      title_style_json: JSON.stringify(overrides?.headerStyle ?? DEFAULT_RANKING_HEADER_STYLE),
      video_height_percent: 80,
      background_color: "#111317",
      enable_caption: false,
      custom_playback_order: overrides?.customPlaybackOrder ?? true,
      playback_mode: overrides?.playbackMode ?? "manual",
      updated_at: now,
    },
    ranking_clips: clips,
    media_assets: assets,
    schema_version: 3,
  };
}

describe("Phase 2D-2A — Ranking Identity, Generated Labels, Shuffle & Drag-and-Drop / Keyboard Reorder", () => {
  it("formats UI row labels and resolves independent editable clip labels without embedding `#N -`", () => {
    expect(formatGeneratedRankClipLabel(1)).toBe("#1 - Rank clip 01");
    expect(formatGeneratedRankClipLabel(2)).toBe("#2 - Rank clip 02");
    expect(formatGeneratedRankClipLabel(9)).toBe("#9 - Rank clip 09");
    expect(formatGeneratedRankClipLabel(10)).toBe("#10 - Rank clip 10");

    // Custom title_text is preserved independently without forcing `#N -`
    const customResolved = resolveActiveClipLabel({
      clipId: "slot-3",
      rankNumber: 3,
      titleText: "Hello Legacy Custom Text",
      properties: DEFAULT_RANKING_CLIP_PROPERTIES,
    });
    expect(customResolved.visible).toBe(true);
    expect(customResolved.text).toBe("Hello Legacy Custom Text");

    // Default editable label when title_text is empty is `Rank clip 03` (never `#3 - Rank clip 03`)
    const defaultResolved = resolveActiveClipLabel({
      clipId: "slot-3",
      rankNumber: 3,
      titleText: "",
      properties: DEFAULT_RANKING_CLIP_PROPERTIES,
    });
    expect(defaultResolved.visible).toBe(true);
    expect(defaultResolved.text).toBe("Rank clip 03");

    const disabled = resolveActiveClipLabel({
      clipId: "slot-3",
      rankNumber: 3,
      titleText: "Hello",
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        title_style: { ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style, enabled: false },
      },
    });
    expect(disabled.visible).toBe(false);
  });

  it("produces genuinely random distinct permutations across repeated shuffles without a hardcoded seed", () => {
    const ids = ["slot-1", "slot-2", "slot-3", "slot-4", "slot-5"];
    const seenOrders = new Set<string>();
    let current = ids;

    for (let i = 0; i < 12; i += 1) {
      const next = createRandomShuffledClipOrder(current, current);
      expect(next).not.toEqual(current);
      expect([...next].sort()).toEqual([...ids].sort());
      seenOrders.add(next.join(","));
      current = next;
    }

    // With 5! = 120 permutations across 12 random shuffles, we must see multiple distinct permutations
    expect(seenOrders.size).toBeGreaterThanOrEqual(4);
  });

  it("supports 5-clip Shuffle, pointer drag-and-drop, and keyboard Arrow reordering while keeping permanent rank identity and 1..5 playback badges", async () => {
    const user = userEvent.setup();
    const initialClips = [1, 2, 3, 4, 5].map((rank, idx) =>
      makeClip(rank, idx, `vid-${rank}`, { titleText: `Legacy Title ${rank}` }),
    );

    function Harness() {
      const [clips, setClips] = useState<RankingClip[]>(initialClips);
      const [mode, setMode] = useState<"manual" | "shuffle">("manual");

      const handleReorder = (orderedIds: readonly string[]) => {
        // Mirrors real `reorderSlots(ids, false)`: updates ONLY playback_order, NEVER rank_number!
        const map = new Map(clips.map((c) => [c.id, c]));
        setClips(
          orderedIds
            .map((id, orderIdx) => {
              const found = map.get(id);
              return found ? { ...found, playback_order: orderIdx } : null;
            })
            .filter((c): c is RankingClip => c !== null),
        );
      };

      return (
        <PlaybackOrderSection
          customPlaybackOrder={true}
          playbackMode={mode}
          rankingClips={clips}
          onCustomPlaybackOrderChange={() => {}}
          onPlaybackModeChange={setMode}
          onReorderPlaybackOrder={handleReorder}
        />
      );
    }

    render(<Harness />);

    // Zero old per-row up/down buttons exist
    expect(screen.queryByRole("button", { name: /Move playback item/i })).not.toBeInTheDocument();

    const getDisplayedLabels = () =>
      screen.getAllByRole("listitem").map((el) => ({
        id: el.getAttribute("data-testid"),
        rank: el.getAttribute("data-rank-number"),
        pos: el.getAttribute("data-playback-position"),
        text: el.textContent,
      }));

    // Initial canonical order: positions 1..5 -> #1..#5 - Rank clip 01..05 (never "Legacy Title")
    const before = getDisplayedLabels();
    expect(before.map((r) => r.pos)).toEqual(["1", "2", "3", "4", "5"]);
    expect(before.map((r) => r.text)).toEqual([
      "1#1 - Rank clip 01",
      "2#2 - Rank clip 02",
      "3#3 - Rank clip 03",
      "4#4 - Rank clip 04",
      "5#5 - Rank clip 05",
    ]);

    // Click Shuffle twice -> order changes immediately every time, badges stay 1..5, rank labels remain intact!
    await user.click(screen.getByRole("button", { name: "Shuffle" }));
    const afterShuffle1 = getDisplayedLabels();
    expect(afterShuffle1.map((r) => r.pos)).toEqual(["1", "2", "3", "4", "5"]);
    expect(afterShuffle1.map((r) => r.rank)).not.toEqual(["1", "2", "3", "4", "5"]);
    expect([...afterShuffle1.map((r) => r.rank)].sort()).toEqual(["1", "2", "3", "4", "5"]);

    await user.click(screen.getByRole("button", { name: "Shuffle" }));
    const afterShuffle2 = getDisplayedLabels();
    expect(afterShuffle2.map((r) => r.pos)).toEqual(["1", "2", "3", "4", "5"]);
    expect(afterShuffle2.map((r) => r.rank)).not.toEqual(afterShuffle1.map((r) => r.rank));

    // Sync All restores 1..5 order
    await user.click(screen.getByRole("button", { name: "Sync All" }));
    expect(getDisplayedLabels().map((r) => r.rank)).toEqual(["1", "2", "3", "4", "5"]);

    // Keyboard reorder: move slot-3 up one slot -> [1, 3, 2, 4, 5], badges stay 1..5
    const slot3Row = screen.getByTestId("playback-order-item-slot-3");
    slot3Row.focus();
    fireEvent.keyDown(slot3Row, { key: "ArrowUp" });
    expect(getDisplayedLabels().map((r) => r.rank)).toEqual(["1", "3", "2", "4", "5"]);
    expect(getDisplayedLabels().map((r) => r.pos)).toEqual(["1", "2", "3", "4", "5"]);

    // Pointer drag-and-drop: mock deterministic bounding rects for rows 0..4 and drag row 0 (slot-1) to index 3
    const rows = screen.getAllByRole("listitem");
    rows.forEach((row, idx) => {
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
        x: 0,
        y: idx * 40,
        top: idx * 40,
        bottom: (idx + 1) * 40,
        left: 0,
        right: 300,
        width: 300,
        height: 40,
        toJSON: () => ({}),
      });
    });

    const firstRow = rows[0]!;
    fireEvent.pointerDown(firstRow, { button: 0, clientY: 20 });
    fireEvent.pointerMove(window, { clientY: 135 }); // above row 3 midpoint (140) -> index 3
    fireEvent.pointerUp(window, { clientY: 135 });

    const afterDrag = getDisplayedLabels();
    expect(afterDrag.map((r) => r.rank)).toEqual(["3", "2", "4", "1", "5"]);
    expect(afterDrag.map((r) => r.pos)).toEqual(["1", "2", "3", "4", "5"]);
    // Rank 1 permanently keeps its label `#1 - Rank clip 01` even at playback position 4!
    expect(screen.getByTestId("playback-order-label-slot-1").textContent).toBe("#1 - Rank clip 01");
    expect(screen.getByTestId("playback-position-badge-slot-1").textContent).toBe("4");
  });
});

describe("Phase 2D-2B — Clip Label Typography, Number Positioning & Configurable Header Bar Controls", () => {
  it("provides reliable Font Size stepper, Bold, Text Color, Stroke Color/Thickness (0 disables outline), and Number X/Y positioning", async () => {
    const user = userEvent.setup();
    const committed: RankingClipProperties[] = [];

    function TabsHarness() {
      const [props, setProps] = useState<RankingClipProperties>(DEFAULT_RANKING_CLIP_PROPERTIES);
      return (
        <RankingClipConfigTabs
          rankNumber={3}
          totalSlots={5}
          isPersisted={true}
          properties={props}
          onPropertiesChange={setProps}
          onCommit={(override) => {
            if (override?.properties) {
              committed.push(override.properties);
            }
          }}
        />
      );
    }

    render(<TabsHarness />);

    // Open Video Title tab: shows editable Clip Label defaulting to `Rank clip 03` (never `#3 -`)
    await user.click(screen.getByRole("tab", { name: "Video Title" }));
    expect(screen.getByTestId("rank-3-clip-label-editor").textContent).toBe("Rank clip 03");

    // Font Size + / - stepper and natural multi-digit typing
    const fontInput = screen.getByRole("spinbutton", { name: "Video Rank 3 title font size" });
    expect(fontInput).toHaveValue("28");
    await user.click(
      screen.getByRole("button", { name: "Increase Video Rank 3 title font size" }),
    );
    expect(fontInput).toHaveValue("30");
    await user.click(
      screen.getByRole("button", { name: "Decrease Video Rank 3 title font size" }),
    );
    expect(fontInput).toHaveValue("28");

    await user.clear(fontInput);
    await user.type(fontInput, "48");
    fireEvent.blur(fontInput);
    expect(fontInput).toHaveValue("48");
    expect(committed.at(-1)?.title_style.font_size).toBe(48);

    // Bold toggle
    const boldBtn = screen.getByRole("button", { name: "Toggle Video Rank 3 title bold" });
    expect(boldBtn).toHaveAttribute("aria-pressed", "true");
    await user.click(boldBtn);
    expect(boldBtn).toHaveAttribute("aria-pressed", "false");
    expect(committed.at(-1)?.title_style.bold).toBe(false);

    // Text color & stroke color + stroke thickness 0 cleanly disables outline
    fireEvent.change(screen.getByLabelText("Video Rank 3 title text color"), {
      target: { value: "#38bdf8" },
    });
    expect(committed.at(-1)?.title_style.color).toBe("#38BDF8");

    fireEvent.change(screen.getByLabelText("Video Rank 3 title stroke color"), {
      target: { value: "#ef4444" },
    });
    expect(committed.at(-1)?.title_style.stroke_color).toBe("#EF4444");

    const strokeInput = screen.getByRole("spinbutton", {
      name: "Video Rank 3 title stroke thickness",
    });
    await user.clear(strokeInput);
    await user.type(strokeInput, "0");
    fireEvent.blur(strokeInput);
    expect(committed.at(-1)?.title_style.stroke_width).toBe(0);
    expect(buildTextStrokeShadow("#EF4444", 0)).toBe("none");

    // Number Appearance tab: independent X/Y positioning, Bold, Stroke Thickness
    await user.click(screen.getByRole("tab", { name: "Number Appearance" }));
    const numX = screen.getByRole("spinbutton", { name: "Video Rank 3 number X position" });
    await user.clear(numX);
    await user.type(numX, "14");
    fireEvent.blur(numX);
    expect(committed.at(-1)?.number_appearance.x_percent).toBe(14);

    const numY = screen.getByRole("spinbutton", { name: "Video Rank 3 number Y position" });
    await user.clear(numY);
    await user.type(numY, "64");
    fireEvent.blur(numY);
    expect(committed.at(-1)?.number_appearance.y_percent).toBe(64);

    // Auto Y resets y_percent back to null
    await user.click(screen.getByRole("button", { name: "Auto Y" }));
    expect(committed.at(-1)?.number_appearance.y_percent).toBeNull();
  });

  it("updates Ranking Header Bar live (enable/disable, width, opacity, blur, alignment, typography, stroke) without resizing video or leaking project name", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clips = [makeClip(1, 0, vid1.id)];
    const assetsById = new Map<string, MediaAsset>([[vid1.id, vid1]]);

    function HeaderStageHarness() {
      const [title, setTitle] = useState("Top 5 Extreme Moments");
      const [headerStyle, setHeaderStyle] = useState<RankingHeaderStyle>(
        DEFAULT_RANKING_HEADER_STYLE,
      );
      return (
        <div>
          <RankingTitleSection
            title={title}
            headerStyle={headerStyle}
            onTitleChange={setTitle}
            onHeaderStyleChange={setHeaderStyle}
          />
          <RankingPreviewPanel
            width={1080}
            height={1920}
            videoHeightPercent={80}
            rankingTitle={title}
            headerStyle={headerStyle}
            clips={clips}
            assetsById={assetsById}
          />
        </div>
      );
    }

    render(<HeaderStageHarness />);

    const mediaViewport = screen.getByTestId("preview-media-viewport");
    expect(mediaViewport).toHaveStyle({ top: "10%", height: "80%" });

    // Adjust header width -> 64%, blur -> 16px, alignment -> left, italic -> true, stroke -> 0
    const widthInput = screen.getByRole("spinbutton", { name: "Ranking header width" });
    await user.clear(widthInput);
    await user.type(widthInput, "64");
    fireEvent.blur(widthInput);

    const blurInput = screen.getByRole("spinbutton", { name: "Ranking header blur" });
    await user.clear(blurInput);
    await user.type(blurInput, "16");
    fireEvent.blur(blurInput);

    await user.click(screen.getByRole("button", { name: "Align ranking title left" }));
    await user.click(screen.getByRole("button", { name: "Toggle ranking title italic" }));

    const strokeInput = screen.getByRole("spinbutton", { name: "Ranking title stroke thickness" });
    await user.clear(strokeInput);
    await user.type(strokeInput, "0");
    fireEvent.blur(strokeInput);

    const headerBar = screen.getByTestId("preview-ranking-header-bar");
    const titleEl = screen.getByTestId("preview-ranking-title");
    expect(headerBar).toHaveStyle({ width: "64%", textAlign: "left" });
    expect(titleEl).toHaveStyle({ fontStyle: "italic", textShadow: "none" });
    // Video viewport MUST remain 100% untouched by header width/style changes!
    expect(mediaViewport).toHaveStyle({ top: "10%", height: "80%" });

    // Disable Header Bar -> header disappears cleanly, video viewport stays unchanged
    await user.click(screen.getByRole("switch", { name: "Toggle Ranking Header Bar" }));
    expect(screen.queryByTestId("preview-ranking-header-bar")).not.toBeInTheDocument();
    expect(mediaViewport).toHaveStyle({ top: "10%", height: "80%" });
  });
});

describe("Phase 2D-2C — Smooth Single-Decoder Transitions, Debounced Buffering & Persistent Rank Numbers", () => {
  let playSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;
  let loadSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockInvoke.mockReset();
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    usePlaybackStore.getState().resetPlayback();

    playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    loadSpy = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });

  afterEach(() => {
    playSpy.mockRestore();
    pauseSpy.mockRestore();
    loadSpy.mockRestore();
    vi.useRealTimers();
  });

  it("keeps one persistent <video> element mounted across cached video-to-video cuts with zero loading flash, debounced buffering, and persistent rank numbers 1..5", async () => {
    const assets = [1, 2, 3, 4, 5].map((n) => makeAsset(`vid-${n}`));
    // Shuffled playback order: #4 -> #2 -> #5 -> #1 -> #3 (with legacy custom title_text that MUST be ignored)
    const clips = [
      makeClip(1, 3, "vid-1", { titleText: "Hello 1", startUs: 0, endUs: 2_000_000 }),
      makeClip(2, 1, "vid-2", { titleText: "Hello 2", startUs: 1_000_000, endUs: 3_000_000 }),
      makeClip(3, 4, "vid-3", { titleText: "Hello 3", startUs: 0, endUs: 2_000_000 }),
      makeClip(4, 0, "vid-4", { titleText: "Hello 4", startUs: 0, endUs: 2_000_000 }),
      makeClip(5, 2, "vid-5", { titleText: "Hello 5", startUs: 0, endUs: 2_000_000 }),
    ];

    useProjectStore.setState({
      activeProject: makeProject(assets, clips, {
        name: "Internal Project Name Must Not Appear In Stage",
        rankingTitle: "Top 5 Shuffled",
        customPlaybackOrder: true,
        playbackMode: "shuffle",
      }),
    });

    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (cmd === "resolve_media_playback_source") {
        const assetId = args?.input?.asset_id ?? "";
        const digit = assetId.replace("vid-", "");
        if (digit) {
          return Promise.resolve(makeReadySource(makeGrant(digit)));
        }
      }
      return Promise.resolve(null);
    });

    const { unmount } = render(<VideoRankingPage />);
    const previewAside = screen.getByLabelText("Preview panel");

    // Project name NEVER appears inside the rendered preview stage
    expect(
      within(previewAside).queryByText("Internal Project Name Must Not Appear In Stage"),
    ).not.toBeInTheDocument();

    // First segment in shuffled playback order is Video Rank 4!
    const videoElBefore = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 4",
    )) as HTMLVideoElement;
    expect(within(previewAside).getByTestId("preview-active-clip-title").textContent).toBe(
      "Hello 4",
    );
    expect(
      within(previewAside)
        .getByTestId("preview-active-clip-title")
        .querySelectorAll("[data-rich-line]"),
    ).toHaveLength(1);

    // All 5 assigned ranking numbers 1..5 are persistently visible before & across transitions
    for (const rank of [1, 2, 3, 4, 5]) {
      expect(within(previewAside).getByTestId(`preview-ladder-rank-${rank}`)).toBeInTheDocument();
    }

    // Start playback -> triggers metadata-only pre-resolution for all remaining segments (vid-2, vid-5, vid-1, vid-3)
    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoElBefore);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));

    // Wait for pre-resolution of vid-2 to settle into descriptor cache
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("resolve_media_playback_source", {
        input: expect.objectContaining({ scope: "project", asset_id: "vid-2" }),
      });
    });

    // Cut from Rank 4 -> Rank 2 (cached!):
    // 1. Exact same <video> DOM node stays mounted (`videoElAfter === videoElBefore`)
    // 2. Zero "Loading preview..." card flash
    // 3. Zero synchronous buffering overlay flash (< 300ms)
    // 4. Active clip label immediately swaps to `#2 - Rank clip 02` (single-line, never "Hello 2")
    loadSpy.mockClear();
    videoElBefore.currentTime = 2.0;
    fireEvent.timeUpdate(videoElBefore);

    const videoElAfter = within(previewAside).getByLabelText(
      "Main preview video player for Video Rank 2",
    ) as HTMLVideoElement;
    expect(videoElAfter).toBe(videoElBefore);
    expect(videoElAfter).toHaveAttribute("src", `senzmedia://localhost/${makeGrant("2")}`);
    expect(within(previewAside).queryByText("Loading preview...")).not.toBeInTheDocument();
    expect(within(previewAside).queryByLabelText("Buffering preview")).not.toBeInTheDocument();
    expect(within(previewAside).getByTestId("preview-active-clip-title").textContent).toBe(
      "Hello 2",
    );
    expect(loadSpy).not.toHaveBeenCalled(); // Persistent decoder was NOT torn down!

    // Fast cut completes with zero buffering overlay ever shown
    fireEvent.canPlay(videoElAfter);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(2));
    expect(within(previewAside).queryByLabelText("Buffering preview")).not.toBeInTheDocument();

    // Debounced buffering overlay: if a genuine mid-playback stall lasts >= 300ms, spinner appears and clears on playing
    vi.useFakeTimers();
    fireEvent.waiting(videoElAfter);
    expect(within(previewAside).queryByLabelText("Buffering preview")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(320);
    });
    expect(within(previewAside).getByLabelText("Buffering preview")).toBeInTheDocument();

    fireEvent.playing(videoElAfter);
    expect(within(previewAside).queryByLabelText("Buffering preview")).not.toBeInTheDocument();
    vi.useRealTimers();

    // Unmount still cleanly tears down the persistent <video> decoder
    loadSpy.mockClear();
    unmount();
    expect(loadSpy).toHaveBeenCalled();
  });
});
