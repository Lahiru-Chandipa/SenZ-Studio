import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { GeneralSettingsSection } from "../../../src/features/video-ranking/GeneralSettingsSection";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import {
  DEFAULT_PREVIEW_BACKGROUND_COLOR,
  buildTextStrokeShadow,
  computeDefaultRankNumberYPercent,
  computePreviewMediaBoxStyle,
  hexColorToRgba,
  normalizeRankingHeaderStyle,
  resolveRankingFrameComposition,
} from "../../../src/lib/composition/rankingComposition";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  RankingHeaderStyleSchema,
  parseRankingClipProperties,
  parseRankingHeaderStyle,
  type RankingClip,
  type RankingClipProperties,
} from "../../../src/lib/schemas/ranking";

function makeAsset(id: string): MediaAsset {
  return {
    id,
    kind: "video",
    display_name: `${id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/tmp/${id}.mp4`,
    file_size_bytes: 1_048_576,
    content_hash: `hash-${id}`,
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
    imported_at: "2026-04-12T10:00:00Z",
  };
}

function makeClip(
  rankNumber: number,
  playbackOrder: number,
  mediaAssetId: string | null,
  titleText = "",
  propsOverride?: Partial<RankingClipProperties>,
): RankingClip {
  const properties: RankingClipProperties = {
    ...DEFAULT_RANKING_CLIP_PROPERTIES,
    ...propsOverride,
  };
  return {
    id: `slot-${rankNumber}`,
    ranking_config_id: "rc-1",
    rank_number: rankNumber,
    playback_order: playbackOrder,
    media_asset_id: mediaAssetId,
    start_us: 0,
    end_us: mediaAssetId ? 5_000_000 : 0,
    volume: 1,
    title_text: titleText,
    properties_json: JSON.stringify(properties),
    created_at: "2026-04-12T10:00:00Z",
    updated_at: "2026-04-12T10:00:00Z",
  };
}

