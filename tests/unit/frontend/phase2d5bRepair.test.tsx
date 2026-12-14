import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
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

const GRANT_1 = "a".repeat(64);
const GRANT_2 = "b".repeat(64);

function makeAsset(id: string, kind: MediaAsset["kind"] = "video"): MediaAsset {
  return {
    id,
    kind,
    display_name: kind === "image" ? `${id}.png` : `${id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/Users/tester/Movies/${id}.${kind === "image" ? "png" : "mp4"}`,
    file_size_bytes: 3_000_000,
    content_hash: "c".repeat(64),
    duration_us: kind === "image" ? null : 10_000_000,
    width: 1920,
    height: 1080,
    fps_num: kind === "image" ? null : 30,
    fps_den: kind === "image" ? null : 1,
    has_audio: kind === "video",
    codec_name: kind === "image" ? "png" : "h264",
    thumbnail_path: null,
    waveform_path: null,
    proxy_path: null,
    is_missing: false,
    imported_at: "2026-12-14T10:00:00Z",
  };
}

function makeClip(
  rankNumber: number,
  playbackOrder: number,
  mediaAssetId: string | null,
  props: RankingClipProperties = DEFAULT_RANKING_CLIP_PROPERTIES,
  overrides: Partial<RankingClip> = {},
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
    title_text: "",
    properties_json: JSON.stringify(props),
    created_at: "2026-12-14T10:00:00Z",
    updated_at: "2026-12-14T10:00:00Z",
    ...overrides,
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
    file_size_bytes: 3_000_000,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
  };
}

function makeProjectDetail(
  assets: MediaAsset[],
  clips: RankingClip[],
  settings: ProjectSettings = DEFAULT_PROJECT_SETTINGS,
): ProjectDetails {
  return {
    summary: {
      id: "proj-1",
      name: "Stage 2D-5B-R Test Project",
      project_dir: "/Users/tester/Projects/stage-2d5br",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 10_000_000,
      preview_thumb_path: null,
      last_opened_at: "2026-12-14T10:00:00Z",
      created_at: "2026-12-14T10:00:00Z",
      updated_at: "2026-12-14T10:00:00Z",
    },
    config: {
      id: "proj-1",
      name: "Stage 2D-5B-R Test Project",
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify(settings),
      created_at: "2026-12-14T10:00:00Z",
      updated_at: "2026-12-14T10:00:00Z",
    },
    ranking_config: {
      id: "rc-1",
      project_id: "proj-1",
      title_text: "Top Moments",
      title_style_json: JSON.stringify(DEFAULT_RANKING_HEADER_STYLE),
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: false,
      playback_mode: "manual",
      updated_at: "2026-12-14T10:00:00Z",
    },
    media_assets: assets,
    ranking_clips: clips,
    schema_version: 3,
  };
}

function setVideoMetrics(
  el: HTMLVideoElement,
  width = 1920,
  height = 1080,
  readyState = 4,
  paused = false,
) {
  Object.defineProperty(el, "videoWidth", { value: width, configurable: true });
  Object.defineProperty(el, "videoHeight", { value: height, configurable: true });
  Object.defineProperty(el, "readyState", { value: readyState, configurable: true });
  Object.defineProperty(el, "paused", { value: paused, configurable: true });
}

function selectTextSubstring(
  editor: HTMLElement,
  lineIndex: number,
  startOffset: number,
  endOffset: number,
) {
  const lineDiv = editor.querySelector<HTMLElement>(`[data-rich-line="${lineIndex}"]`);
  if (!lineDiv) {
    throw new Error(`Missing line ${lineIndex}`);
  }
  const walker = document.createTreeWalker(lineDiv, NodeFilter.SHOW_TEXT);
  let consumed = 0;
  let startNode: Text | null = null;
  let startNodeOffset = 0;
  let endNode: Text | null = null;
  let endNodeOffset = 0;

  let current = walker.nextNode() as Text | null;
  while (current) {
    const len = current.data.length;
    if (!startNode && startOffset <= consumed + len) {
      startNode = current;
      startNodeOffset = Math.max(0, startOffset - consumed);
    }
    if (!endNode && endOffset <= consumed + len) {
      endNode = current;
      endNodeOffset = Math.max(0, endOffset - consumed);
    }
    consumed += len;
    current = walker.nextNode() as Text | null;
  }

  if (!startNode || !endNode) {
    throw new Error(`Could not locate selection offsets ${startOffset}..${endOffset}`);
  }

  const range = document.createRange();
  range.setStart(startNode, startNodeOffset);
  range.setEnd(endNode, endNodeOffset);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  fireEvent.mouseUp(editor);
}

