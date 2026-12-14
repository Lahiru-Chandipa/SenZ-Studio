import { beforeEach, describe, expect, it } from "vitest";
import {
  computeBackgroundDrawRect,
  computeCanonicalBlurSigmaPx,
  createRandomShuffledClipOrder,
  formatDefaultClipLabel,
  isLegacyCustomNumberAppearance,
  resetClipBackgroundOverride,
  resetClipNumberAppearanceOverride,
  resolveActiveClipLabel,
  resolveCanvasBackground,
  resolvePersistentRankNumbers,
  resolveRankingFrameComposition,
  resolveRankingNumberLayer,
  scaleBlurSigmaForPreview,
  type CompositionRankSlotInput,
} from "../../../src/lib/composition/rankingComposition";
import { buildRankingPreviewSequence } from "../../../src/lib/composition/rankingPreviewSequence";
import { richTextFromPlainText, richTextToPlainText } from "../../../src/lib/composition/richText";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import {
  DEFAULT_PROJECT_SETTINGS,
  DEFAULT_RANKING_CLIP_PROPERTIES,
  ProjectSettingsSchema,
  RankingClipPropertiesSchema,
  parseProjectSettings,
  parseRankingClipProperties,
  type ProjectSettings,
  type RankingClip,
  type RankingClipProperties,
  type RichTextDocument,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";

function makeAsset(id: string, kind: MediaAsset["kind"] = "video"): MediaAsset {
  return {
    id,
    kind,
    display_name: `${id}.mp4`,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: `/Users/tester/Movies/${id}.mp4`,
    file_size_bytes: 2_500_000,
    content_hash: "a".repeat(64),
    duration_us: 10_000_000,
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
    imported_at: "2026-12-14T10:00:00Z",
  };
}

function makeClip(
  rankNumber: number,
  playbackOrder: number,
  mediaAssetId: string | null,
  overrides: Partial<RankingClip> = {},
): RankingClip {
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
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-14T10:00:00Z",
    updated_at: "2026-12-14T10:00:00Z",
    ...overrides,
  };
}

