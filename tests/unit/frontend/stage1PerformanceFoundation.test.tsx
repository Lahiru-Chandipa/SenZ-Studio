import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildRankingPreviewSequence,
  createValidatedClipPropertiesCache,
} from "../../../src/lib/composition/rankingPreviewSequence";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import type { MediaPlaybackSource } from "../../../src/lib/schemas/playback";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import * as rankingSchemas from "../../../src/lib/schemas/ranking";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  type RankingClip,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const renderCounters = {
  stageRenders: 0,
  cardRendersByRank: new Map<number, number>(),
  mediaStripRenders: 0,
  playbackOrderRenders: 0,
};

const mockInvoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  isTauri: () => true,
}));

vi.mock("../../../src/features/video-ranking/RankingPreviewStage", async (importOriginal) => {
  const mod = await importOriginal<
    typeof import("../../../src/features/video-ranking/RankingPreviewStage")
  >();
  const orig = mod.RankingPreviewStage as unknown as {
    type: React.ComponentType<Record<string, unknown>>;
    compare?: (
      prev: Record<string, unknown>,
      next: Record<string, unknown>,
    ) => boolean;
  };
  const Wrapped = React.memo(function TrackedStage(props: Record<string, unknown>) {
    renderCounters.stageRenders += 1;
    return React.createElement(orig.type, props);
  }, orig.compare);
  return { ...mod, RankingPreviewStage: Wrapped };
});

vi.mock("../../../src/features/video-ranking/RankingClipCard", async (importOriginal) => {
  const mod = await importOriginal<
    typeof import("../../../src/features/video-ranking/RankingClipCard")
  >();
  const orig = mod.RankingClipCard as unknown as {
    type: React.ComponentType<{ rankNumber: number } & Record<string, unknown>>;
    compare?: (
      prev: { rankNumber: number } & Record<string, unknown>,
      next: { rankNumber: number } & Record<string, unknown>,
    ) => boolean;
  };
  const Wrapped = React.memo(function TrackedCard(
    props: { rankNumber: number } & Record<string, unknown>,
  ) {
    renderCounters.cardRendersByRank.set(
      props.rankNumber,
      (renderCounters.cardRendersByRank.get(props.rankNumber) ?? 0) + 1,
    );
    return React.createElement(orig.type, props);
  }, orig.compare);
  return { ...mod, RankingClipCard: Wrapped };
});

vi.mock("../../../src/features/video-ranking/ProjectMediaStrip", async (importOriginal) => {
  const mod = await importOriginal<
    typeof import("../../../src/features/video-ranking/ProjectMediaStrip")
  >();
  const orig = mod.ProjectMediaStrip as unknown as {
    type: React.ComponentType<Record<string, unknown>>;
    compare?: (
      prev: Record<string, unknown>,
      next: Record<string, unknown>,
    ) => boolean;
  };
  const Wrapped = React.memo(function TrackedMediaStrip(props: Record<string, unknown>) {
    renderCounters.mediaStripRenders += 1;
    return React.createElement(orig.type, props);
  }, orig.compare);
  return { ...mod, ProjectMediaStrip: Wrapped };
});

vi.mock("../../../src/features/video-ranking/PlaybackOrderSection", async (importOriginal) => {
  const mod = await importOriginal<
    typeof import("../../../src/features/video-ranking/PlaybackOrderSection")
  >();
  const orig = mod.PlaybackOrderSection as unknown as {
    type: React.ComponentType<Record<string, unknown>>;
    compare?: (
      prev: Record<string, unknown>,
      next: Record<string, unknown>,
    ) => boolean;
  };
  const Wrapped = React.memo(function TrackedPlaybackOrder(props: Record<string, unknown>) {
    renderCounters.playbackOrderRenders += 1;
    return React.createElement(orig.type, props);
  }, orig.compare);
  return { ...mod, PlaybackOrderSection: Wrapped };
});

import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";