describe("Stage 2D-5B-R — General Settings Canvas Background, WKWebView Transition Fixes & Editable Clip Label", () => {
  let drawImageMock: ReturnType<typeof vi.fn>;
  let clearRectMock: ReturnType<typeof vi.fn>;
  let getContextSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    usePlaybackStore.getState().resetPlayback();
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });

    drawImageMock = vi.fn();
    clearRectMock = vi.fn();
    getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          drawImage: drawImageMock,
          clearRect: clearRectMock,
        }) as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    getContextSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it("controls Canvas Background mode (Blurred / Solid / Original), blur intensity, preload=auto in Blurred mode, and Reset from General Setting", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id);
    const clip2 = makeClip(2, 1, null);
    useProjectStore.setState({ activeProject: makeProjectDetail([vid1], [clip1, clip2]) });

    mockInvoke.mockImplementation(async (cmd: string) => {
      if (cmd === "resolve_media_playback_source") {
        return makeReadySource(GRANT_1);
      }
      return null;
    });

    render(<VideoRankingPage />);

    const videoEl = await screen.findByLabelText("Main preview video player for Video Rank 1");
    // Default new project is Solid mode while paused -> preload="metadata", no blurred canvas
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "solid",
    );
    expect(videoEl).toHaveAttribute("preload", "metadata");
    expect(screen.queryByTestId("preview-blurred-bg-canvas")).not.toBeInTheDocument();

    // Switch General Setting -> Blurred: mounts single-decoder blurred canvas AND upgrades preload="auto" for WKWebView Frame 0
    await user.click(screen.getByTestId("general-bg-mode-blurred"));

    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "blurred",
    );
    expect(screen.getByTestId("preview-blurred-bg-canvas")).toBeInTheDocument();
    expect(videoEl).toHaveAttribute("preload", "auto");
    expect(
      screen.getByTestId("main-ranking-preview-stage").querySelectorAll("video"),
    ).toHaveLength(1);

    // Adjust Blur Intensity preset -> updates canonical intensity & preview blur immediately
    await user.click(screen.getByRole("button", { name: "Set canvas blur intensity to 75%" }));
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-blur-intensity",
      "75",
    );

    // Switch to Original -> unmounts blurred canvas cleanly
    await user.click(screen.getByTestId("general-bg-mode-original"));
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "original",
    );
    expect(screen.queryByTestId("preview-blurred-bg-canvas")).not.toBeInTheDocument();

    // Reset restores Solid #2B2A2A default
    await user.click(screen.getByRole("button", { name: "Reset canvas background to default" }));
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "solid",
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-color",
      "#2B2A2A",
    );
  });

  it("recovers blurred background mirroring across WKWebView transient pause/emptied events during video-to-video and same-asset transitions", async () => {
    const vid1 = makeAsset("vid-1");
    const vid2 = makeAsset("vid-2");
    const clip1 = makeClip(1, 0, vid1.id);
    const clip2 = makeClip(2, 1, vid2.id);
    const clip3SameAs2 = makeClip(3, 2, vid2.id);

    mockInvoke.mockImplementation(
      async (cmd: string, payload?: { input?: { asset_id?: string } }) => {
        if (cmd === "resolve_media_playback_source") {
          return makeReadySource(payload?.input?.asset_id === vid2.id ? GRANT_2 : GRANT_1);
        }
        return null;
      },
    );

    let rafIdCounter = 0;
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = ++rafIdCounter;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      rafCallbacks.delete(id);
    });
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

    const blurredSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      canvas_background: { mode: "blurred", blur_intensity: 60, fill_mode: "cover" },
    };

    render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        projectSettings={blurredSettings}
        clips={[clip1, clip2, clip3SameAs2]}
        assetsById={
          new Map([
            [vid1.id, vid1],
            [vid2.id, vid2],
          ])
        }
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const videoEl = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    setVideoMetrics(videoEl, 1920, 1080, 4, false);

    // Start assembled playback on Clip 1
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoEl);
    fireEvent.playing(videoEl);

    await waitFor(() => {
      expect(drawImageMock).toHaveBeenCalled();
    });

    // Advance from Clip 1 -> Clip 2 (different asset)
    drawImageMock.mockClear();
    clearRectMock.mockClear();
    fireEvent.ended(videoEl);

    await waitFor(() => {
      expect(videoEl).toHaveAttribute("src", `senzmedia://localhost/${GRANT_2}`);
    });

    // Simulate real macOS WKWebView firing `emptied` + transient `pause` during `src` change
    fireEvent(videoEl, new Event("emptied"));
    expect(clearRectMock).toHaveBeenCalled();
    fireEvent.pause(videoEl);

    // Now Clip 2 becomes playable and fires `playing` -> mirror loop MUST resume and draw Clip 2!
    setVideoMetrics(videoEl, 1280, 720, 4, false);
    fireEvent.canPlay(videoEl);
    fireEvent.playing(videoEl);

    expect(drawImageMock).toHaveBeenCalled();
    const callsAfterPlaying = drawImageMock.mock.calls.length;

    // Trigger next scheduled RAF tick -> verifies mirror loop is still alive after transient pause!
    const pendingCbs = Array.from(rafCallbacks.values());
    rafCallbacks.clear();
    act(() => {
      for (const cb of pendingCbs) {
        cb(performance.now() + 16);
      }
    });
    expect(drawImageMock.mock.calls.length).toBeGreaterThan(callsAfterPlaying);

    // Advance from Clip 2 -> Clip 3 (SAME asset `vid2`) -> segmentTransitionNonce forces fresh clear + redraw
    clearRectMock.mockClear();
    drawImageMock.mockClear();
    fireEvent.ended(videoEl);

    await waitFor(() => {
      expect(screen.getByTestId("preview-blurred-bg-canvas")).toHaveAttribute(
        "data-clip-id",
        "slot-3",
      );
    });
    expect(clearRectMock).toHaveBeenCalled();
    fireEvent.seeked(videoEl);
    expect(drawImageMock).toHaveBeenCalled();

    // Real user Pause stops the loop cleanly
    fireEvent.click(screen.getByRole("button", { name: "Pause preview" }));
    expect(pauseSpy).toHaveBeenCalled();
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(playSpy).toHaveBeenCalled();
    rafSpy.mockRestore();
  });

  it("supports per-clip Background override + Reset to Global without breaking other clips", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id);
    const clip2 = makeClip(2, 1, null);
    useProjectStore.setState({ activeProject: makeProjectDetail([vid1], [clip1, clip2]) });

    mockInvoke.mockImplementation(async (cmd: string, payload?: { input?: unknown }) => {
      if (cmd === "resolve_media_playback_source") {
        return makeReadySource(GRANT_1);
      }
      if (cmd === "update_ranking_clip") {
        const inp = payload?.input as { clip_id: string; properties: RankingClipProperties };
        return {
          ...clip1,
          properties_json: JSON.stringify(inp.properties),
          updated_at: "2026-12-14T10:01:00Z",
        };
      }
      return null;
    });

    render(<VideoRankingPage />);

    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(within(rank1Card).getByRole("tab", { name: "Background" }));

    // Initially inheriting Global (Solid)
    const inheritToggle = within(rank1Card).getByRole("switch", {
      name: "Inherit global background for Video Rank 1",
    });
    expect(inheritToggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "solid",
    );

    // Disable Inherit Global and set Clip 1 to Blurred
    await user.click(inheritToggle);
    await user.click(
      within(rank1Card).getByRole("button", { name: "Set Video Rank 1 background mode Blurred" }),
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "blurred",
    );

    // Reset to Global returns Clip 1 to Solid inheritance
    await user.click(
      within(rank1Card).getByRole("button", { name: "Reset Video Rank 1 background to global" }),
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "solid",
    );
  });

  it("edits multi-line Clip Label with per-word formatting, alignment, emoji, Undo/Redo, Reset Formatting & Reset Label with live preview and zero playback restart", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id);
    const clip2 = makeClip(2, 1, null);
    const clip3 = makeClip(3, 2, null);
    const clip4 = makeClip(4, 3, null);

    useProjectStore.setState({
      activeProject: makeProjectDetail([vid1], [clip1, clip2, clip3, clip4]),
    });

    const resolveSpy = vi.fn(async () => makeReadySource(GRANT_1));
    const updateClipSpy = vi.fn(async (input: { title_text: string; properties: RankingClipProperties }) => ({
      ...clip1,
      title_text: input.title_text,
      properties_json: JSON.stringify(input.properties),
      updated_at: "2026-12-14T10:02:00Z",
    }));

    mockInvoke.mockImplementation(async (cmd: string, payload?: { input?: unknown }) => {
      if (cmd === "resolve_media_playback_source") {
        return resolveSpy();
      }
      if (cmd === "update_ranking_clip") {
        return updateClipSpy(
          payload?.input as { title_text: string; properties: RankingClipProperties },
        );
      }
      return null;
    });

    const playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const loadSpy = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    render(<VideoRankingPage />);

    const videoEl = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;
    setVideoMetrics(videoEl, 1920, 1080, 4, false);

    // Start Main Preview playback first to verify live editing NEVER interrupts playback!
    await user.click(screen.getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoEl);
    fireEvent.playing(videoEl);

    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
    const resolvesBeforeEdit = resolveSpy.mock.calls.length;
    const playsBeforeEdit = playSpy.mock.calls.length;

    // Open Rank 1 Video Title tab
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(within(rank1Card).getByRole("tab", { name: "Video Title" }));

    const editor = within(rank1Card).getByTestId("rank-1-clip-label-editor");
    expect(editor.textContent).toBe("Rank clip 01");

    // Select all and replace with multi-line text using Enter
    editor.focus();
    selectTextSubstring(editor, 0, 0, "Rank clip 01".length);
    fireEvent.keyDown(editor, { key: "Backspace" });
    for (const ch of "Funny") {
      fireEvent.keyDown(editor, { key: ch });
    }
    fireEvent.keyDown(editor, { key: "Enter" });
    for (const ch of "Boat Rescue") {
      fireEvent.keyDown(editor, { key: ch });
    }

    // Preview updates immediately across 2 lines with ZERO playback restart and ZERO immediate SQLite keystroke spam!
    const previewLabel = screen.getByTestId("preview-active-clip-title");
    const previewLines = Array.from(previewLabel.querySelectorAll<HTMLElement>("[data-rich-line]"));
    expect(previewLines.map((line) => line.textContent)).toEqual(["Funny", "Boat Rescue"]);
    expect(updateClipSpy).not.toHaveBeenCalled();

    // Select "Boat" on line 1 (offsets 0..4) and color it yellow (#FACC15) + italic
    selectTextSubstring(editor, 1, 0, 4);
    await user.click(
      within(rank1Card).getByRole("button", { name: "Set Video Rank 1 title color #FACC15" }),
    );
    await user.click(
      within(rank1Card).getByRole("button", { name: "Toggle Video Rank 1 title italic" }),
    );

    // Change alignment to left
    await user.click(
      within(rank1Card).getByRole("button", { name: "Align Video Rank 1 clip label left" }),
    );
    expect(
      previewLabel.querySelector<HTMLElement>("[data-line-count]"),
    ).toHaveStyle({ textAlign: "left" });

    // Collapse caret to end of line 1, then insert emoji
    selectTextSubstring(editor, 1, "Boat Rescue".length, "Boat Rescue".length);
    await user.click(
      within(rank1Card).getByRole("button", {
        name: "Insert emoji into Video Rank 1 clip label",
      }),
    );
    await user.click(
      within(rank1Card).getByRole("button", {
        name: "Insert 🔥 emoji into Video Rank 1 clip label",
      }),
    );
    expect(previewLabel.textContent).toContain("🔥");

    // Undo removes emoji, Redo restores it
    await user.click(
      within(rank1Card).getByRole("button", { name: "Undo Video Rank 1 clip label edit" }),
    );
    expect(previewLabel.textContent).not.toContain("🔥");
    await user.click(
      within(rank1Card).getByRole("button", { name: "Redo Video Rank 1 clip label edit" }),
    );
    expect(previewLabel.textContent).toContain("🔥");

    // Reset Formatting preserves edited text while clearing per-word styles
    await user.click(
      within(rank1Card).getByRole("button", {
        name: "Reset Video Rank 1 clip label formatting",
      }),
    );
    expect(previewLabel.textContent).toContain("Funny");
    expect(previewLabel.textContent).toContain("Boat");

    // Reset Label restores default `Rank clip 01`
    await user.click(
      within(rank1Card).getByRole("button", {
        name: "Reset Video Rank 1 clip label to default",
      }),
    );
    expect(editor.textContent).toBe("Rank clip 01");
    expect(previewLabel.textContent).toBe("Rank clip 01");

    // Ranking numbers 1., 2., 3., 4. remain completely untouched and separate!
    expect(screen.getByTestId("preview-ladder-rank-1").textContent).toBe("1.");
    expect(screen.getByTestId("preview-ladder-rank-2").textContent).toBe("2.");
    expect(screen.getByTestId("preview-ladder-rank-3").textContent).toBe("3.");
    expect(screen.getByTestId("preview-ladder-rank-4").textContent).toBe("4.");

    // Playback continuity invariant: ZERO decoder resets, ZERO re-resolutions, ZERO extra play() calls!
    expect(resolveSpy.mock.calls.length).toBe(resolvesBeforeEdit);
    expect(playSpy.mock.calls.length).toBe(playsBeforeEdit);
    expect(loadSpy).not.toHaveBeenCalled();
  });
});