describe("Stage 2D-5A — Independent Ranking Numbers (Generated From All Configured Slots)", () => {
  beforeEach(() => {
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
  });

  it("generates 4 ascending ranking numbers (1., 2., 3., 4.) when 4 slots have zero assigned media", () => {
    const emptySlots: CompositionRankSlotInput[] = [1, 2, 3, 4].map((rank) => ({
      clipId: `slot-${rank}`,
      rankNumber: rank,
      isAssigned: false,
      properties: DEFAULT_RANKING_CLIP_PROPERTIES,
    }));

    const composition = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#2B2A2A",
      videoHeightPercent: 80,
      rankingTitle: "Top 4 Moments",
      slots: emptySlots,
      activeClip: null,
    });

    expect(composition.rankNumberLayer.enabled).toBe(true);
    expect(composition.rankNumbers.map((n) => n.label)).toEqual(["1.", "2.", "3.", "4."]);
    expect(composition.rankNumbers.map((n) => n.rankNumber)).toEqual([1, 2, 3, 4]);
    expect(composition.rankNumbers.every((n) => n.isAssigned === false)).toBe(true);
    expect(composition.headerBar.visible).toBe(true);
    expect(composition.canvasBackground.mode).toBe("solid");
    expect(composition.canvasBackground.solidColor).toBe("#2B2A2A");
  });

  it("generates 3 ascending ranking numbers (1., 2., 3.) when 3 slots have only 1 assigned video", () => {
    const asset1 = makeAsset("vid-1");
    const clips = [
      makeClip(1, 0, null),
      makeClip(2, 1, asset1.id),
      makeClip(3, 2, null),
    ];

    const sequence = buildRankingPreviewSequence({
      clips,
      assetsById: new Map([[asset1.id, asset1]]),
      customPlaybackOrder: false,
      playbackMode: "manual",
    });

    expect(sequence.segments).toHaveLength(1);
    expect(sequence.segments[0]!.rankNumber).toBe(2);
    expect(sequence.ladderItems.map((item) => item.label)).toEqual(["1.", "2.", "3."]);
    expect(sequence.ladderItems.map((item) => item.hasPlayableMedia)).toEqual([false, true, false]);
    expect(sequence.ladderItems.map((item) => item.isAssigned)).toEqual([false, true, false]);
  });

  it("keeps ranking numbers strictly ascending (1..4) after shuffle and playback reordering", () => {
    const assets = [1, 2, 3, 4].map((i) => makeAsset(`vid-${i}`));
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    const shuffledIds = createRandomShuffledClipOrder(["slot-1", "slot-2", "slot-3", "slot-4"]);
    const clips = [1, 2, 3, 4].map((rank) =>
      makeClip(rank, shuffledIds.indexOf(`slot-${rank}`), assets[rank - 1]!.id),
    );

    const sequence = buildRankingPreviewSequence({
      clips,
      assetsById: assetMap,
      customPlaybackOrder: true,
      playbackMode: "shuffle",
    });

    // Playback order reflects shuffle, while ranking number identity stays ascending 1..4
    expect(sequence.segments.map((s) => s.clipId)).toEqual(shuffledIds);
    expect(sequence.ladderItems.map((i) => i.rankNumber)).toEqual([1, 2, 3, 4]);
    expect(sequence.ladderItems.map((i) => i.label)).toEqual(["1.", "2.", "3.", "4."]);
  });

  it("updates ranking number count cleanly when a slot is deleted", () => {
    const store = useDraftRankingStore.getState();
    store.addSlot(); // 3
    store.addSlot(); // 4
    expect(useDraftRankingStore.getState().clips).toHaveLength(4);

    const slotToDelete = useDraftRankingStore.getState().clips[1]!.id;
    useDraftRankingStore.getState().deleteSlot(slotToDelete);

    const remaining = useDraftRankingStore.getState().clips;
    expect(remaining).toHaveLength(3);

    const numbers = resolvePersistentRankNumbers(
      remaining.map((c) => ({
        clipId: c.id,
        rankNumber: c.rank_number,
        isAssigned: c.media_asset_id !== null,
        properties: parseRankingClipProperties(c.properties_json),
      })),
    );
    expect(numbers.map((n) => n.label)).toEqual(["1.", "2.", "3."]);
    expect(numbers.map((n) => n.rankNumber)).toEqual([1, 2, 3]);
  });
});