const GRANT_1 = "a".repeat(64);
const GRANT_2 = "b".repeat(64);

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
  assetId: string | null,
  overrides?: Partial<RankingClip>,
): RankingClip {
  return {
    id: `slot-${rankNumber}`,
    ranking_config_id: "rc-1",
    rank_number: rankNumber,
    playback_order: rankNumber - 1,
    media_asset_id: assetId,
    start_us: 0,
    end_us: assetId ? 5_000_000 : 0,
    volume: 1,
    title_text: `Rank clip 0${rankNumber}`,
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-04-12T10:00:00Z",
    updated_at: "2026-04-12T10:00:00Z",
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
    file_size_bytes: 2_097_152,
    native_preview_support: "supported",
    unsupported_reason: null,
    error_code: null,
    error_message: null,
  };
}

function makeProject(
  projectId: string,
  clips: RankingClip[],
  assets: MediaAsset[],
): ProjectDetails {
  return {
    summary: {
      id: projectId,
      name: `Project ${projectId}`,
      project_dir: `/tmp/${projectId}`,
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      duration_us: 0,
      preview_thumb_path: null,
      created_at: "2026-04-12T10:00:00Z",
      updated_at: "2026-04-12T10:00:00Z",
      last_opened_at: "2026-04-12T10:00:00Z",
    },
    schema_version: 3,
    config: {
      id: projectId,
      name: `Project ${projectId}`,
      width: 1080,
      height: 1920,
      fps: { num: 30, den: 1 },
      background_color: "#2B2A2A",
      settings_json: JSON.stringify(DEFAULT_PROJECT_SETTINGS),
      created_at: "2026-04-12T10:00:00Z",
      updated_at: "2026-04-12T10:00:00Z",
    },
    ranking_config: {
      id: `rc-${projectId}`,
      project_id: projectId,
      title_text: "Initial Title",
      title_style_json: JSON.stringify(DEFAULT_RANKING_HEADER_STYLE),
      video_height_percent: 80,
      background_color: "#2B2A2A",
      enable_caption: false,
      custom_playback_order: false,
      playback_mode: "manual",
      updated_at: "2026-04-12T10:00:00Z",
    },
    media_assets: assets,
    ranking_clips: clips,
  };
}