describe("Phase 2D-1 — Shared Composition Model (rankingComposition.ts)", () => {
  it("keeps header bar geometry completely independent of video viewport geometry at 80% and 100%", () => {
    const slots = [
      {
        clipId: "slot-1",
        rankNumber: 1,
        isAssigned: true,
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    ];

    const narrowHeaderAt80 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#111827",
      videoHeightPercent: 80,
      rankingTitle: "Top 5 Moments",
      headerStyle: { width_percent: 45, enabled: true, blur_px: 12 },
      slots,
      activeClip: {
        clipId: "slot-1",
        rankNumber: 1,
        titleText: "Opening Clip",
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    });

    const fullHeaderAt80 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#111827",
      videoHeightPercent: 80,
      rankingTitle: "Top 5 Moments",
      headerStyle: { width_percent: 100, enabled: true, blur_px: 0 },
      slots,
      activeClip: {
        clipId: "slot-1",
        rankNumber: 1,
        titleText: "Opening Clip",
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    });

    const disabledHeaderAt100 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#111827",
      videoHeightPercent: 100,
      rankingTitle: "Top 5 Moments",
      headerStyle: { width_percent: 60, enabled: false },
      slots,
      activeClip: {
        clipId: "slot-1",
        rankNumber: 1,
        titleText: "Opening Clip",
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    });

    // Changing header width from 45% -> 100% must NEVER alter the video viewport!
    expect(narrowHeaderAt80.headerBar.widthPercent).toBe(45);
    expect(fullHeaderAt80.headerBar.widthPercent).toBe(100);
    expect(narrowHeaderAt80.videoViewport).toEqual(fullHeaderAt80.videoViewport);

    // Symmetrical top/bottom spacing at 80% (10% top, 80% height -> 10% bottom)
    expect(narrowHeaderAt80.videoViewport).toEqual({
      heightPercent: 80,
      topPercent: 10,
      translateXPercent: 0,
      translateYPercent: 0,
      objectFit: "contain",
    });

    // Full canvas height at 100% (0% top, 100% height -> 0% bottom)
    expect(disabledHeaderAt100.headerBar.visible).toBe(false);
    expect(disabledHeaderAt100.videoViewport).toEqual({
      heightPercent: 100,
      topPercent: 0,
      translateXPercent: 0,
      translateYPercent: 0,
      objectFit: "contain",
    });
  });

  it("keeps all assigned ranking numbers 1..5 identical across playback transitions while swapping ONLY the active clip label", () => {
    const slots = [5, 2, 4, 1, 3].map((rank) => ({
      clipId: `slot-${rank}`,
      rankNumber: rank,
      isAssigned: true,
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        number_appearance: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
          color: rank === 1 ? "#EF4444" : "#F59E0B",
          x_percent: 8,
          y_percent: rank === 3 ? 62 : null, // Rank 3 has explicit Y; others use deterministic default Y
          size_percent: rank === 5 ? 120 : 100,
          bold: rank !== 4,
          stroke_color: "#111111",
          stroke_width: 3,
        },
        title_style: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
          color: rank === 2 ? "#60A5FA" : "#34D399",
          bold: rank === 5,
          stroke_color: "#000000",
          stroke_width: rank === 5 ? 4 : 1,
        },
      },
    }));

    // Also include an unassigned slot #6 which must NOT appear as an active ranking number
    const slotsWithUnassigned = [
      ...slots,
      {
        clipId: "slot-6",
        rankNumber: 6,
        isAssigned: false,
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    ];

    const whenPlayingRank2 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#000000",
      videoHeightPercent: 80,
      rankingTitle: "Top 5 Weather Events",
      slots: slotsWithUnassigned,
      activeClip: {
        clipId: "slot-2",
        rankNumber: 2,
        titleText: "Lightning Strike",
        properties: slots.find((s) => s.rankNumber === 2)!.properties,
      },
    });

    const whenPlayingRank5 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#000000",
      videoHeightPercent: 80,
      rankingTitle: "Top 5 Weather Events",
      slots: slotsWithUnassigned,
      activeClip: {
        clipId: "slot-5",
        rankNumber: 5,
        titleText: "Hailstorm",
        properties: slots.find((s) => s.rankNumber === 5)!.properties,
      },
    });

    // All 6 configured ranking slots stay in canonical rank order 1..6 (even unassigned #6)
    expect(whenPlayingRank2.rankNumbers.map((n) => n.rankNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    // Moving playback from Rank 2 -> Rank 5 preserves every ranking number's label & visual properties!
    expect(
      whenPlayingRank5.rankNumbers.map((n) => ({
        clipId: n.clipId,
        rankNumber: n.rankNumber,
        label: n.label,
        color: n.color,
        sizePercent: n.sizePercent,
        xPercent: n.xPercent,
        yPercent: n.yPercent,
      })),
    ).toEqual(
      whenPlayingRank2.rankNumbers.map((n) => ({
        clipId: n.clipId,
        rankNumber: n.rankNumber,
        label: n.label,
        color: n.color,
        sizePercent: n.sizePercent,
        xPercent: n.xPercent,
        yPercent: n.yPercent,
      })),
    );

    // Explicit Y coordinate on Rank 3 preserved; default deterministic Y on Rank 1 & Rank 2 (over 6 slots)
    expect(whenPlayingRank2.rankNumbers[2]!.yPercent).toBe(62);
    expect(whenPlayingRank2.rankNumbers[0]!.yPercent).toBe(computeDefaultRankNumberYPercent(0, 6));
    expect(whenPlayingRank2.rankNumbers[1]!.yPercent).toBe(computeDefaultRankNumberYPercent(1, 6));

    // Active clip label swaps cleanly from Rank 2 -> Rank 5 with each slot's own independent title & typography
    expect(whenPlayingRank2.activeClipLabel).toMatchObject({
      visible: true,
      clipId: "slot-2",
      rankNumber: 2,
      text: "Lightning Strike",
      color: "#60A5FA",
      bold: false,
      strokeWidthPx: 1,
    });
    expect(whenPlayingRank5.activeClipLabel).toMatchObject({
      visible: true,
      clipId: "slot-5",
      rankNumber: 5,
      text: "Hailstorm",
      color: "#34D399",
      bold: true,
      strokeWidthPx: 4,
    });
  });

  it("validates and hydrates legacy JSON defaults cleanly for header style and clip properties", () => {
    expect(parseRankingHeaderStyle('{"schemaVersion":1}')).toEqual(DEFAULT_RANKING_HEADER_STYLE);
    expect(parseRankingHeaderStyle("invalid-json")).toEqual(DEFAULT_RANKING_HEADER_STYLE);

    const legacyClipProps = parseRankingClipProperties(
      '{"schemaVersion":1,"number_appearance":{"color":"#EF4444"},"title_style":{"font_size":36}}',
    );
    expect(legacyClipProps.number_appearance).toEqual({
      label_override: null,
      color: "#EF4444",
      size_percent: 100,
      x_percent: 6,
      y_percent: null,
      bold: true,
      stroke_color: "#000000",
      stroke_width: 2,
    });
    expect(legacyClipProps.title_style).toEqual({
      enabled: true,
      font_family: "Inter",
      alignment: "center",
      color: "#FFFFFF",
      font_size: 36,
      bold: true,
      italic: false,
      stroke_color: "#000000",
      stroke_width: 2,
      x_percent: 50,
      y_percent: 78,
    });

    // Reject out-of-range header style in strict Zod schema
    expect(RankingHeaderStyleSchema.safeParse({ width_percent: 10 }).success).toBe(false);
    expect(RankingHeaderStyleSchema.safeParse({ blur_px: 40 }).success).toBe(false);
    expect(RankingHeaderStyleSchema.safeParse({ alignment: "justify" }).success).toBe(false);

    // Normalizer clamps partial/untrusted inputs safely
    const normalized = normalizeRankingHeaderStyle({
      width_percent: 5,
      blur_px: 99,
      background_opacity: 150,
      background_color: "bad",
    });
    expect(normalized.width_percent).toBe(20);
    expect(normalized.blur_px).toBe(32);
    expect(normalized.background_opacity).toBe(100);
    expect(normalized.background_color).toBe("#000000");

    expect(hexColorToRgba("#000000", 50)).toBe("rgba(0, 0, 0, 0.5)");
    expect(buildTextStrokeShadow("#000000", 2)).toContain("#000000");
    expect(computePreviewMediaBoxStyle(80).topPercent).toBe(10);
    expect(DEFAULT_PREVIEW_BACKGROUND_COLOR).toBe("#2B2A2A");
  });

  it("overlays transport bar outside the full-bleed canvas and never renders project name inside the stage", () => {
    const vid1 = makeAsset("vid-1");
    const clips = [makeClip(1, 0, vid1.id, "Clip Label One")];

    render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Header Bar Title"
        headerStyle={{ width_percent: 80, enabled: true }}
        videoHeightPercent={80}
        clips={clips}
        assetsById={new Map([[vid1.id, vid1]])}
      />,
    );

    const fullCanvas = screen.getByTestId("preview-full-canvas");
    const transportOverlay = screen.getByTestId("preview-transport-overlay");
    const mediaViewport = screen.getByTestId("preview-media-viewport");
    const headerBar = screen.getByTestId("preview-ranking-header-bar");

    // Transport bar must overlay stage (`absolute`) and NOT live inside `preview-full-canvas` flow
    expect(transportOverlay.className).toContain("absolute");
    expect(fullCanvas.contains(transportOverlay)).toBe(false);

    // Full-canvas symmetric height geometry at 80%
    expect(mediaViewport).toHaveStyle({ top: "10%", height: "80%" });
    expect(headerBar).toHaveStyle({ width: "80%" });
    expect(screen.getByTestId("preview-ranking-title").textContent).toBe("Header Bar Title");
  });
});