describe("Stage 2D-5A — Clip Label Independence & Multi-Line Rich Text Preservation", () => {
  it("defaults clip labels to `Rank clip NN` (never `#N - Rank clip NN`) and keeps labels & numbers strictly independent", () => {
    expect(formatDefaultClipLabel(1)).toBe("Rank clip 01");
    expect(formatDefaultClipLabel(2)).toBe("Rank clip 02");
    expect(formatDefaultClipLabel(10)).toBe("Rank clip 10");

    const defaultLabel = resolveActiveClipLabel({
      clipId: "slot-1",
      rankNumber: 1,
      titleText: "",
      properties: DEFAULT_RANKING_CLIP_PROPERTIES,
    });
    expect(defaultLabel.visible).toBe(true);
    expect(defaultLabel.text).toBe("Rank clip 01");
    expect(defaultLabel.text).not.toContain("#1");

    // Hiding a clip label NEVER hides its ranking number
    const hiddenLabelProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      title_style: { ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style, enabled: false },
    };
    const withHiddenLabel = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#2B2A2A",
      videoHeightPercent: 80,
      rankingTitle: "Header Stays Intact",
      slots: [
        { clipId: "slot-1", rankNumber: 1, isAssigned: true, properties: hiddenLabelProps },
        { clipId: "slot-2", rankNumber: 2, isAssigned: false, properties: DEFAULT_RANKING_CLIP_PROPERTIES },
      ],
      activeClip: { clipId: "slot-1", rankNumber: 1, titleText: "Hidden", properties: hiddenLabelProps },
    });
    expect(withHiddenLabel.activeClipLabel.visible).toBe(false);
    expect(withHiddenLabel.rankNumbers.map((n) => n.label)).toEqual(["1.", "2."]);
    expect(withHiddenLabel.headerBar.titleText).toBe("Header Stays Intact");

    // Clearing a clip label (empty rich_text) hides ONLY the label, never the ranking number
    const clearedLabelProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      title_style: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        rich_text: richTextFromPlainText(""),
      },
    };
    const cleared = resolveActiveClipLabel({
      clipId: "slot-1",
      rankNumber: 1,
      titleText: "",
      properties: clearedLabelProps,
    });
    expect(cleared.visible).toBe(false);

    // Hiding ranking numbers globally NEVER hides the active clip label
    const hiddenNumbersSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      ranking_numbers: { ...DEFAULT_PROJECT_SETTINGS.ranking_numbers, enabled: false },
    };
    const withHiddenNumbers = resolveRankingFrameComposition({
      canvas: { width: 1080, height: 1920 },
      backgroundColor: "#2B2A2A",
      videoHeightPercent: 80,
      rankingTitle: "Header Stays Intact",
      projectSettings: hiddenNumbersSettings,
      slots: [
        { clipId: "slot-1", rankNumber: 1, isAssigned: true, properties: DEFAULT_RANKING_CLIP_PROPERTIES },
      ],
      activeClip: {
        clipId: "slot-1",
        rankNumber: 1,
        titleText: "Don't laugh",
        properties: DEFAULT_RANKING_CLIP_PROPERTIES,
      },
    });
    expect(withHiddenNumbers.rankNumberLayer.enabled).toBe(false);
    expect(withHiddenNumbers.rankNumbers).toEqual([]);
    expect(withHiddenNumbers.activeClipLabel.visible).toBe(true);
    expect(withHiddenNumbers.activeClipLabel.text).toBe("Don't laugh");
  });

  it("preserves genuine multi-line rich-text clip labels with per-word colors and styles", () => {
    const richDoc: RichTextDocument = {
      schemaVersion: 1,
      lines: [
        {
          runs: [
            { text: "Try not ", style: { color: "#FFFFFF", bold: true } },
            { text: "to laugh", style: { color: "#EF4444", italic: true } },
          ],
        },
        {
          runs: [
            { text: "Level ", style: { color: "#FFFFFF" } },
            { text: "IMPOSSIBLE", style: { color: "#FACC15", font_family: "Impact", font_size: 42 } },
          ],
        },
      ],
    };

    const props: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      title_style: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.title_style,
        rich_text: richDoc,
      },
    };

    const resolved = resolveActiveClipLabel({
      clipId: "slot-4",
      rankNumber: 4,
      titleText: richTextToPlainText(richDoc),
      properties: props,
    });

    expect(resolved.visible).toBe(true);
    expect(resolved.richText.lines).toHaveLength(2);
    expect(resolved.richText.lines[0]!.runs[1]!.style?.color).toBe("#EF4444");
    expect(resolved.richText.lines[1]!.runs[1]!.style?.font_family).toBe("Impact");
    expect(resolved.text).toBe("Try not to laugh\nLevel IMPOSSIBLE");
  });
});

