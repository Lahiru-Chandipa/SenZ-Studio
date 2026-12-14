import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RankingClipConfigTabs } from "../../../src/features/video-ranking/RankingClipConfigTabs";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import {
  applyCaseToSelection,
  applyStyleToSelection,
  richTextFromPlainText,
  richTextToPlainText,
} from "../../../src/lib/composition/richText";
import {
  CLIP_TEXT_STYLE_PRESETS,
  applyTextPresetToTitleStyle,
} from "../../../src/lib/composition/textPresets";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  parseRankingClipProperties,
  type RankingClip,
  type RankingClipProperties,
} from "../../../src/lib/schemas/ranking";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
}));

vi.mock("../../../src/lib/ipc/playback", () => {
  const grantId = "a".repeat(64);
  const source = {
    status: "ready" as const,
    url: `senzmedia://localhost/${grantId}`,
    grant_id: grantId,
    mime_type: "video/mp4",
    kind: "video" as const,
    format: "mp4" as const,
    native_preview_support: "supported" as const,
    file_size_bytes: 4096,
    message: null,
  };
  return {
    resolveProjectMediaPlaybackSource: vi.fn().mockResolvedValue(source),
    resolveTemporaryDraftPlaybackSource: vi.fn().mockResolvedValue(source),
  };
});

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
    file_size_bytes: 4096,
    content_hash: "a".repeat(64),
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
    imported_at: "2026-01-01T00:00:00Z",
  };
}

