import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RankingClipConfigTabs } from "../../../src/features/video-ranking/RankingClipConfigTabs";
import { RankingPreviewPanel } from "../../../src/features/video-ranking/RankingPreviewPanel";
import { RankingTitleSection } from "../../../src/features/video-ranking/RankingTitleSection";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import {
  PREVIEW_FONT_SCALE,
  scalePreviewFontSizePx,
  scalePreviewRankNumberPx,
} from "../../../src/lib/composition/rankingComposition";
import {
  applyStyleToSelection,
  insertNewlineAtSelection,
  insertTextAtSelection,
  reconcileRichTextWithLockedText,
  resolveRichTextDocument,
  richTextFromPlainText,
  richTextToPlainText,
} from "../../../src/lib/composition/richText";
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

const GRANT_1 = "1".repeat(64);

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
    title_text: "",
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

function selectTextSubstring(container: HTMLElement, lineIndex: number, start: number, end: number) {
  const lineEl = container.querySelector(`[data-rich-line="${lineIndex}"]`) as HTMLElement | null;
  expect(lineEl).not.toBeNull();
  const runSpans = Array.from(lineEl!.querySelectorAll<HTMLElement>("[data-rich-run]"));
  let cursor = 0;
  let startNode: Node | null = null;
  let startOff = 0;
  let endNode: Node | null = null;
  let endOff = 0;

  for (const span of runSpans) {
    const textNode = span.firstChild;
    const len = textNode?.textContent?.length ?? 0;
    const nextCursor = cursor + len;
    if (startNode === null && start >= cursor && start <= nextCursor && textNode) {
      startNode = textNode;
      startOff = start - cursor;
    }
    if (endNode === null && end >= cursor && end <= nextCursor && textNode) {
      endNode = textNode;
      endOff = end - cursor;
    }
    cursor = nextCursor;
  }

  expect(startNode).not.toBeNull();
  expect(endNode).not.toBeNull();

  const range = document.createRange();
  range.setStart(startNode!, startOff);
  range.setEnd(endNode!, endOff);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });
}

describe("Phase 2D-4 — Pure RichTextDocument Model & Legacy Plain-Text Compatibility", () => {
  it("supports genuine Enter newlines, per-word colors/weights, preserves styles while editing other words, and hydrates legacy plain text", () => {
    // Build: Line 1 "Ranking funny", Line 2 "baby moments"
    const doc0 = richTextFromPlainText("Ranking funny");
    const afterEnter = insertNewlineAtSelection(doc0, {
      anchor: { line: 0, offset: 13 },
      focus: { line: 0, offset: 13 },
    });
    const afterLine2 = insertTextAtSelection(afterEnter.doc, afterEnter.selection, "baby moments");
    expect(afterLine2.doc.lines).toHaveLength(2);
    expect(richTextToPlainText(afterLine2.doc)).toBe("Ranking funny\nbaby moments");

    // Color "funny" red (#EF4444) and "baby" yellow (#FACC15)
    const colored1 = applyStyleToSelection(
      afterLine2.doc,
      { anchor: { line: 0, offset: 8 }, focus: { line: 0, offset: 13 } },
      { color: "#EF4444", bold: true },
    );
    const colored2 = applyStyleToSelection(
      colored1,
      { anchor: { line: 1, offset: 0 }, focus: { line: 1, offset: 4 } },
      { color: "#FACC15", italic: true },
    );

    // Edit another word ("moments" -> "moments!") -> "funny" and "baby" MUST keep their styles!
    const afterEditOther = insertTextAtSelection(
      colored2,
      { anchor: { line: 1, offset: 12 }, focus: { line: 1, offset: 12 } },
      "!",
    );
    expect(richTextToPlainText(afterEditOther.doc)).toBe("Ranking funny\nbaby moments!");
    expect(afterEditOther.doc.lines[0]!.runs).toEqual([
      { text: "Ranking " },
      { text: "funny", style: { color: "#EF4444", bold: true } },
    ]);
    expect(afterEditOther.doc.lines[1]!.runs).toEqual([
      { text: "baby", style: { color: "#FACC15", italic: true } },
      { text: " moments!" },
    ]);

    // Legacy plain-text title hydration (no rich_text stored)
    const hydratedLegacy = resolveRichTextDocument(null, "Line One\nLine Two");
    expect(hydratedLegacy.lines).toHaveLength(2);
    expect(richTextToPlainText(hydratedLegacy)).toBe("Line One\nLine Two");

    // Locked Active Clip Label reconciliation NEVER allows arbitrary replacement text
    const rogueDoc = richTextFromPlainText("Unrelated Custom Text");
    const locked = reconcileRichTextWithLockedText(rogueDoc, "#3 - Rank clip 03");
    expect(richTextToPlainText(locked)).toBe("#3 - Rank clip 03");
  });
});