describe("Stage 2D-5A — Global Inheritance, Per-Clip Overrides, Resets & Legacy Preservation", () => {
  it("inherits global ranking-number settings, applies isolated per-clip typography & optional panel overrides, and resets cleanly", () => {
    const globalSettings: ProjectSettings = {
      schemaVersion: 1,
      canvas_background: { mode: "blurred", blur_intensity: 60, fill_mode: "cover" },
      ranking_numbers: {
        enabled: true,
        font_family: "Impact",
        size_percent: 130,
        color: "#60A5FA",
        bold: true,
        stroke_enabled: true,
        stroke_color: "#111827",
        stroke_width: 4,
        panel: {
          x_percent: 5,
          y_percent: 20,
          width_percent: 30,
          height_percent: 50,
          horizontal_align: "left",
          vertical_align: "top",
          row_spacing_px: 14,
          proportional_scale: false,
        },
        active_highlight_mode: "color",
        active_highlight_color: "#FACC15",
      },
    };

    const overriddenSlot2Props: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      number_appearance: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
        inherit_global: false,
        color: "#EF4444",
        size_percent: 165,
        bold: false,
        stroke_enabled: false,
        stroke_width: 5,
      },
    };

    const panelOverriddenSlot3Props: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      number_appearance: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
        inherit_global: true,
        panel_override: { x_percent: 12, y_percent: 25, width_percent: 40, height_percent: 60 },
      },
    };

    const slots: CompositionRankSlotInput[] = [
      { clipId: "slot-1", rankNumber: 1, isAssigned: true, properties: DEFAULT_RANKING_CLIP_PROPERTIES },
      { clipId: "slot-2", rankNumber: 2, isAssigned: true, properties: overriddenSlot2Props },
      { clipId: "slot-3", rankNumber: 3, isAssigned: true, properties: panelOverriddenSlot3Props },
    ];

    // When Slot 2 is active: Slot 1 & 3 inherit global typography; Slot 2 uses custom typography;
    // global panel geometry stays unchanged (zero implicit panel movement!)
    const layerOnSlot2 = resolveRankingNumberLayer(slots, globalSettings.ranking_numbers, {
      clipId: "slot-2",
      rankNumber: 2,
      titleText: "",
      properties: overriddenSlot2Props,
    });

    expect(layerOnSlot2.panel).toMatchObject({
      xPercent: 5,
      yPercent: 20,
      widthPercent: 30,
      heightPercent: 50,
      rowSpacingPx: 14,
      isPanelOverridden: false,
    });
    expect(layerOnSlot2.items[0]).toMatchObject({
      rankNumber: 1,
      color: "#60A5FA",
      sizePercent: 130,
      fontFamily: "Impact",
      strokeWidthPx: 4,
      isOverridden: false,
      isActive: false,
      activeHighlightMode: "none",
    });
    expect(layerOnSlot2.items[1]).toMatchObject({
      rankNumber: 2,
      color: "#EF4444",
      sizePercent: 165,
      bold: false,
      strokeEnabled: false,
      strokeWidthPx: 0, // disabled stroke cleanly resolves to 0
      isOverridden: true,
      isActive: true,
      activeHighlightMode: "color",
      activeHighlightColor: "#FACC15",
    });

    // When Slot 3 (with explicit panel_override) is active: panel override applies cleanly
    const layerOnSlot3 = resolveRankingNumberLayer(slots, globalSettings.ranking_numbers, {
      clipId: "slot-3",
      rankNumber: 3,
      titleText: "",
      properties: panelOverriddenSlot3Props,
    });
    expect(layerOnSlot3.panel).toMatchObject({
      xPercent: 12,
      yPercent: 25,
      widthPercent: 40,
      heightPercent: 60,
      isPanelOverridden: true,
    });

    // Resetting Slot 2 override restores global inheritance cleanly
    const resetProps = resetClipNumberAppearanceOverride(overriddenSlot2Props);
    const layerAfterReset = resolveRankingNumberLayer(
      [{ clipId: "slot-2", rankNumber: 2, isAssigned: true, properties: resetProps }],
      globalSettings.ranking_numbers,
      null,
    );
    expect(layerAfterReset.items[0]).toMatchObject({
      color: "#60A5FA",
      sizePercent: 130,
      strokeEnabled: true,
      strokeWidthPx: 4,
      isOverridden: false,
    });
  });

  it("preserves customized legacy clip settings without silently resetting them while letting untouched legacy clips inherit global settings", () => {
    const legacyCustomJson = JSON.stringify({
      schemaVersion: 1,
      number_appearance: {
        label_override: null,
        color: "#10B981",
        size_percent: 150,
        x_percent: 10,
        y_percent: 32,
        bold: false,
        stroke_color: "#FFFFFF",
        stroke_width: 6,
      },
    });
    const legacyUntouchedJson = JSON.stringify({
      schemaVersion: 1,
      number_appearance: {
        label_override: null,
        color: "#F59E0B",
        size_percent: 100,
        x_percent: 6,
        y_percent: null,
        bold: true,
        stroke_color: "#000000",
        stroke_width: 2,
      },
    });

    const parsedCustom = parseRankingClipProperties(legacyCustomJson);
    const parsedUntouched = parseRankingClipProperties(legacyUntouchedJson);

    expect(isLegacyCustomNumberAppearance(parsedCustom.number_appearance)).toBe(true);
    expect(isLegacyCustomNumberAppearance(parsedUntouched.number_appearance)).toBe(false);

    const globalNumbers = {
      ...DEFAULT_PROJECT_SETTINGS.ranking_numbers,
      color: "#3B82F6",
      size_percent: 120,
    };
    const resolved = resolvePersistentRankNumbers(
      [
        { clipId: "slot-1", rankNumber: 1, isAssigned: true, properties: parsedCustom },
        { clipId: "slot-2", rankNumber: 2, isAssigned: true, properties: parsedUntouched },
      ],
      globalNumbers,
    );

    // Legacy customized slot preserves its exact green 150% style; untouched slot inherits blue 120%!
    expect(resolved[0]).toMatchObject({
      color: "#10B981",
      sizePercent: 150,
      bold: false,
      strokeColor: "#FFFFFF",
      strokeWidthPx: 6,
      isOverridden: true,
    });
    expect(resolved[1]).toMatchObject({
      color: "#3B82F6",
      sizePercent: 120,
      isOverridden: false,
    });

    // Legacy project settings JSON (including unknown keys like `snap`) parses cleanly with solid default
    const legacySettings = parseProjectSettings('{"schemaVersion":1,"snap":true}');
    expect(legacySettings).toEqual(DEFAULT_PROJECT_SETTINGS);
    expect(legacySettings.canvas_background.mode).toBe("solid");
  });
});

