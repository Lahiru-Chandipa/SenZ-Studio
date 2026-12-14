import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeBlurredCanvasBackingSize } from "../../../src/features/video-ranking/BlurredCanvasBackground";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import {
  computeBackgroundDrawRect,
  resolveRankingFrameComposition,
} from "../../../src/lib/composition/rankingComposition";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  type ProjectSettings,
  type RankingClip,
  type RankingClipProperties,
  type RichTextDocument,
} from "../../../src/lib/schemas/ranking";
import { usePlaybackStore } from "../../../src/stores/playbackStore";

const mockInvoke = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => true,
}));

const GRANT_1 = "1".repeat(64);
const GRANT_2 = "2".repeat(64);
const GRANT_IMG = "a".repeat(64);

function makeAsset(
  id: string,
  kind: MediaAsset["kind"] = "video",
  overrides: Partial<MediaAsset> = {},
): MediaAsset {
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
    ...overrides,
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

function makeReadySource(
  grantId: string,
  kind: MediaAsset["kind"] = "video",
): MediaPlaybackSource {
  return {
    status: "ready",
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    scope: "project",
    kind,
    format: kind === "image" ? "png" : "mp4",
    mime_type: kind === "image" ? "image/png" : "video/mp4",
    file_size_bytes: 3_000_000,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
  };
}

function setVideoMetrics(el: HTMLVideoElement, width = 1920, height = 1080, readyState = 4) {
  Object.defineProperty(el, "videoWidth", { value: width, configurable: true });
  Object.defineProperty(el, "videoHeight", { value: height, configurable: true });
  Object.defineProperty(el, "readyState", { value: readyState, configurable: true });
}

describe("Stage 2D-5B — Blurred Canvas Background, Independent Number Panel & Multiline Clip Labels", () => {
  let drawImageMock: ReturnType<typeof vi.fn>;
  let clearRectMock: ReturnType<typeof vi.fn>;
  let getContextSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    usePlaybackStore.getState().resetPlayback();

    drawImageMock = vi.fn();
    clearRectMock = vi.fn();
    getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((contextId: string) => {
        if (contextId === "2d") {
          return {
            drawImage: drawImageMock,
            clearRect: clearRectMock,
          } as unknown as CanvasRenderingContext2D;
        }
        return null;
      });
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    getContextSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it("computes lightweight aspect-matched backing canvas sizes across 9:16, 16:9, and 1:1", () => {
    expect(computeBlurredCanvasBackingSize(1080, 1920)).toEqual({ width: 135, height: 240 });
    expect(computeBlurredCanvasBackingSize(1920, 1080)).toEqual({ width: 240, height: 135 });
    expect(computeBlurredCanvasBackingSize(1080, 1080)).toEqual({ width: 240, height: 240 });
  });

  it("renders Blurred (single-decoder canvas), Solid, and Original background modes with zero extra video/audio decoders and clean foreground separation", async () => {
    const vid1 = makeAsset("vid-1", "video");
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "resolve_media_playback_source") {
        return Promise.resolve(makeReadySource(GRANT_1, "video"));
      }
      return Promise.resolve(null);
    });

    const blurredSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      canvas_background: { mode: "blurred", blur_intensity: 60, fill_mode: "cover" },
    };

    const { rerender } = render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        backgroundColor="#1A2B3C"
        videoHeightPercent={80}
        rankingTitle="Blurred Demo"
        projectSettings={blurredSettings}
        clips={[makeClip(1, 0, vid1.id)]}
        assetsById={new Map([[vid1.id, vid1]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const videoEl = (await screen.findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;

    // Single decoder invariant: strictly ONE <video> element and ZERO <audio> elements
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(document.querySelectorAll("audio")).toHaveLength(0);
    expect(videoEl.className).toContain("object-contain");

    const bgRoot = screen.getByTestId("preview-canvas-background");
    expect(bgRoot).toHaveAttribute("data-bg-mode", "blurred");
    expect(bgRoot).toHaveAttribute("data-bg-fill-mode", "cover");
    expect(bgRoot).toHaveAttribute("data-bg-blur-intensity", "60");

    const bgCanvas = screen.getByTestId("preview-blurred-bg-canvas") as HTMLCanvasElement;
    expect(bgCanvas).toHaveAttribute("width", "135");
    expect(bgCanvas).toHaveAttribute("height", "240");
    expect(bgCanvas.style.filter).toMatch(/^blur\([0-9.]+px\)$/);
    expect(bgCanvas.style.transform).toBe("scale(1.12)");

    // Simulate decoded video frame -> blurred canvas draws directly from active videoEl with cover crop
    setVideoMetrics(videoEl, 1920, 1080, 4);
    fireEvent.loadedData(videoEl);

    expect(drawImageMock).toHaveBeenCalled();
    const lastCall = drawImageMock.mock.calls.at(-1)!;
    expect(lastCall[0]).toBe(videoEl);
    const expectedRect = computeBackgroundDrawRect(1920, 1080, 135, 240, "cover")!;
    expect(lastCall[1]).toBeCloseTo(expectedRect.sx, 2);
    expect(lastCall[3]).toBeCloseTo(expectedRect.sw, 2);
    expect(lastCall[7]).toBe(135);
    expect(lastCall[8]).toBe(240);

    // Switch to Solid mode -> removes blurred canvas, keeps solid color across canvas
    rerender(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        backgroundColor="#1A2B3C"
        videoHeightPercent={80}
        rankingTitle="Blurred Demo"
        projectSettings={{
          ...DEFAULT_PROJECT_SETTINGS,
          canvas_background: { mode: "solid", blur_intensity: 60, fill_mode: "cover" },
        }}
        clips={[makeClip(1, 0, vid1.id)]}
        assetsById={new Map([[vid1.id, vid1]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute("data-bg-mode", "solid");
    expect(screen.getByTestId("preview-canvas-background")).toHaveStyle({
      backgroundColor: "#1A2B3C",
    });
    expect(screen.queryByTestId("preview-blurred-bg-canvas")).not.toBeInTheDocument();

    // Switch to Original mode -> #000000 matte, no blurred canvas
    rerender(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        backgroundColor="#1A2B3C"
        videoHeightPercent={80}
        rankingTitle="Blurred Demo"
        projectSettings={{
          ...DEFAULT_PROJECT_SETTINGS,
          canvas_background: { mode: "original", blur_intensity: 60, fill_mode: "cover" },
        }}
        clips={[makeClip(1, 0, vid1.id)]}
        assetsById={new Map([[vid1.id, vid1]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveAttribute(
      "data-bg-mode",
      "original",
    );
    expect(screen.getByTestId("preview-canvas-background")).toHaveStyle({
      backgroundColor: "#000000",
    });
    expect(screen.queryByTestId("preview-blurred-bg-canvas")).not.toBeInTheDocument();
  });

  it("renders blurred still-image background reusing the shared image URL without video decoders or animation loops, and handles missing media cleanly", async () => {
    const rafSpy = vi.spyOn(window, "requestAnimationFrame");
    const img1 = makeAsset("img-1", "image");
    const missingAsset = makeAsset("vid-missing", "video", { is_missing: true });

    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "resolve_media_playback_source") {
        return Promise.resolve(makeReadySource(GRANT_IMG, "image"));
      }
      return Promise.resolve(null);
    });

    const blurredSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      canvas_background: { mode: "blurred", blur_intensity: 50, fill_mode: "cover" },
    };

    const { rerender } = render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        backgroundColor="#2B2A2A"
        projectSettings={blurredSettings}
        clips={[makeClip(1, 0, img1.id)]}
        assetsById={new Map([[img1.id, img1]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    const fgImg = await screen.findByLabelText("Main preview image for Video Rank 1");
    const bgImg = screen.getByTestId("preview-blurred-bg-image");
    expect(bgImg).toHaveAttribute("src", `senzmedia://localhost/${GRANT_IMG}`);
    expect(fgImg).toHaveAttribute("src", `senzmedia://localhost/${GRANT_IMG}`);
    expect(bgImg.className).toContain("object-cover");
    expect(fgImg.className).toContain("object-contain");
    expect(bgImg.style.filter).toMatch(/^blur\([0-9.]+px\)$/);
    expect(bgImg.style.transform).toBe("scale(1.12)");
    expect(document.querySelectorAll("video")).toHaveLength(0);
    expect(rafSpy).not.toHaveBeenCalled();

    // Missing media -> blurred backdrop unmounts cleanly (no stale image frame)
    rerender(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        backgroundColor="#2B2A2A"
        projectSettings={blurredSettings}
        clips={[makeClip(1, 0, missingAsset.id)]}
        assetsById={new Map([[missingAsset.id, missingAsset]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );
    expect(screen.queryByTestId("preview-blurred-bg-image")).not.toBeInTheDocument();
    expect(screen.queryByTestId("preview-blurred-bg-canvas")).not.toBeInTheDocument();
    expect(screen.getByText("Missing Media")).toBeInTheDocument();
  });

  it("renders all 4 ranking numbers for 4 empty slots, 3 numbers for 3 slots with 1 video, respects shuffle, active-rank highlights, panel layout, overrides, and disabled toggle", async () => {
    const vid2 = makeAsset("vid-2", "video");
    mockInvoke.mockImplementation((cmd: string) => {
      if (cmd === "resolve_media_playback_source") {
        return Promise.resolve(makeReadySource(GRANT_2, "video"));
      }
      return Promise.resolve(null);
    });

    // 1. Four empty slots -> 1., 2., 3., 4. visible alongside non-blocking Preview Empty hint
    const emptyFour = [1, 2, 3, 4].map((r) => makeClip(r, r - 1, null));
    const { rerender } = render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Empty Four Slots"
        clips={emptyFour}
        assetsById={new Map()}
      />,
    );

    expect(screen.getByText("Preview Empty")).toBeInTheDocument();
    expect(screen.getByTestId("preview-ranking-title").textContent).toBe("Empty Four Slots");
    for (const r of [1, 2, 3, 4]) {
      const node = screen.getByTestId(`preview-ladder-rank-${r}`);
      expect(node.textContent).toBe(`${r}.`);
      expect(node).toHaveAttribute("data-assigned", "false");
    }

    // 2. Three slots with only Rank 2 assigned, shuffled order, active highlight "color", custom panel layout,
    // per-clip override on Rank 1, and hidden clip label on Rank 2 (must NEVER hide numbers!)
    const rank1OverrideProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      number_appearance: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
        inherit_global: false,
        color: "#EF4444",
        size_percent: 150,
      },
    };
    const rank2HiddenLabelProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      title_style: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        enabled: false,
      },
    };
    const customSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      ranking_numbers: {
        ...DEFAULT_PROJECT_SETTINGS.ranking_numbers,
        enabled: true,
        font_family: "Impact",
        color: "#60A5FA",
        panel: {
          x_percent: 8,
          y_percent: 24,
          width_percent: 32,
          height_percent: 50,
          horizontal_align: "center",
          vertical_align: "bottom",
          row_spacing_px: 14,
          proportional_scale: false,
        },
        active_highlight_mode: "color",
        active_highlight_color: "#FACC15",
      },
    };

    const threeClips = [
      makeClip(1, 2, null, rank1OverrideProps),
      makeClip(2, 0, vid2.id, rank2HiddenLabelProps),
      makeClip(3, 1, null),
    ];

    rerender(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Three Slots One Video"
        projectSettings={customSettings}
        customPlaybackOrder={true}
        playbackMode="shuffle"
        clips={threeClips}
        assetsById={new Map([[vid2.id, vid2]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    await screen.findByLabelText("Main preview video player for Video Rank 2");

    // Panel respects X/Y/W/H, alignment, and row spacing
    const panel = screen.getByTestId("preview-ranking-number-panel");
    expect(panel).toHaveStyle({
      left: "8%",
      top: "24%",
      width: "32%",
      height: "50%",
      alignItems: "center",
      justifyContent: "flex-end",
    });
    expect(screen.getByTestId("preview-ranking-ladder")).toHaveStyle({ gap: "14px" });

    // Ascending 1., 2., 3. preserved despite shuffle; ONLY Rank 2 highlighted; Rank 1 uses custom red override
    const r1 = screen.getByTestId("preview-ladder-rank-1");
    const r2 = screen.getByTestId("preview-ladder-rank-2");
    const r3 = screen.getByTestId("preview-ladder-rank-3");
    expect([r1.textContent, r2.textContent, r3.textContent]).toEqual(["1.", "2.", "3."]);
    expect(r1).toHaveStyle({ color: "#EF4444" });
    expect(r1).not.toHaveAttribute("data-highlighted");
    expect(r2).toHaveAttribute("data-highlighted", "true");
    expect(r2).toHaveAttribute("data-active-highlight", "color");
    expect(r2).toHaveStyle({ color: "#FACC15" });
    expect(r3).toHaveStyle({ color: "#60A5FA" });
    expect(r3).not.toHaveAttribute("data-highlighted");

    // Hidden clip label never hides numbers
    expect(screen.queryByTestId("preview-active-clip-title")).not.toBeInTheDocument();

    // Disabling global ranking numbers hides ONLY the number panel (header & foreground stay intact)
    rerender(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Three Slots One Video"
        projectSettings={{
          ...customSettings,
          ranking_numbers: { ...customSettings.ranking_numbers, enabled: false },
        }}
        customPlaybackOrder={true}
        playbackMode="shuffle"
        clips={threeClips}
        assetsById={new Map([[vid2.id, vid2]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );
    expect(screen.queryByTestId("preview-ranking-number-panel")).not.toBeInTheDocument();
    expect(screen.getByTestId("preview-ranking-title")).toBeInTheDocument();
  });

  it("renders independent multi-line per-word rich-text clip labels safely without combining with numbers or header title", async () => {
    const vid1 = makeAsset("vid-1", "video");
    mockInvoke.mockResolvedValue(makeReadySource(GRANT_1, "video"));

    const multilineDoc: RichTextDocument = {
      schemaVersion: 1,
      lines: [
        {
          runs: [
            { text: "Don't ", style: { color: "#FFFFFF", bold: true } },
            { text: "laugh", style: { color: "#EF4444", italic: true } },
          ],
        },
        {
          runs: [
            { text: "<b>escaped</b> ", style: { color: "#FACC15", font_family: "Impact" } },
            { text: "challenge", style: { color: "#60A5FA", font_size: 40 } },
          ],
        },
      ],
    };

    const clipProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      title_style: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        enabled: true,
        x_percent: 42,
        y_percent: 72,
        stroke_color: "#111827",
        stroke_width: 4,
        rich_text: multilineDoc,
      },
    };

    render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Project Ranking Header"
        projectSettings={{
          ...DEFAULT_PROJECT_SETTINGS,
          ranking_numbers: { ...DEFAULT_PROJECT_SETTINGS.ranking_numbers, enabled: false },
        }}
        clips={[makeClip(1, 0, vid1.id, clipProps)]}
        assetsById={new Map([[vid1.id, vid1]])}
        projectId="proj-1"
        isTemporarySession={false}
      />,
    );

    await screen.findByLabelText("Main preview video player for Video Rank 1");

    // Ranking numbers hidden, yet clip label renders independently with 2 genuine lines and per-word styles
    expect(screen.queryByTestId("preview-ranking-number-panel")).not.toBeInTheDocument();
    const labelEl = screen.getByTestId("preview-active-clip-title");
    expect(labelEl).toHaveStyle({ left: "42%", top: "72%" });
    expect(labelEl).toHaveAttribute("data-stroke-width", "4");
    expect(labelEl).toHaveAttribute("data-stroke-color", "#111827");
    expect(labelEl.querySelectorAll("[data-rich-line]")).toHaveLength(2);
    expect(labelEl.querySelector("b")).toBeNull(); // strictly escaped, zero dangerouslySetInnerHTML

    const runs = labelEl.querySelectorAll<HTMLElement>("[data-rich-run]");
    expect(runs).toHaveLength(4);
    expect(runs[1]).toHaveStyle({ color: "#EF4444", fontStyle: "italic" });
    expect(runs[2]!.textContent).toBe("<b>escaped</b> ");
    expect(runs[2]).toHaveStyle({ color: "#FACC15" });
    expect(runs[3]).toHaveStyle({ color: "#60A5FA" });
  });

  it("handles play/pause loop cancellation, paused seek redraw, clip-to-clip & same-asset transitions without stale frames, and deterministic unmount cleanup", async () => {
    const vid1 = makeAsset("vid-1", "video");
    const vid2 = makeAsset("vid-2", "video");
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(() => Promise.resolve());
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    const activeRafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextRafId++;
        activeRafCallbacks.set(id, cb);
        return id;
      });
    const cancelRafSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id: number) => {
        activeRafCallbacks.delete(id);
      });

    mockInvoke.mockImplementation((cmd: string, args?: { input?: { asset_id?: string } }) => {
      if (cmd === "resolve_media_playback_source") {
        const aid = args?.input?.asset_id;
        return Promise.resolve(makeReadySource(aid === "vid-2" ? GRANT_2 : GRANT_1, "video"));
      }
      return Promise.resolve(null);
    });

    const blurredSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      canvas_background: { mode: "blurred", blur_intensity: 55, fill_mode: "cover" },
    };

    const clips = [
      makeClip(1, 0, vid1.id, DEFAULT_RANKING_CLIP_PROPERTIES, {
        start_us: 0,
        end_us: 3_000_000,
      }),
      makeClip(2, 1, vid1.id, DEFAULT_RANKING_CLIP_PROPERTIES, {
        start_us: 4_000_000,
        end_us: 6_000_000,
      }),
      makeClip(3, 2, vid2.id, DEFAULT_RANKING_CLIP_PROPERTIES, {
        start_us: 0,
        end_us: 3_000_000,
      }),
    ];

    const { unmount } = render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        projectSettings={blurredSettings}
        clips={clips}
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
    const bgCanvas = screen.getByTestId("preview-blurred-bg-canvas") as HTMLCanvasElement;
    setVideoMetrics(videoEl, 1920, 1080, 4);

    // 1. Paused seek redraws a single fresh blurred frame without starting an animation loop
    const drawsBeforeSeek = drawImageMock.mock.calls.length;
    fireEvent.seeked(videoEl);
    expect(drawImageMock.mock.calls.length).toBe(drawsBeforeSeek + 1);
    expect(activeRafCallbacks.size).toBe(0);

    // 2. Start playback -> schedules frame sync; Pause -> cancels ALL animation callbacks cleanly
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoEl);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));
    expect(rafSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Pause preview" }));
    expect(pauseSpy).toHaveBeenCalled();
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(activeRafCallbacks.size).toBe(0);

    // 3. Resume -> transition across same-asset clip (Rank 1 -> Rank 2) and distinct clip (Rank 2 -> Rank 3)
    // clearing canvas before each cut so stale frames never appear, keeping strictly 1 <video> element!
    fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(2));

    clearRectMock.mockClear();
    videoEl.currentTime = 3.0;
    fireEvent.timeUpdate(videoEl);

    await screen.findByLabelText("Main preview video player for Video Rank 2");
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(clearRectMock).toHaveBeenCalled();

    clearRectMock.mockClear();
    videoEl.currentTime = 6.0;
    fireEvent.timeUpdate(videoEl);

    const videoOnRank3 = (await screen.findByLabelText(
      "Main preview video player for Video Rank 3",
    )) as HTMLVideoElement;
    expect(videoOnRank3).toBe(videoEl); // persistent single decoder reused!
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(clearRectMock).toHaveBeenCalled();

    // 4. Unmount cancels all loops and releases backing canvas buffer (width=0, height=0)
    unmount();
    expect(activeRafCallbacks.size).toBe(0);
    expect(bgCanvas.width).toBe(0);
    expect(bgCanvas.height).toBe(0);
  });

  it("keeps pure composition & background draw-rect evaluation fast across 1,000 frame iterations", () => {
    const slots = [1, 2, 3, 4, 5].map((rank) => ({
      clipId: `slot-${rank}`,
      rankNumber: rank,
      isAssigned: rank <= 3,
      properties: DEFAULT_RANKING_CLIP_PROPERTIES,
    }));
    const settings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      canvas_background: { mode: "blurred", blur_intensity: 65, fill_mode: "cover" },
    };

    const startMs = performance.now();
    for (let i = 0; i < 1000; i += 1) {
      const comp = resolveRankingFrameComposition({
        canvas: { width: 1080, height: 1920 },
        backgroundColor: "#2B2A2A",
        videoHeightPercent: 80,
        rankingTitle: "Benchmark Title",
        projectSettings: settings,
        slots,
        activeClip: {
          clipId: "slot-1",
          rankNumber: 1,
          titleText: "Line 1\nLine 2",
          properties: DEFAULT_RANKING_CLIP_PROPERTIES,
        },
      });
      const backing = computeBlurredCanvasBackingSize(comp.canvas.width, comp.canvas.height);
      computeBackgroundDrawRect(1920, 1080, backing.width, backing.height, comp.canvasBackground.fillMode);
    }
    const elapsedMs = performance.now() - startMs;

    // Pure JS composition math for 1,000 frames should easily finish well under 500ms
    expect(elapsedMs).toBeLessThan(500);
  });
});