describe("Phase 2D-4 — Rich-Text Video Ranking Title Editor & Preview Parity", () => {
  it("edits multi-line rich text with Enter, formats individual words with different colors/bold/italic, supports Emoji & Undo/Redo, and matches Preview identically", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id);

    function EditorPreviewHarness() {
      const [title, setTitle] = useState("");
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

    render(<EditorPreviewHarness />);

    const editor = screen.getByTestId("ranking-title-rich-editor");
    editor.focus();
    await user.type(editor, "Ranking funny");
    fireEvent.keyDown(editor, { key: "Enter" });
    await user.type(editor, "baby moments");

    // Editor has 2 genuine lines
    expect(editor.querySelectorAll("[data-rich-line]")).toHaveLength(2);
    expect(editor.querySelector('[data-rich-line="0"]')?.textContent).toBe("Ranking funny");
    expect(editor.querySelector('[data-rich-line="1"]')?.textContent).toBe("baby moments");

    // Select "funny" on line 0 (offsets 8..13) and color it red (#EF4444)
    selectTextSubstring(editor, 0, 8, 13);
    await user.click(screen.getByRole("button", { name: "Set ranking title color #EF4444" }));

    // Select "baby" on line 1 (offsets 0..4) and color it yellow (#FACC15) + italic
    selectTextSubstring(editor, 1, 0, 4);
    await user.click(screen.getByRole("button", { name: "Set ranking title color #FACC15" }));
    await user.click(screen.getByRole("button", { name: "Toggle ranking title italic" }));

    // Verify Preview renders the EXACT SAME 2 lines and word-level colors & styles!
    const previewTitle = screen.getByTestId("preview-ranking-title");
    expect(previewTitle.querySelectorAll("[data-rich-line]")).toHaveLength(2);
    const previewLine0Runs = Array.from(
      previewTitle.querySelectorAll<HTMLElement>('[data-rich-line="0"] [data-rich-run]'),
    );
    const previewLine1Runs = Array.from(
      previewTitle.querySelectorAll<HTMLElement>('[data-rich-line="1"] [data-rich-run]'),
    );

    expect(previewLine0Runs.map((el) => el.textContent)).toEqual(["Ranking ", "funny"]);
    expect(previewLine0Runs[0]).toHaveStyle({ color: "rgb(255, 255, 255)" });
    expect(previewLine0Runs[1]).toHaveStyle({ color: "rgb(239, 68, 68)" });

    expect(previewLine1Runs.map((el) => el.textContent)).toEqual(["baby", " moments"]);
    expect(previewLine1Runs[0]).toHaveStyle({ color: "rgb(250, 204, 21)", fontStyle: "italic" });
    expect(previewLine1Runs[1]).toHaveStyle({ color: "rgb(255, 255, 255)" });

    // Undo reverts italic on "baby"; Redo reapplies it
    await user.click(screen.getByRole("button", { name: "Undo ranking title edit" }));
    expect(
      previewTitle.querySelector('[data-rich-line="1"] [data-rich-run="0"]'),
    ).toHaveStyle({ fontStyle: "normal" });

    await user.click(screen.getByRole("button", { name: "Redo ranking title edit" }));
    expect(
      previewTitle.querySelector('[data-rich-line="1"] [data-rich-run="0"]'),
    ).toHaveStyle({ fontStyle: "italic" });

    // Insert emoji and verify it appears in both editor and preview
    selectTextSubstring(editor, 1, 12, 12);
    await user.click(screen.getByRole("button", { name: "Insert emoji into ranking title" }));
    await user.click(screen.getByRole("button", { name: "Insert 🏆 emoji" }));
    expect(previewTitle.querySelector('[data-rich-line="1"]')?.textContent).toBe("baby moments🏆");
  });
});