describe("Stage 2D-5A — Background Settings Validation, Inheritance & Pure Draw Geometry", () => {
  it("validates canvas background settings & per-clip overrides and resolves single canonical color", () => {
    expect(ProjectSettingsSchema.safeParse({ schemaVersion: 1 }).success).toBe(true);
    expect(
      ProjectSettingsSchema.safeParse({
        schemaVersion: 1,
        canvas_background: { mode: "invalid", blur_intensity: 50, fill_mode: "cover" },
      }).success,
    ).toBe(false);
    expect(
      ProjectSettingsSchema.safeParse({
        schemaVersion: 1,
        canvas_background: { mode: "blurred", blur_intensity: 120, fill_mode: "cover" },
      }).success,
    ).toBe(false);
    expect(
      RankingClipPropertiesSchema.safeParse({
        schemaVersion: 1,
        background_override: { inherit_global: false, solid_color: "not-hex" },
      }).success,
    ).toBe(false);

    // Inherit global solid color + blurred mode
    const inherited = resolveCanvasBackground({
      canvas: { width: 1080, height: 1920 },
      globalBackgroundColor: "#1A2B3C",
      globalBackground: { mode: "blurred", blur_intensity: 50, fill_mode: "cover" },
      clipOverride: null,
    });
    expect(inherited).toEqual({
      mode: "blurred",
      blurIntensity: 50,
      canonicalBlurSigmaPx: computeCanonicalBlurSigmaPx(50, 1080, 1920),
      solidColor: "#1A2B3C",
      fillMode: "cover",
      isOverridden: false,
    });
    expect(inherited.canonicalBlurSigmaPx).toBeCloseTo(24.3, 2);
    expect(scaleBlurSigmaForPreview(inherited.canonicalBlurSigmaPx, 360, 1080)).toBeCloseTo(8.1, 2);

    // Per-clip override switches mode/color cleanly, and reset restores global inheritance
    const overriddenProps: RankingClipProperties = {
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      background_override: {
        inherit_global: false,
        mode: "solid",
        solid_color: "#112233",
      },
    };
    const overridden = resolveCanvasBackground({
      canvas: { width: 1080, height: 1920 },
      globalBackgroundColor: "#1A2B3C",
      globalBackground: { mode: "blurred", blur_intensity: 50, fill_mode: "cover" },
      clipOverride: overriddenProps.background_override,
    });
    expect(overridden).toMatchObject({
      mode: "solid",
      canonicalBlurSigmaPx: 0,
      solidColor: "#112233",
      isOverridden: true,
    });

    const resetProps = resetClipBackgroundOverride(overriddenProps);
    const restored = resolveCanvasBackground({
      canvas: { width: 1080, height: 1920 },
      globalBackgroundColor: "#1A2B3C",
      globalBackground: { mode: "blurred", blur_intensity: 50, fill_mode: "cover" },
      clipOverride: resetProps.background_override ?? null,
    });
    expect(restored.mode).toBe("blurred");
    expect(restored.solidColor).toBe("#1A2B3C");
    expect(restored.isOverridden).toBe(false);
  });

  it("computes deterministic background draw rectangles for cover, contain, stretch, and invalid dimensions", () => {
    // 16:9 landscape video (1920x1080) covering a 9:16 vertical target (180x320)
    const cover = computeBackgroundDrawRect(1920, 1080, 180, 320, "cover");
    expect(cover).not.toBeNull();
    expect(cover!.dx).toBe(0);
    expect(cover!.dy).toBe(0);
    expect(cover!.dw).toBe(180);
    expect(cover!.dh).toBe(320);
    expect(cover!.sh).toBe(1080);
    expect(cover!.sw).toBeCloseTo(607.5, 2);
    expect(cover!.sx).toBeCloseTo((1920 - 607.5) / 2, 2);

    // 16:9 landscape video contained in 9:16 vertical target (180x320)
    const contain = computeBackgroundDrawRect(1920, 1080, 180, 320, "contain");
    expect(contain).not.toBeNull();
    expect(contain!.dw).toBe(180);
    expect(contain!.dh).toBeCloseTo(101.25, 2);
    expect(contain!.dy).toBeCloseTo((320 - 101.25) / 2, 2);

    // Stretch fills target directly without cropping
    const stretch = computeBackgroundDrawRect(1920, 1080, 180, 320, "stretch");
    expect(stretch).toEqual({
      sx: 0,
      sy: 0,
      sw: 1920,
      sh: 1080,
      dx: 0,
      dy: 0,
      dw: 180,
      dh: 320,
    });

    // Invalid dimensions return null cleanly
    expect(computeBackgroundDrawRect(0, 1080, 180, 320, "cover")).toBeNull();
    expect(computeBackgroundDrawRect(1920, -10, 180, 320, "cover")).toBeNull();
  });

  it("includes project_settings in temporary draft promotion payload and supports resetting all clip overrides", () => {
    const store = useDraftRankingStore.getState();
    store.resetDraft({ revokeGrants: false });

    const customSettings: ProjectSettings = {
      ...DEFAULT_PROJECT_SETTINGS,
      canvas_background: { mode: "blurred", blur_intensity: 75, fill_mode: "cover" },
      ranking_numbers: {
        ...DEFAULT_PROJECT_SETTINGS.ranking_numbers,
        color: "#34D399",
        active_highlight_mode: "glow",
      },
    };
    store.setProjectSettings(customSettings);
    store.setBackgroundColor("#121418");

    const slot1Id = useDraftRankingStore.getState().clips[0]!.id;
    store.updateSlot({
      clip_id: slot1Id,
      properties: {
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        background_override: { inherit_global: false, mode: "original" },
        number_appearance: {
          ...DEFAULT_RANKING_CLIP_PROPERTIES.number_appearance,
          inherit_global: false,
          color: "#EF4444",
        },
      },
    });

    const payloadBeforeReset = useDraftRankingStore
      .getState()
      .buildCreateProjectPayload({ name: "Draft With Settings" });
    expect(payloadBeforeReset.ranking.project_settings).toEqual(customSettings);
    expect(payloadBeforeReset.ranking.background_color).toBe("#121418");
    expect(payloadBeforeReset.ranking_clips[0]!.properties.background_override?.mode).toBe(
      "original",
    );

    useDraftRankingStore.getState().resetAllClipBackgroundOverrides();
    useDraftRankingStore.getState().resetAllClipNumberOverrides();
    const payloadAfterReset = useDraftRankingStore
      .getState()
      .buildCreateProjectPayload({ name: "Draft After Reset" });
    expect(payloadAfterReset.ranking_clips[0]!.properties.background_override).toBeUndefined();
    expect(payloadAfterReset.ranking_clips[0]!.properties.number_appearance.inherit_global).toBe(
      true,
    );
  });
});