describe("Phase 2D-1 — GeneralSettingsSection Video Height Numeric Input", () => {
  function Harness({ initial = 80 }: { initial?: number }) {
    const [height, setHeight] = useState(initial);
    return (
      <div>
        <GeneralSettingsSection
          videoHeightPercent={height}
          backgroundColor="#2B2A2A"
          enableCaption={false}
          onVideoHeightChange={setHeight}
          onBackgroundColorChange={() => {}}
          onEnableCaptionChange={() => {}}
        />
        <span data-testid="committed-height">{height}</span>
      </div>
    );
  }

  it("allows clearing 100 and naturally typing 80, 100, and 65 without mid-keystroke snapping", async () => {
    const user = userEvent.setup();
    render(<Harness initial={80} />);

    const input = screen.getByLabelText("Video height") as HTMLInputElement;
    expect(input.value).toBe("80");

    // Enter 100
    await user.clear(input);
    expect(input.value).toBe("");
    // Committed value stays 80 while cleared (never snaps to 10!)
    expect(screen.getByTestId("committed-height").textContent).toBe("80");

    await user.type(input, "100");
    expect(input.value).toBe("100");
    expect(screen.getByTestId("committed-height").textContent).toBe("100");

    // Clear 100 and type 80 — typing "8" must NOT snap to "10"!
    await user.clear(input);
    expect(input.value).toBe("");
    await user.type(input, "8");
    expect(input.value).toBe("8");
    expect(screen.getByTestId("committed-height").textContent).toBe("100");
    await user.type(input, "0");
    expect(input.value).toBe("80");
    expect(screen.getByTestId("committed-height").textContent).toBe("80");

    // Enter 65
    await user.clear(input);
    await user.type(input, "65");
    expect(input.value).toBe("65");
    expect(screen.getByTestId("committed-height").textContent).toBe("65");
  });

  it("clamps out-of-range and reverts empty inputs cleanly on blur and Enter", async () => {
    const user = userEvent.setup();
    render(<Harness initial={80} />);

    const input = screen.getByLabelText("Video height") as HTMLInputElement;

    // Below min (5) -> does not snap while typing; clamps to 10 on Enter
    await user.clear(input);
    await user.type(input, "5");
    expect(input.value).toBe("5");
    expect(screen.getByTestId("committed-height").textContent).toBe("80");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("10");
    expect(screen.getByTestId("committed-height").textContent).toBe("10");

    // Above max (150) -> clamps to 100 on blur
    await user.clear(input);
    await user.type(input, "150");
    expect(input.value).toBe("150");
    fireEvent.blur(input);
    expect(input.value).toBe("100");
    expect(screen.getByTestId("committed-height").textContent).toBe("100");

    // Clearing to empty and blurring reverts cleanly to last valid value (100)
    await user.clear(input);
    expect(input.value).toBe("");
    fireEvent.blur(input);
    expect(input.value).toBe("100");
    expect(screen.getByTestId("committed-height").textContent).toBe("100");
  });
});