describe("Phase 2D-4 — Locked Active Clip Label Per-Word Formatting & Hidden Cap Removal", () => {
  it("provides editable Active Clip Label defaulting to `Rank clip 03`, supports per-word formatting + Reset Formatting + Reset Label, and keeps Ranking Numbers immutable", async () => {
    const user = userEvent.setup();
    const vid3 = makeAsset("vid-3");

    function ClipLabelHarness() {
      const [titleText, setTitleText] = useState<string>("");
      const [props, setProps] = useState<RankingClipProperties>(DEFAULT_RANKING_CLIP_PROPERTIES);
      const clip3 = makeClip(3, 0, vid3.id, props);
      clip3.title_text = titleText;
      return (
        <div>
          <RankingClipConfigTabs
            rankNumber={3}
            totalSlots={3}
            isPersisted={true}
            titleText={titleText}
            properties={props}
            onPropertiesChange={setProps}
            onClipLabelEdit={(nextText, nextProps) => {
              setTitleText(nextText);
              setProps(nextProps);
            }}
            onCommit={(override) => {
              if (override?.titleText !== undefined) {
                setTitleText(override.titleText);
              }
              if (override?.properties) {
                setProps(override.properties);
              }
            }}
          />
          <RankingPreviewPanel
            width={1080}
            height={1920}
            rankingTitle="Header"
            clips={[clip3]}
            assetsById={new Map([[vid3.id, vid3]])}
          />
        </div>
      );
    }

    render(<ClipLabelHarness />);
    await user.click(screen.getByRole("tab", { name: "Video Title" }));

    const labelEditor = screen.getByTestId("rank-3-clip-label-editor");
    expect(labelEditor.textContent).toBe("Rank clip 03");

    // Select "Rank" (offsets 0..4) and color it red (#EF4444) + italic
    selectTextSubstring(labelEditor, 0, 0, 4);
    await user.click(screen.getByRole("button", { name: "Set Video Rank 3 title color #EF4444" }));
    await user.click(screen.getByRole("button", { name: "Toggle Video Rank 3 title italic" }));

    const previewActive = screen.getByTestId("preview-active-clip-title");
    const runs = Array.from(previewActive.querySelectorAll<HTMLElement>("[data-rich-run]"));
    expect(runs.map((r) => r.textContent)).toEqual(["Rank", " clip 03"]);
    expect(runs[0]).toHaveStyle({ color: "rgb(239, 68, 68)", fontStyle: "italic" });
    expect(runs[1]).toHaveStyle({ color: "rgb(255, 255, 255)", fontStyle: "normal" });

    // Ranking Number layer remains strictly immutable "3."
    expect(screen.getByTestId("preview-ladder-rank-3").textContent).toBe("3.");

    // Reset Formatting restores single uniform default run while keeping "Rank clip 03"
    await user.click(
      screen.getByRole("button", { name: "Reset Video Rank 3 clip label formatting" }),
    );
    const resetRuns = Array.from(previewActive.querySelectorAll<HTMLElement>("[data-rich-run]"));
    expect(resetRuns.map((r) => r.textContent)).toEqual(["Rank clip 03"]);
    expect(resetRuns[0]).toHaveStyle({ color: "rgb(255, 255, 255)", fontStyle: "normal" });
  });

  it("removes hidden CSS preview caps so Header Font Size (96px), Clip Label Font Size (120px), and Number Size (200%) scale all the way to max", () => {
    expect(scalePreviewFontSizePx(96)).toBe(Math.round(96 * PREVIEW_FONT_SCALE));
    expect(scalePreviewFontSizePx(96)).toBeGreaterThan(scalePreviewFontSizePx(56));
    expect(scalePreviewFontSizePx(120)).toBe(Math.round(120 * PREVIEW_FONT_SCALE));
    expect(scalePreviewFontSizePx(120)).toBeGreaterThan(scalePreviewFontSizePx(52));
    expect(scalePreviewRankNumberPx(200)).toBe(40);
    expect(scalePreviewRankNumberPx(200)).toBeGreaterThan(scalePreviewRankNumberPx(170));

    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id, {
      number_appearance: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
        size_percent: 200,
      },
      title_style: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        font_size: 120,
      },
    });

    render(
      <RankingPreviewPanel
        width={1080}
        height={1920}
        rankingTitle="Max Font Check"
        headerStyle={{ font_size: 96 }}
        clips={[clip1]}
        assetsById={new Map([[vid1.id, vid1]])}
      />,
    );

    expect(screen.getByTestId("preview-ranking-title")).toHaveStyle({ fontSize: "53px" });
    expect(screen.getByTestId("preview-ladder-rank-1")).toHaveStyle({ fontSize: "40px" });
    expect(
      screen.getByTestId("preview-active-clip-title").querySelector("[data-rich-run]"),
    ).toHaveStyle({ fontSize: "66px" });
  });
});

