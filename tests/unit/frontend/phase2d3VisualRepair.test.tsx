import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { RankingClipConfigTabs } from "../../../src/features/video-ranking/RankingClipConfigTabs";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import { RankingTitleSection } from "../../../src/features/video-ranking/RankingTitleSection";
import {
  HEADER_FONT_STACKS,
  createRandomShuffledClipOrder,
  resolvePersistentRankNumbers,
  resolvePreviewTextStrokeStyle,
  resolveRankingFrameComposition,
} from "../../../src/lib/composition/rankingComposition";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  DEFAULT_RANKING_HEADER_STYLE,
  type RankingClip,
  type RankingClipProperties,
  type RankingHeaderStyle,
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
    end_us: mediaAssetId ? 4_000_000 : 0,
    volume: 1,
    title_text: `Legacy Custom ${rankNumber}`,
    properties_json: JSON.stringify(properties),
    created_at: "2026-04-12T10:00:00Z",
    updated_at: "2026-04-12T10:00:00Z",
  };
}

describe("Phase 2D-3 — Ranking Number Integrity & Overlay Independence", () => {
  it("never lets legacy label_override replace or remove actual rank numbers for 3 or 5 assigned clips, across shuffle and active clip transitions", () => {
    const threeSlots = [1, 2, 3].map((rank) => ({
      clipId: `slot-${rank}`,
      rankNumber: rank,
      isAssigned: true,
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        number_appearance: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
          label_override: rank === 1 ? "hellow boys" : `CUSTOM ${rank}`,
        },
      },
    }));

    const resolvedFour = resolvePersistentRankNumbers([
      ...threeSlots,
      {
        clipId: "slot-4-empty",
        rankNumber: 4,
        isAssigned: false,
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    ]);
    // All 4 configured slots produce ascending 1..4 even when slot 4 has no assigned media
    expect(resolvedFour.map((item) => item.label)).toEqual(["1.", "2.", "3.", "4."]);
    expect(resolvedFour.map((item) => item.rankNumber)).toEqual([1, 2, 3, 4]);

    // Five assigned clips render 1..5 even when shuffled and switching active clips
    const fiveSlots = [5, 2, 4, 1, 3].map((rank) => ({
      clipId: `slot-${rank}`,
      rankNumber: rank,
      isAssigned: true,
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        number_appearance: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
          label_override: "hellow boys",
          x_percent: 8 + rank,
          y_percent: 20 + rank * 8,
        },
        title_style: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
          x_percent: 55,
          y_percent: 82,
        },
      },
    }));

    const shuffledIds = createRandomShuffledClipOrder(fiveSlots.map((s) => s.clipId));
    const reorderedSlots = shuffledIds.map((id) => fiveSlots.find((s) => s.clipId === id)!);

    const frameRank2 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#111317",
      videoHeightPercent: 80,
      rankingTitle: "Top 5 Clips",
      slots: reorderedSlots,
      activeClip: {
        clipId: "slot-2",
        rankNumber: 2,
        titleText: "Ignored",
        properties: fiveSlots.find((s) => s.rankNumber === 2)!.properties,
      },
    });

    const frameRank4 = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#111317",
      videoHeightPercent: 80,
      rankingTitle: "Top 5 Clips",
      slots: reorderedSlots,
      activeClip: {
        clipId: "slot-4",
        rankNumber: 4,
        titleText: "Ignored",
        properties: fiveSlots.find((s) => s.rankNumber === 4)!.properties,
      },
    });

    // Always 1., 2., 3., 4., 5. in ascending rank order, with identical labels/positions across active clips!
    expect(frameRank2.rankNumbers.map((n) => n.label)).toEqual(["1.", "2.", "3.", "4.", "5."]);
    expect(frameRank4.rankNumbers.map((n) => ({
      clipId: n.clipId,
      label: n.label,
      xPercent: n.xPercent,
      yPercent: n.yPercent,
      color: n.color,
      sizePercent: n.sizePercent,
    }))).toEqual(frameRank2.rankNumbers.map((n) => ({
      clipId: n.clipId,
      label: n.label,
      xPercent: n.xPercent,
      yPercent: n.yPercent,
      color: n.color,
      sizePercent: n.sizePercent,
    })));

    // Active clip labels render their independent editable text without touching number coordinates
    expect(frameRank2.activeClipLabel.text).toBe("Ignored");
    expect(frameRank4.activeClipLabel.text).toBe("Ignored");
    expect(frameRank2.activeClipLabel.xPercent).toBe(55);
    expect(frameRank2.activeClipLabel.yPercent).toBe(82);
    expect(frameRank2.rankNumbers[1]!.xPercent).toBe(10);
    expect(frameRank2.rankNumbers[1]!.yPercent).toBe(36);
  });

  it("removes editable Rank Label input from Number Appearance and keeps Number X/Y and Clip Label X/Y strictly independent", async () => {
    const user = userEvent.setup();

    function TabsHarness() {
      const [props, setProps] = useState<RankingClipProperties>(DEFAULT_RANKING_CLIP_PROPERTIES);
      const vid1 = makeAsset("vid-1");
      const clip1 = makeClip(1, 0, vid1.id, {
        ...props,
        number_appearance: {
          ...props.number_appearance,
          label_override: "hellow boys",
        },
      });
      return (
        <div>
          <RankingClipConfigTabs
            rankNumber={1}
            totalSlots={3}
            isPersisted={true}
            properties={props}
            onPropertiesChange={setProps}
            onCommit={() => {}}
          />
          <RankingPreviewPanel
            width={1080}
            height={1920}
            rankingTitle="Header"
            clips={[clip1]}
            assetsById={new Map([[vid1.id, vid1]])}
          />
        </div>
      );
    }

    render(<TabsHarness />);

    await user.click(screen.getByRole("tab", { name: "Number Appearance" }));
    expect(screen.queryByLabelText("Rank Label")).not.toBeInTheDocument();
    expect(screen.getByTestId("rank-1-immutable-identity").textContent).toBe("1.");

    // Preview renders BOTH layers simultaneously: immutable "1." inside Ranking Number Panel AND independent clip label
    const numberPanelNode = screen.getByTestId("preview-ranking-number-panel");
    const rank1Node = screen.getByTestId("preview-ladder-rank-1");
    const clipLabelNode = screen.getByTestId("preview-active-clip-title");
    expect(numberPanelNode).toHaveStyle({ left: "4%", top: "18%", width: "26%", height: "56%" });
    expect(rank1Node.textContent).toBe("1.");
    expect(rank1Node).not.toHaveAttribute("data-active");
    expect(clipLabelNode.textContent).toBe("Legacy Custom 1");

    // Changing Number X/Y in Number Appearance never moves the clip label
    const numX = screen.getByRole("spinbutton", { name: "Video Rank 1 number X position" });
    await user.clear(numX);
    await user.type(numX, "18");
    fireEvent.blur(numX);

    const numY = screen.getByRole("spinbutton", { name: "Video Rank 1 number Y position" });
    await user.clear(numY);
    await user.type(numY, "34");
    fireEvent.blur(numY);

    expect(clipLabelNode).toHaveStyle({ left: "50%", top: "78%" });

    // Changing Clip Label X/Y moves ONLY the clip label, never the ranking-number panel or identity
    await user.click(screen.getByRole("tab", { name: "Video Title" }));
    const labelX = screen.getByRole("spinbutton", { name: "Video Rank 1 title X position" });
    await user.clear(labelX);
    await user.type(labelX, "62");
    fireEvent.blur(labelX);

    const labelY = screen.getByRole("spinbutton", { name: "Video Rank 1 title Y position" });
    await user.clear(labelY);
    await user.type(labelY, "84");
    fireEvent.blur(labelY);

    expect(clipLabelNode).toHaveStyle({ left: "62%", top: "84%" });
    expect(numberPanelNode).toHaveStyle({ left: "4%", top: "18%" });
    expect(rank1Node.textContent).toBe("1.");
  });
});