describe("Stage 1 — Performance Foundation & React Rendering Optimization", () => {
  beforeEach(() => {
    renderCounters.stageRenders = 0;
    renderCounters.cardRendersByRank.clear();
    renderCounters.mediaStripRenders = 0;
    renderCounters.playbackOrderRenders = 0;
    mockInvoke.mockReset();
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    usePlaybackStore.getState().resetPlayback();
    (window as unknown as { __TAURI_INTERNALS__?: Record<string, unknown> }).__TAURI_INTERNALS__ = {};
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  });

  afterEach(() => {
    delete (window as unknown as { __TAURI_INTERNALS__?: Record<string, unknown> })
      .__TAURI_INTERNALS__;
  });

  describe("PERF-1 — Isolated Main Ranking Preview playback clock & stage memoization", () => {
    it("does NOT re-render RankingPreviewStage across 20 animation-frame ticks while keeping timecode, progress, seek, pause/resume, segment changes, and fullscreen working", async () => {
      const rafCallbacks: FrameRequestCallback[] = [];
      const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      const cafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

      mockInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "resolve_media_playback_source") {
          const input = args?.input as { asset_id?: string } | undefined;
          return Promise.resolve(
            makeReadySource(input?.asset_id === "asset-2" ? GRANT_2 : GRANT_1),
          );
        }
        return Promise.resolve(null);
      });

      const asset1 = makeAsset("asset-1");
      const asset2 = makeAsset("asset-2");
      const clips = [makeClip(1, "asset-1"), makeClip(2, "asset-2")];
      const assetsById = new Map([
        [asset1.id, asset1],
        [asset2.id, asset2],
      ]);

      render(
        <RankingPreviewPanel
          width={1080}
          height={1920}
          fpsLabel="30 fps"
          backgroundColor="#2B2A2A"
          videoHeightPercent={80}
          rankingTitle="Top Moments"
          headerStyle={DEFAULT_RANKING_HEADER_STYLE}
          projectSettings={DEFAULT_PROJECT_SETTINGS}
          customPlaybackOrder={false}
          playbackMode="manual"
          clips={clips}
          assetsById={assetsById}
          projectId="proj-1"
          isTemporarySession={false}
        />,
      );

      const videoEl = await waitFor(() => {
        const el = document.querySelector("video") as HTMLVideoElement | null;
        if (!el || !el.getAttribute("src")) throw new Error("waiting for video src");
        return el;
      });

      Object.defineProperty(videoEl, "readyState", { configurable: true, value: 4 });
      Object.defineProperty(videoEl, "paused", { configurable: true, value: false });
      fireEvent.canPlay(videoEl);

      // Start playback
      fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Pause preview" })).toBeInTheDocument();
        expect(rafCallbacks.length).toBeGreaterThan(0);
      });

      // 1. Advance across 20 animation frames (0.1s -> 2.0s out of 10.0s total)
      const stageRendersBeforeTicks = renderCounters.stageRenders;
      for (let i = 1; i <= 20; i += 1) {
        Object.defineProperty(videoEl, "currentTime", { configurable: true, value: i * 0.1 });
        const cb = rafCallbacks.pop();
        if (cb) {
          act(() => {
            cb(i * 16.67);
          });
        }
      }

      // RankingPreviewStage MUST NOT re-render during RAF playback ticks!
      expect(renderCounters.stageRenders - stageRendersBeforeTicks).toBe(0);

      // 2 & 3. Transport timecode and progress bar updated accurately to 0:02 / 0:10 (20%)
      expect(screen.getByTestId("main-preview-timecode")).toHaveTextContent("0:02 / 0:10");
      expect(screen.getByTestId("preview-progress-fill")).toHaveStyle({ width: "20%" });
      const seekSlider = screen.getByRole("slider", { name: "Seek preview" }) as HTMLInputElement;
      expect(Number(seekSlider.value)).toBe(2_000_000);

      // 4 & 5. Pause and resume preserve position accurately
      fireEvent.click(screen.getByRole("button", { name: "Pause preview" }));
      expect(screen.getByRole("button", { name: "Play preview" })).toBeInTheDocument();
      expect(screen.getByTestId("main-preview-timecode")).toHaveTextContent("0:02 / 0:10");

      fireEvent.click(screen.getByRole("button", { name: "Play preview" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Pause preview" })).toBeInTheDocument();
      });

      // 4 (same-segment seek): Seeking within Clip 1 updates timecode & progress without re-rendering stage
      const stageRendersBeforeSameSegmentSeek = renderCounters.stageRenders;
      fireEvent.change(seekSlider, { target: { value: "3000000" } });
      expect(screen.getByTestId("main-preview-timecode")).toHaveTextContent("0:03 / 0:10");
      expect(screen.getByTestId("preview-progress-fill")).toHaveStyle({ width: "30%" });
      expect(renderCounters.stageRenders - stageRendersBeforeSameSegmentSeek).toBe(0);

      // 6. Segment change (seeking into Clip 2 at 6.0s) DOES update RankingPreviewStage composition
      const stageRendersBeforeSegmentChange = renderCounters.stageRenders;
      fireEvent.change(seekSlider, { target: { value: "6000000" } });
      await waitFor(() => {
        expect(screen.getByTestId("preview-active-clip-title")).toHaveAttribute(
          "data-clip-id",
          "slot-2",
        );
      });
      expect(renderCounters.stageRenders).toBeGreaterThan(stageRendersBeforeSegmentChange);
      expect(screen.getByTestId("main-preview-timecode")).toHaveTextContent("0:06 / 0:10");

      // 7. Fullscreen continues working and includes the transport overlay inside stageContainerRef
      const stageEl = screen.getByTestId("main-ranking-preview-stage");
      expect(stageEl.contains(screen.getByTestId("preview-transport-overlay"))).toBe(true);
      const requestFullscreenSpy = vi.fn().mockResolvedValue(undefined);
      stageEl.requestFullscreen = requestFullscreenSpy;
      fireEvent.click(screen.getByRole("button", { name: "Fullscreen preview" }));
      expect(requestFullscreenSpy).toHaveBeenCalledTimes(1);

      rafSpy.mockRestore();
      cafSpy.mockRestore();
    });
  });

  describe("PERF-2 — Workspace & RankingClipCard render isolation", () => {
    it("prevents unrelated RankingClipCard, ProjectMediaStrip, and PlaybackOrderSection re-renders during single-clip, Main Title, and General Settings edits while preserving selection, reorder, delete, and save/reopen", async () => {
      const asset1 = makeAsset("asset-1");
      const initialProject = makeProject(
        "proj-1",
        [
          makeClip(1, "asset-1"),
          makeClip(2, "asset-1"),
          makeClip(3, "asset-1"),
          makeClip(4, "asset-1"),
        ],
        [asset1],
      );

      mockInvoke.mockImplementation((cmd: string, args?: Record<string, unknown>) => {
        if (cmd === "resolve_media_playback_source") {
          return Promise.resolve(makeReadySource(GRANT_1));
        }
        if (cmd === "reorder_ranking_clips") {
          const input = args?.input as { ordered_clip_ids: string[]; update_rank_numbers?: boolean };
          const current = useProjectStore.getState().activeProject?.ranking_clips ?? [];
          const byId = new Map(current.map((c) => [c.id, c]));
          const reordered = input.ordered_clip_ids.map((id, idx) => ({
            ...byId.get(id)!,
            rank_number: input.update_rank_numbers ? idx + 1 : byId.get(id)!.rank_number,
            playback_order: idx,
          }));
          return Promise.resolve(reordered);
        }
        if (cmd === "delete_ranking_clip") {
          const clipId = args?.clipId as string;
          const current = useProjectStore.getState().activeProject?.ranking_clips ?? [];
          const remaining = current
            .filter((c) => c.id !== clipId)
            .map((c, idx) => ({ ...c, rank_number: idx + 1, playback_order: idx }));
          return Promise.resolve(remaining);
        }
        if (cmd === "save_project_draft") {
          const input = args?.input as {
            ranking_title: string;
            video_height_percent: number;
            enable_caption: boolean;
          };
          const active = useProjectStore.getState().activeProject!;
          return Promise.resolve({
            ...active,
            ranking_config: {
              ...active.ranking_config,
              title_text: input.ranking_title,
              video_height_percent: input.video_height_percent,
              enable_caption: input.enable_caption,
              updated_at: "2026-04-12T10:05:00Z",
            },
          });
        }
        return Promise.resolve(null);
      });

      useProjectStore.setState({ activeProject: initialProject });
      render(<VideoRankingPage />);

      const resetCounters = () => {
        renderCounters.cardRendersByRank.clear();
        renderCounters.mediaStripRenders = 0;
        renderCounters.playbackOrderRenders = 0;
      };
      const cardSnapshot = () =>
        Object.fromEntries(
          [...renderCounters.cardRendersByRank.entries()].sort((a, b) => a[0] - b[0]),
        );

      // 1. Editing Clip 1 re-renders ONLY Clip 1 (0 unrelated clip cards, 0 media strip, 0 playback order)
      resetCounters();
      act(() => {
        useProjectStore.getState().patchRankingSlotLocal("slot-1", {
          title_text: "Edited Clip 1",
          properties: {
            ...DEFAULT_RANKING_CLIP_PROPERTIES,
            position: { ...DEFAULT_RANKING_CLIP_PROPERTIES.position, left: 12 },
          },
        });
      });
      expect(cardSnapshot()).toEqual({ 1: 1 });
      expect(renderCounters.mediaStripRenders).toBe(0);
      expect(renderCounters.playbackOrderRenders).toBe(0);

      // 2. Editing Main Ranking Title (Header Bar toggle) triggers 0 RankingClipCard renders
      const headerBarToggle = screen.getByRole("switch", { name: /header bar/i });
      resetCounters();
      fireEvent.click(headerBarToggle);
      expect(cardSnapshot()).toEqual({});
      expect(renderCounters.mediaStripRenders).toBe(0);
      expect(renderCounters.playbackOrderRenders).toBe(0);

      // 3. Changing General Settings (Enable Caption toggle) triggers 0 RankingClipCard renders
      const captionToggle = screen.getByRole("switch", { name: /caption/i });
      resetCounters();
      fireEvent.click(captionToggle);
      expect(cardSnapshot()).toEqual({});
      expect(renderCounters.mediaStripRenders).toBe(0);
      expect(renderCounters.playbackOrderRenders).toBe(0);

      // 4. Ranking slot selection still works
      fireEvent.click(screen.getByRole("button", { name: /^Video Rank 2/i }));
      expect(usePlaybackStore.getState().selectedClipId).toBe("slot-2");

      // 5. Reordering still works (Move Video Rank 2 up -> slot-2 becomes Rank 1)
      fireEvent.click(screen.getByRole("button", { name: "Move Video Rank 2 up" }));
      await waitFor(() => {
        const ranks = useProjectStore
          .getState()
          .activeProject?.ranking_clips.map((c) => `${c.id}:${c.rank_number}`);
        expect(ranks?.[0]).toBe("slot-2:1");
      });

      // 6. Deleting still works (Delete Video Rank 4)
      fireEvent.click(screen.getByRole("button", { name: "Delete Video Rank 4" }));
      await waitFor(() => {
        expect(useProjectStore.getState().activeProject?.ranking_clips).toHaveLength(3);
      });

      // 7. Save as Draft + close + reopen preserves settings
      fireEvent.click(screen.getByRole("button", { name: /Save as Draft/i }));
      await waitFor(() => {
        expect(useProjectStore.getState().activeProject?.ranking_config.enable_caption).toBe(true);
      });
      const savedProject = useProjectStore.getState().activeProject!;
      act(() => {
        useProjectStore.setState({ activeProject: null });
      });
      act(() => {
        useProjectStore.setState({ activeProject: savedProject });
      });
      expect(screen.getByRole("switch", { name: /caption/i })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    });
  });

  describe("PERF-3 — Eliminate duplicate JSON.parse & Zod validation with scoped cache", () => {
    it("parses each clip at most once per build, reuses cached validated properties for unchanged clips, revalidates changed clips, handles invalid & legacy JSON, isolates projects, and preserves order/duration", () => {
      const asset1 = makeAsset("asset-1");
      const assetsById = new Map([[asset1.id, asset1]]);
      const clips = [1, 2, 3, 4, 5].map((n) =>
        makeClip(n, "asset-1", { start_us: 0, end_us: n * 1_000_000 }),
      );

      const jsonParseSpy = vi.spyOn(JSON, "parse");
      const zodSafeParseSpy = vi.spyOn(rankingSchemas.RankingClipPropertiesSchema, "safeParse");

      // 1. Standalone single build without external cache: parses ONCE per clip (5, never 10)
      const standaloneSeq = buildRankingPreviewSequence({
        clips,
        assetsById,
        customPlaybackOrder: false,
        playbackMode: "manual",
      });
      expect(jsonParseSpy).toHaveBeenCalledTimes(5);
      expect(zodSafeParseSpy).toHaveBeenCalledTimes(5);
      // 7. Sequence ordering & total duration preserved (1+2+3+4+5 = 15s)
      expect(standaloneSeq.segments.map((s) => s.clipId)).toEqual([
        "slot-1",
        "slot-2",
        "slot-3",
        "slot-4",
        "slot-5",
      ]);
      expect(standaloneSeq.totalDurationUs).toBe(15_000_000);

      // 2. Scoped cache across builds: initial build parses 5, editing 1 clip parses ONLY 1!
      jsonParseSpy.mockClear();
      zodSafeParseSpy.mockClear();
      const cacheA = createValidatedClipPropertiesCache("proj-A");

      const firstCached = buildRankingPreviewSequence({
        clips,
        assetsById,
        customPlaybackOrder: false,
        playbackMode: "manual",
        propertiesCache: cacheA,
      });
      expect(jsonParseSpy).toHaveBeenCalledTimes(5);
      expect(zodSafeParseSpy).toHaveBeenCalledTimes(5);
      expect(cacheA.size).toBe(5);

      jsonParseSpy.mockClear();
      zodSafeParseSpy.mockClear();

      // Rebuild with 0 property changes (e.g. toggling custom playback order) -> 0 parses!
      buildRankingPreviewSequence({
        clips,
        assetsById,
        customPlaybackOrder: true,
        playbackMode: "manual",
        propertiesCache: cacheA,
      });
      expect(jsonParseSpy).toHaveBeenCalledTimes(0);
      expect(zodSafeParseSpy).toHaveBeenCalledTimes(0);

      // 3. Edit ONLY Clip 1 -> exactly 1 JSON.parse + 1 Zod safeParse; unchanged clips keep object identity
      const editedClips = clips.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              properties_json: JSON.stringify({
                ...DEFAULT_RANKING_CLIP_PROPERTIES,
                position: { ...DEFAULT_RANKING_CLIP_PROPERTIES.position, left: 24 },
              }),
            }
          : c,
      );
      const afterEdit = buildRankingPreviewSequence({
        clips: editedClips,
        assetsById,
        customPlaybackOrder: false,
        playbackMode: "manual",
        propertiesCache: cacheA,
      });
      expect(jsonParseSpy).toHaveBeenCalledTimes(1);
      expect(zodSafeParseSpy).toHaveBeenCalledTimes(1);
      expect(afterEdit.segments[0]!.properties.position.left).toBe(24);
      expect(afterEdit.segments[1]!.properties).toBe(firstCached.segments[1]!.properties);

      // Deleted clips are pruned so cache never leaks memory
      buildRankingPreviewSequence({
        clips: editedClips.slice(0, 3),
        assetsById,
        customPlaybackOrder: false,
        playbackMode: "manual",
        propertiesCache: cacheA,
      });
      expect(cacheA.size).toBe(3);

      // 4. Invalid JSON still produces safe default fallback
      const invalidClip = makeClip(1, "asset-1", { properties_json: "{not-valid-json" });
      const invalidSeq = buildRankingPreviewSequence({
        clips: [invalidClip],
        assetsById,
        customPlaybackOrder: false,
        playbackMode: "manual",
        propertiesCache: createValidatedClipPropertiesCache("invalid-test"),
      });
      expect(invalidSeq.segments[0]!.properties).toEqual(DEFAULT_RANKING_CLIP_PROPERTIES);

      // 5. Legacy persisted JSON (`{"schemaVersion":1}`) hydrates safely with defaults
      const legacyClip = makeClip(1, "asset-1", {
        properties_json: JSON.stringify({
          schemaVersion: 1,
          position: { top: 15, right: 0, left: 0, bottom: 0 },
          number_appearance: { color: "#EF4444", size_percent: 120 },
        }),
      });
      const legacySeq = buildRankingPreviewSequence({
        clips: [legacyClip],
        assetsById,
        customPlaybackOrder: false,
        playbackMode: "manual",
        propertiesCache: createValidatedClipPropertiesCache("legacy-test"),
      });
      expect(legacySeq.segments[0]!.properties.position.top).toBe(15);
      expect(legacySeq.segments[0]!.properties.number_appearance.color).toBe("#EF4444");
      expect(legacySeq.segments[0]!.properties.number_appearance.size_percent).toBe(120);
      expect(legacySeq.segments[0]!.properties.title_style.font_size).toBe(
        DEFAULT_RANKING_CLIP_PROPERTIES.title_style.font_size,
      );
    });

    it("isolates cached properties across project switches even when two projects share identical clip IDs", () => {
      mockInvoke.mockResolvedValue(makeReadySource(GRANT_1));

      const asset1 = makeAsset("asset-1");
      const assetsById = new Map([[asset1.id, asset1]]);
      const projAClip = makeClip(1, "asset-1", {
        id: "shared-slot-id",
        properties_json: JSON.stringify({
          ...DEFAULT_RANKING_CLIP_PROPERTIES,
          position: { ...DEFAULT_RANKING_CLIP_PROPERTIES.position, left: 33 },
        }),
      });
      const projBClip = makeClip(1, "asset-1", {
        id: "shared-slot-id",
        properties_json: JSON.stringify({
          ...DEFAULT_RANKING_CLIP_PROPERTIES,
          position: { ...DEFAULT_RANKING_CLIP_PROPERTIES.position, right: 18 },
        }),
      });

      const jsonParseSpy = vi.spyOn(JSON, "parse");

      const { rerender } = render(
        <RankingPreviewPanel
          clips={[projAClip]}
          assetsById={assetsById}
          projectId="proj-A"
          isTemporarySession={false}
        />,
      );
      expect(jsonParseSpy).toHaveBeenCalledTimes(1);

      jsonParseSpy.mockClear();

      // Switch to Project B with SAME clip ID — cache MUST reset synchronously and re-parse!
      rerender(
        <RankingPreviewPanel
          clips={[projBClip]}
          assetsById={assetsById}
          projectId="proj-B"
          isTemporarySession={false}
        />,
      );
      expect(jsonParseSpy).toHaveBeenCalledTimes(1);
      // Project B's `right: 18` translates by `-4.5%` (distinct from Project A's `left: 33` -> `+8.25%`)
      expect(screen.getByTestId("preview-media-viewport")).toHaveStyle({
        transform: "translate(-4.5%, 0%)",
      });
    });
  });
});