function makeClip(
  rankNumber: number,
  assetId: string,
  titleText: string,
  properties: RankingClipProperties,
): RankingClip {
  return {
    id: `slot-${rankNumber}`,
    ranking_config_id: "cfg-phase2",
    media_asset_id: assetId,
    rank_number: rankNumber,
    playback_order: rankNumber - 1,
    start_us: 0,
    end_us: 5_000_000,
    volume: 1.0,
    title_text: titleText,
    properties_json: JSON.stringify(properties),
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

describe("Phase 2 — Individual Clip Settings Refactor (Basic, Bubble, Effects, Video Transform, Motion)", () => {
  it("converts text case (UPPERCASE, lowercase, Title Case) while preserving per-word rich-text styles and multi-line breaks", () => {
    const base = richTextFromPlainText("hello world\nsecond line");
    const styled = applyStyleToSelection(
      base,
      { anchor: { line: 0, offset: 6 }, focus: { line: 0, offset: 11 } },
      { color: "#EF4444", underline: true, bold: true },
    );

    const upper = applyCaseToSelection(
      styled,
      { anchor: { line: 0, offset: 0 }, focus: { line: 0, offset: 0 } },
      "uppercase",
    );
    expect(richTextToPlainText(upper)).toBe("HELLO WORLD\nSECOND LINE");
    expect(upper.lines[0]!.runs.find((r) => r.text === "WORLD")?.style).toEqual({
      color: "#EF4444",
      underline: true,
      bold: true,
    });

    const title = applyCaseToSelection(
      upper,
      { anchor: { line: 0, offset: 0 }, focus: { line: 0, offset: 0 } },
      "title",
    );
    expect(richTextToPlainText(title)).toBe("Hello World\nSecond Line");
    expect(title.lines[0]!.runs.find((r) => r.text === "World")?.style?.underline).toBe(true);

    const lower = applyCaseToSelection(
      title,
      { anchor: { line: 0, offset: 0 }, focus: { line: 0, offset: 0 } },
      "lowercase",
    );
    expect(richTextToPlainText(lower)).toBe("hello world\nsecond line");
  });

  it("applies real Preset Styles without modifying text content or ranking numbers", () => {
    const neonPreset = CLIP_TEXT_STYLE_PRESETS.find((p) => p.id === "neon-pink")!;
    expect(neonPreset).toBeDefined();

    const richDoc = richTextFromPlainText("Hamster Moment");
    const nextStyle = applyTextPresetToTitleStyle(
      {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        rich_text: richDoc,
        x_percent: 42,
        y_percent: 71,
      },
      neonPreset,
    );

    expect(nextStyle.preset_id).toBe("neon-pink");
    expect(nextStyle.glow?.enabled).toBe(true);
    expect(nextStyle.glow?.color).toBe("#EC4899");
    expect(nextStyle.rich_text).toEqual(richDoc);
    expect(nextStyle.x_percent).toBe(42);
    expect(nextStyle.y_percent).toBe(71);
  });

  it("drives live preview for Basic (Underline, Case, Spacing, Preset), Bubble, Effects (Blend, Glow, Shadow, Curve SVG), Video Transform, and Entrance Animation while keeping Rank #2 isolated", async () => {
    const user = userEvent.setup();
    const asset1 = makeAsset("vid-1");
    const asset2 = makeAsset("vid-2");

    function InspectorAndPreviewHarness() {
      const [rank1Title, setRank1Title] = useState("Hamster Jump");
      const [rank1Props, setRank1Props] = useState<RankingClipProperties>(
        DEFAULT_RANKING_CLIP_PROPERTIES,
      );
      const [rank2Props] = useState<RankingClipProperties>(DEFAULT_RANKING_CLIP_PROPERTIES);

      const clips = [
        makeClip(1, asset1.id, rank1Title, rank1Props),
        makeClip(2, asset2.id, "Second Clip", rank2Props),
      ];

      return (
        <div>
          <RankingClipConfigTabs
            rankNumber={1}
            totalSlots={2}
            isPersisted={true}
            titleText={rank1Title}
            properties={rank1Props}
            onPropertiesChange={setRank1Props}
            onClipLabelEdit={(nextText, nextProps) => {
              setRank1Title(nextText);
              setRank1Props(nextProps);
            }}
            onCommit={(override) => {
              if (override?.titleText !== undefined) {
                setRank1Title(override.titleText);
              }
              if (override?.properties) {
                setRank1Props(override.properties);
              }
            }}
          />
          <RankingPreviewPanel
            projectId="proj-phase2"
            isTemporarySession={false}
            width={1080}
            height={1920}
            rankingTitle="Top Moments"
            clips={clips}
            assetsById={
              new Map([
                [asset1.id, asset1],
                [asset2.id, asset2],
              ])
            }
          />
          <output data-testid="rank2-props-snapshot">{JSON.stringify(rank2Props)}</output>
        </div>
      );
    }

    render(<InspectorAndPreviewHarness />);

    const initialRank2Snapshot = screen.getByTestId("rank2-props-snapshot").textContent;
    const rank1Badge = screen.getByTestId("preview-ladder-rank-1");
    const rank2Badge = screen.getByTestId("preview-ladder-rank-2");
    expect(rank1Badge.textContent).toBe("1.");
    expect(rank2Badge.textContent).toBe("2.");

    // 1. Video Title -> Basic sub-tab: Underline, Uppercase, Character spacing, Preset Style
    await user.click(screen.getByRole("tab", { name: "Video Title" }));
    expect(screen.getByRole("tab", { name: "Basic" })).toHaveAttribute("aria-selected", "true");

    await user.click(screen.getByRole("button", { name: "Toggle Video Rank 1 title underline" }));
    await user.click(
      screen.getByRole("button", { name: "Convert Video Rank 1 clip label to uppercase" }),
    );

    const activeClipTitle = screen.getByTestId("preview-active-clip-title");
    expect(activeClipTitle.textContent).toBe("HAMSTER JUMP");

    // Apply a visual Preset Style (Yellow Bold) and verify text + ranking numbers remain untouched
    await user.click(
      screen.getByRole("button", { name: "Apply Video Rank 1 preset Yellow Bold" }),
    );
    expect(activeClipTitle.textContent).toBe("HAMSTER JUMP");
    expect(rank1Badge.textContent).toBe("1.");

    // Undo restores prior state cleanly
    await user.click(screen.getByRole("button", { name: "Undo Video Rank 1 clip label edit" }));
    expect(activeClipTitle.textContent).toBe("HAMSTER JUMP");

    // 2. Bubble sub-tab: enable & apply bubble preset -> reflected in preview & synced to Effects
    await user.click(screen.getByRole("tab", { name: "Bubble" }));
    await user.click(
      screen.getByRole("button", { name: "Apply Video Rank 1 bubble preset Black Pill" }),
    );
    expect(screen.getByRole("switch", { name: "Enable Video Rank 1 text bubble" })).toBeChecked();

    // 3. Effects sub-tab: Blend, Shadow, Glow, and Curve SVG rendering
    await user.click(screen.getByRole("tab", { name: "Effects" }));

    await user.click(screen.getByRole("switch", { name: "Enable Video Rank 1 Blend effect" }));
    await user.click(screen.getByRole("button", { name: "Toggle Video Rank 1 Blend section" }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Video Rank 1 title blend mode" }),
      "screen",
    );
    expect(activeClipTitle).toHaveStyle({ mixBlendMode: "screen" });

    // Enable Curve effect -> preview renders genuine SVG <textPath>
    await user.click(screen.getByRole("switch", { name: "Enable Video Rank 1 Curve effect" }));
    await user.click(screen.getByRole("button", { name: "Toggle Video Rank 1 Curve section" }));
    await user.click(screen.getByRole("button", { name: "Set Video Rank 1 curve style Arc Down" }));
    const curvedSvg = screen.getByTestId("rich-text-curved-svg");
    expect(curvedSvg).toBeInTheDocument();
    expect(curvedSvg.querySelector("textPath")).not.toBeNull();

    // 4. Size & Position tab: Video Scale & Rotation affect video layer only
    await user.click(screen.getByRole("tab", { name: "Size & Position" }));
    const videoScaleInput = screen.getByRole("spinbutton", { name: "Video Rank 1 video scale" });
    await user.clear(videoScaleInput);
    await user.type(videoScaleInput, "135");
    fireEvent.blur(videoScaleInput);

    const videoRotInput = screen.getByRole("spinbutton", { name: "Video Rank 1 video rotation" });
    await user.clear(videoRotInput);
    await user.type(videoRotInput, "15");
    fireEvent.blur(videoRotInput);

    const viewportBeforeAnim = screen.getByTestId("preview-media-viewport");
    expect(viewportBeforeAnim).toHaveAttribute("data-video-scale-x", "135");
    expect(viewportBeforeAnim).toHaveAttribute("data-video-scale-y", "135");
    expect(viewportBeforeAnim).toHaveAttribute("data-video-rotation", "15");

    const previewVideo = await screen.findByLabelText("Main preview video player for Video Rank 1");
    expect(previewVideo.style.transform).toMatch(/scale\(1\.35(, 1\.35)?\)/);
    expect(previewVideo.style.transform).toContain("rotate(15deg)");

    // 5. Animation & Transition tab: Entrance animation applies live CSS animation on viewport
    await user.click(screen.getByRole("tab", { name: "Animation & Transition" }));
    await user.selectOptions(screen.getByLabelText("Entrance Animation"), "pop");
    const viewport = screen.getByTestId("preview-media-viewport");
    expect(viewport).toHaveAttribute("data-enter-animation", "pop");
    expect(viewport.style.animation).toContain("senz-enter-pop");

    // 6. Strict isolation: Rank 2 properties & immutable ranking numbers were NEVER touched
    expect(screen.getByTestId("rank2-props-snapshot").textContent).toBe(initialRank2Snapshot);
    expect(rank1Badge.textContent).toBe("1.");
    expect(rank2Badge.textContent).toBe("2.");
  });

  it("keeps Basic/Bubble/Effects canonical single-source-of-truth synchronized, preserves Undo/Redo across tab switches, renders per-line bubble/glow/shadow/spacing, syncs video Pos X/Y, and preserves background inheritance & draft/legacy compatibility", async () => {
    const user = userEvent.setup();
    const asset1 = makeAsset("vid-sync-1");

    function SyncHarness() {
      const [title, setTitle] = useState("Line One\nLine Two");
      const [props, setProps] = useState<RankingClipProperties>(DEFAULT_RANKING_CLIP_PROPERTIES);
      const clips = [makeClip(1, asset1.id, title, props)];

      return (
        <div>
          <RankingClipConfigTabs
            rankNumber={1}
            totalSlots={1}
            isPersisted={true}
            titleText={title}
            properties={props}
            onPropertiesChange={setProps}
            onClipLabelEdit={(nextText, nextProps) => {
              setTitle(nextText);
              setProps(nextProps);
            }}
            onCommit={(override) => {
              if (override?.titleText !== undefined) {
                setTitle(override.titleText);
              }
              if (override?.properties) {
                setProps(override.properties);
              }
            }}
          />
          <RankingPreviewPanel
            projectId="proj-phase2-sync"
            isTemporarySession={false}
            width={1080}
            height={1920}
            rankingTitle="Header"
            clips={clips}
            assetsById={new Map([[asset1.id, asset1]])}
          />
        </div>
      );
    }

    render(<SyncHarness />);

    // 1. Open Video Title -> Basic: verify Character & Line spacing, Hex color, Stroke Enable toggle, and Position X/Y
    await user.click(screen.getByRole("tab", { name: "Video Title" }));

    const charSpacing = screen.getByRole("spinbutton", {
      name: "Video Rank 1 title character spacing",
    });
    await user.clear(charSpacing);
    await user.type(charSpacing, "6");
    fireEvent.blur(charSpacing);

    const lineSpacing = screen.getByRole("spinbutton", {
      name: "Video Rank 1 title line spacing",
    });
    await user.clear(lineSpacing);
    await user.type(lineSpacing, "150");
    fireEvent.blur(lineSpacing);

    const activeLabel = screen.getByTestId("preview-active-clip-title");
    expect(activeLabel.innerHTML).toContain("letter-spacing: 3.3px");
    expect(activeLabel.innerHTML).toContain("line-height: 150%");

    // Basic Position X -> Effects Position & Size X canonical sync
    const basicPosX = screen.getByRole("spinbutton", { name: "Video Rank 1 title X position" });
    await user.clear(basicPosX);
    await user.type(basicPosX, "36");
    fireEvent.blur(basicPosX);

    // Basic Stroke toggle OFF -> Effects Stroke switch reflects OFF
    const basicStrokeToggle = screen.getByRole("switch", {
      name: "Enable Video Rank 1 title stroke",
    });
    expect(basicStrokeToggle).toBeChecked();
    await user.click(basicStrokeToggle);
    expect(basicStrokeToggle).not.toBeChecked();

    // Perform an edit to populate Undo stack, then switch to Number Appearance and back
    await user.click(
      screen.getByRole("button", { name: "Convert Video Rank 1 clip label to uppercase" }),
    );
    expect(activeLabel.querySelector("[data-rich-line='0']")?.textContent).toBe("LINE ONE");
    expect(activeLabel.querySelector("[data-rich-line='1']")?.textContent).toBe("LINE TWO");

    await user.click(screen.getByRole("tab", { name: "Number Appearance" }));
    expect(screen.getByTestId("rank-1-immutable-identity").textContent).toBe("1.");

    // Return to Video Title -> Undo stack survived tab switch!
    await user.click(screen.getByRole("tab", { name: "Video Title" }));
    const undoBtn = screen.getByRole("button", { name: "Undo Video Rank 1 clip label edit" });
    expect(undoBtn).not.toBeDisabled();
    await user.click(undoBtn);
    expect(activeLabel.querySelector("[data-rich-line='0']")?.textContent).toBe("Line One");
    expect(activeLabel.querySelector("[data-rich-line='1']")?.textContent).toBe("Line Two");

    // 2. Bubble Per-Line Strip -> synced to Effects -> Background AND rendered per-line in preview
    await user.click(screen.getByRole("tab", { name: "Bubble" }));
    await user.click(
      screen.getByRole("button", { name: "Apply Video Rank 1 bubble preset Per-Line Strip" }),
    );
    expect(activeLabel.querySelectorAll("[data-rich-line-bg='true']").length).toBe(2);

    // Switch to Effects -> verify synced X=36, Stroke=OFF, Background=ON, plus Glow, Shadow & Text Transform
    await user.click(screen.getByRole("tab", { name: "Effects" }));
    expect(
      screen.getByRole("spinbutton", { name: "Video Rank 1 effects title X position" }),
    ).toHaveValue("36");
    expect(
      screen.getByRole("switch", { name: "Enable Video Rank 1 Stroke effect" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Enable Video Rank 1 Background effect" }),
    ).toBeChecked();

    // Enable Glow + Shadow and verify real CSS filter rendering
    await user.click(screen.getByRole("switch", { name: "Enable Video Rank 1 Glow effect" }));
    await user.click(screen.getByRole("switch", { name: "Enable Video Rank 1 Shadow effect" }));
    expect(activeLabel.innerHTML).toContain("drop-shadow");

    // Text Transform (Rotation) affects active clip label only, NOT video viewport
    const textRot = screen.getByRole("spinbutton", { name: "Video Rank 1 title rotation" });
    await user.clear(textRot);
    await user.type(textRot, "12");
    fireEvent.blur(textRot);
    expect(activeLabel.style.transform).toContain("rotate(12deg)");

    // 3. Size & Position -> canonical Pos X / Pos Y syncs with Left/Right/Top/Bottom without moving text
    await user.click(screen.getByRole("tab", { name: "Size & Position" }));
    const videoPosX = screen.getByRole("spinbutton", { name: "Video Rank 1 video X position" });
    await user.clear(videoPosX);
    await user.type(videoPosX, "24");
    fireEvent.blur(videoPosX);

    const videoPosY = screen.getByRole("spinbutton", { name: "Video Rank 1 video Y position" });
    await user.clear(videoPosY);
    await user.type(videoPosY, "-16");
    fireEvent.blur(videoPosY);

    const viewport = screen.getByTestId("preview-media-viewport");
    expect(viewport.style.transform).toContain("translate(6%, -4%)");
    expect(activeLabel).toHaveStyle({ left: "36%" });

    // 4. Background tab -> Inherit Global toggle off -> Blurred -> Reset to Global
    await user.click(screen.getByRole("tab", { name: "Background" }));
    const inheritToggle = screen.getByRole("switch", {
      name: "Inherit global background for Video Rank 1",
    });
    expect(inheritToggle).toBeChecked();
    await user.click(inheritToggle);
    expect(inheritToggle).not.toBeChecked();
    await user.click(
      screen.getByRole("button", { name: "Set Video Rank 1 background mode Blurred" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Reset Video Rank 1 background to global" }),
    );
    expect(inheritToggle).toBeChecked();

    // 5. Legacy project JSON & Temporary Draft store compatibility
    const legacyParsed = parseRankingClipProperties(
      JSON.stringify({
        schemaVersion: 1,
        title_style: { color: "#FACC15", font_size: 32 },
      }),
    );
    expect(legacyParsed.title_style.color).toBe("#FACC15");
    expect(legacyParsed.title_style.font_size).toBe(32);
    expect(legacyParsed.video_transform).toBeUndefined();

    useDraftRankingStore.getState().resetDraft();
    const firstDraftSlot = useDraftRankingStore.getState().clips[0]!;
    useDraftRankingStore.getState().updateSlot({
      clip_id: firstDraftSlot.id,
      title_text: "Draft Styled Label",
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        video_transform: { scale_percent: 120, uniform_scale: true, rotation_deg: 8 },
        title_style: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
          underline: true,
          curve: { enabled: true, style: "arc_up", strength_deg: 35 },
        },
      },
    });
    const updatedDraftSlot = useDraftRankingStore.getState().clips[0]!;
    const draftProps = parseRankingClipProperties(updatedDraftSlot.properties_json);
    expect(updatedDraftSlot.title_text).toBe("Draft Styled Label");
    expect(draftProps.video_transform?.scale_percent).toBe(120);
    expect(draftProps.title_style.underline).toBe(true);
    expect(draftProps.title_style.curve?.enabled).toBe(true);
    useDraftRankingStore.getState().resetDraft();
  });
});