describe("Phase 2D-3 — Crisp Antialiased Text Stroke Rendering & Single-Line Text", () => {
  it("disables stroke at 0 and renders clean proportional -webkit-text-stroke + paint-order without 8-shadow artifacts across thin, medium, and thick widths", () => {
    const zero = resolvePreviewTextStrokeStyle("#000000", 0);
    expect(zero).toEqual({
      enabled: false,
      strokeColor: "#000000",
      strokeWidthPx: 0,
      effectiveStrokePx: 0,
      webkitTextStroke: undefined,
      paintOrder: undefined,
    });

    const thin = resolvePreviewTextStrokeStyle("#111111", 2);
    const medium = resolvePreviewTextStrokeStyle("#EF4444", 6);
    const thick = resolvePreviewTextStrokeStyle("#000000", 12);

    expect(thin.enabled).toBe(true);
    expect(thin.paintOrder).toBe("stroke fill");
    expect(thin.webkitTextStroke).toBe("1.1px #111111");

    expect(medium.webkitTextStroke).toBe("3.3px #EF4444");
    expect(thick.webkitTextStroke).toBe("6.6px #000000");
    expect(thick.effectiveStrokePx).toBeGreaterThan(medium.effectiveStrokePx);
    expect(medium.effectiveStrokePx).toBeGreaterThan(thin.effectiveStrokePx);

    // Verify rendered preview elements at different font sizes have ZERO text-shadow ghost boxes & stay single-line
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id, {
      number_appearance: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
        stroke_color: "#000000",
        stroke_width: 9,
        size_percent: 150,
      },
      title_style: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        font_size: 48,
        stroke_color: "#EF4444",
        stroke_width: 0,
      },
    });

    render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Crisp Stroke Header"
        headerStyle={{ font_size: 52, stroke_color: "#000000", stroke_width: 6 }}
        clips={[clip1]}
        assetsById={new Map([[vid1.id, vid1]])}
      />,
    );

    const headerTitle = screen.getByTestId("preview-ranking-title");
    const rank1 = screen.getByTestId("preview-ladder-rank-1");
    const activeLabel = screen.getByTestId("preview-active-clip-title");

    // No multi-shadow text-shadow ghosts anywhere
    expect(headerTitle).toHaveStyle({ textShadow: "none" });
    expect(rank1).toHaveStyle({ textShadow: "none" });
    expect(activeLabel).toHaveStyle({ textShadow: "none" });

    // Stroke attributes match canonical values (both header and active clip label support multi-line rich text)
    expect(headerTitle).toHaveAttribute("data-stroke-width", "6");
    expect(rank1).toHaveAttribute("data-stroke-width", "9");
    expect(activeLabel).toHaveAttribute("data-stroke-width", "0");
    expect(activeLabel.querySelectorAll("[data-rich-line]")).toHaveLength(1);
  });
});