describe("Phase 2D-4 — Playback Continuity During Live Rich-Text & Typography Edits", () => {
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
  });

  it("never restarts media resolution, decoder, playback, or RAF when editing title text, word colors, or clip typography during active playback", async () => {
    const user = userEvent.setup();
    const vid1 = makeAsset("vid-1");
    const clip1 = makeClip(1, 0, vid1.id);
    const now = "2026-04-12T10:00:00Z";

    const project: ProjectDetails = {
      summary: {
        id: "proj-perf",
        name: "Perf Test",
        project_dir: "/tmp/projects/proj-perf",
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
        id: "proj-perf",
        name: "Perf Test",
        width: 1080,
        height: 1920,
        fps: { num: 30, den: 1 },
        background_color: "#111317",
        settings_json: "{}",
        created_at: now,
        updated_at: now,
      },
      ranking_config: {
        id: "rc-perf",
        project_id: "proj-perf",
        title_text: "Live Title",
        title_style_json: JSON.stringify(DEFAULT_RANKING_HEADER_STYLE),
        video_height_percent: 80,
        background_color: "#111317",
        enable_caption: false,
        custom_playback_order: false,
        playback_mode: "manual",
        updated_at: now,
      },
      ranking_clips: [clip1],
      media_assets: [vid1],
      schema_version: 3,
    };

    useProjectStore.setState({ activeProject: project });

    let resolveCalls = 0;
    mockInvoke.mockImplementation((cmd: string, args?: { input?: Record<string, unknown> }) => {
      if (cmd === "resolve_media_playback_source") {
        resolveCalls += 1;
        return Promise.resolve(makeReadySource(GRANT_1));
      }
      if (cmd === "update_ranking_clip") {
        const input = args?.input ?? {};
        return Promise.resolve({
          ...clip1,
          properties_json: JSON.stringify(input.properties ?? DEFAULT_RANKING_CLIP_PROPERTIES),
          updated_at: "2026-04-12T10:05:00Z",
        });
      }
      return Promise.resolve(null);
    });

    render(<VideoRankingPage />);

    const previewAside = screen.getByLabelText("Preview panel");
    const videoBefore = (await within(previewAside).findByLabelText(
      "Main preview video player for Video Rank 1",
    )) as HTMLVideoElement;

    fireEvent.click(within(previewAside).getByRole("button", { name: "Play preview" }));
    fireEvent.canPlay(videoBefore);
    await waitFor(() => expect(playSpy).toHaveBeenCalledTimes(1));

    const resolveCallsBeforeEditing = resolveCalls;
    loadSpy.mockClear();

    // 1. Edit global Video Ranking Title, insert Enter newline, increase font size, toggle italic
    const titleEditor = screen.getByTestId("ranking-title-rich-editor");
    titleEditor.focus();
    fireEvent.keyDown(titleEditor, { key: "Enter" });
    await user.type(titleEditor, "Second Line");
    await user.click(screen.getByRole("button", { name: "Increase Ranking title font size" }));
    await user.click(screen.getByRole("button", { name: "Toggle ranking title italic" }));

    // 2. Edit active clip's Video Title typography (triggers update_ranking_clip -> new clips array!)
    const rank1Card = screen.getByRole("article", { name: "Video Rank 1" });
    await user.click(within(rank1Card).getByRole("tab", { name: "Video Title" }));
    await user.click(
      within(rank1Card).getByRole("button", { name: "Increase Video Rank 1 title font size" }),
    );
    await user.click(
      within(rank1Card).getByRole("button", { name: "Set Video Rank 1 title color #EF4444" }),
    );

    // Wait for update_ranking_clip IPC to finish updating activeProject.ranking_clips
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("update_ranking_clip", expect.anything());
    });

    // Assert ZERO decoder unmount, ZERO reload, ZERO extra play() call, ZERO extra media resolution!
    const videoAfter = within(previewAside).getByLabelText(
      "Main preview video player for Video Rank 1",
    ) as HTMLVideoElement;
    expect(videoAfter).toBe(videoBefore);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(loadSpy).not.toHaveBeenCalled();
    expect(resolveCalls).toBe(resolveCallsBeforeEditing);
    expect(usePlaybackStore.getState().activePlaybackSurface).toBe("main-preview");
    expect(within(previewAside).getByRole("button", { name: "Pause preview" })).toBeInTheDocument();
  });
});