describe("Phase 2D-3 — Header Bar Independent Geometry, Restored Title Editor & Video Canvas Geometry", () => {
  it("supports restored Font Family, Font Size, Bold, Italic, Fill Color, Alignment, Emoji insertion, Undo/Redo, and independent Header X/Y/W/H/Radius without resizing video", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id);

    function FullTitleHarness() {
      const [title, setTitle] = useState("Top 5 Clips");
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
            clips={[clip1]}
            assetsById={new Map([[vid1.id, vid1]])}
          />
        </div>
      );
    }

    render(<FullTitleHarness />);

    const headerBar = screen.getByTestId("preview-ranking-header-bar");
    const headerTitle = screen.getByTestId("preview-ranking-title");
    const viewport = screen.getByTestId("preview-media-viewport");

    // Default header is flush at top (top: 0%, left: 0%, width: 100%, minHeight: 10%, borderRadius: 0px)
    expect(headerBar).toHaveStyle({
      left: "0%",
      top: "0%",
      width: "100%",
      minHeight: "10%",
      borderRadius: "0px",
    });
    expect(viewport).toHaveStyle({ top: "10%", height: "80%" });

    // 1. Font family selection
    const fontSelect = screen.getByLabelText("Ranking title font family");
    await user.selectOptions(fontSelect, "Impact");
    expect(headerTitle).toHaveStyle({ fontFamily: HEADER_FONT_STACKS.Impact });

    // 2. Font size, Bold, Italic, Alignment, Fill Color
    await user.click(screen.getByRole("button", { name: "Increase Ranking title font size" }));
    await user.click(screen.getByRole("button", { name: "Toggle ranking title italic" }));
    await user.click(screen.getByRole("button", { name: "Align ranking title right" }));
    fireEvent.change(screen.getByLabelText("Ranking title text color"), {
      target: { value: "#facc15" },
    });
    expect(headerTitle).toHaveStyle({ fontStyle: "italic", color: "rgb(250, 204, 21)" });
    expect(headerBar).toHaveStyle({ textAlign: "right" });

    // 3. Emoji insertion
    await user.click(screen.getByRole("button", { name: "Insert emoji into ranking title" }));
    await user.click(screen.getByRole("button", { name: "Insert 🔥 emoji" }));
    expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent(
      "Top 5 Clips🔥",
    );
    expect(headerTitle.textContent).toBe("Top 5 Clips🔥");

    // 4. Undo & Redo
    await user.click(screen.getByRole("button", { name: "Undo ranking title edit" }));
    expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent(
      "Top 5 Clips",
    );
    await user.click(screen.getByRole("button", { name: "Redo ranking title edit" }));
    expect(screen.getByRole("textbox", { name: "Video Ranking Title" })).toHaveTextContent(
      "Top 5 Clips🔥",
    );

    // 5. Independent Header X, Y, Width, Height, Opacity, Blur, Radius -> NEVER resizes video viewport!
    const xInput = screen.getByRole("spinbutton", { name: "Ranking header X position" });
    await user.clear(xInput);
    await user.type(xInput, "50");
    fireEvent.blur(xInput);

    const yInput = screen.getByRole("spinbutton", { name: "Ranking header Y position" });
    await user.clear(yInput);
    await user.type(yInput, "4");
    fireEvent.blur(yInput);

    const widthInput = screen.getByRole("spinbutton", { name: "Ranking header width" });
    await user.clear(widthInput);
    await user.type(widthInput, "80");
    fireEvent.blur(widthInput);

    const heightInput = screen.getByRole("spinbutton", { name: "Ranking header height" });
    await user.clear(heightInput);
    await user.type(heightInput, "14");
    fireEvent.blur(heightInput);

    const radiusInput = screen.getByRole("spinbutton", { name: "Ranking header corner radius" });
    await user.clear(radiusInput);
    await user.type(radiusInput, "12");
    fireEvent.blur(radiusInput);

    expect(headerBar).toHaveStyle({
      left: "10%",
      top: "4%",
      width: "80%",
      minHeight: "14%",
      borderRadius: "12px",
    });
    expect(viewport).toHaveStyle({ top: "10%", height: "80%" });
  });

  it("verifies canvas geometry across 9:16, 16:9, 1:1, Video Height 80% vs 100%, explicit position offsets, and non-shrinking overlaid transport bar", () => {
    const vid1 = makeAsset("vid-1");
    const centeredClip = makeClip(1, 0, vid1.id);
    const shiftedClip = makeClip(1, 0, vid1.id, {
      position: { top: 40, bottom: 0, left: 20, right: 0 },
    });
    const assetsById = new Map([[vid1.id, vid1]]);

    const { rerender } = render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        videoHeightPercent={80}
        clips={[centeredClip]}
        assetsById={assetsById}
      />,
    );

    const stage = screen.getByTestId("main-ranking-preview-stage");
    const fullCanvas = screen.getByTestId("preview-full-canvas");
    const transport = screen.getByTestId("preview-transport-overlay");
    let viewport = screen.getByTestId("preview-media-viewport");

    expect(stage).toHaveAttribute("data-aspect-ratio", "1080:1920");
    expect(transport.className).toContain("absolute");
    expect(fullCanvas.contains(transport)).toBe(false);
    // 80% -> symmetrical 10% top / 80% height
    expect(viewport).toHaveStyle({ top: "10%", height: "80%" });

    // 100% + 16:9 -> full canvas 0% top / 100% height
    rerender(
      <RankingPreviewPanel
        width={1920}
        height={1080}
        videoHeightPercent={100}
        clips={[centeredClip]}
        assetsById={assetsById}
      />,
    );
    expect(screen.getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1920:1080",
    );
    viewport = screen.getByTestId("preview-media-viewport");
    expect(viewport).toHaveStyle({ top: "0%", height: "100%" });

    // 1:1 + explicit position offsets override default centering via deterministic translate
    rerender(
      <RankingPreviewPanel
        width={1080}
        height={1080}
        videoHeightPercent={80}
        clips={[shiftedClip]}
        assetsById={assetsById}
      />,
    );
    expect(screen.getByTestId("main-ranking-preview-stage")).toHaveAttribute(
      "data-aspect-ratio",
      "1080:1080",
    );
    viewport = screen.getByTestId("preview-media-viewport");
    expect(viewport).toHaveStyle({
      top: "10%",
      height: "80%",
      transform: "translate(5%, 10%)",
    });
  });
});
