import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockInvoke = vi.fn();
const mockIsTauri = vi.fn();

const GRANT_ID = "a".repeat(64);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, ...args: unknown[]) => {
    if (cmd === "resolve_media_playback_source") {
      return Promise.resolve({
        status: "ready",
        url: `senzmedia://localhost/${GRANT_ID}`,
        grant_id: GRANT_ID,
        scope: "temporary_draft",
        kind: "video",
        format: "mp4",
        mime_type: "video/mp4",
        file_size_bytes: 4_000_000,
        native_preview_support: "supported",
        unsupported_reason: null,
        error_code: null,
        error_message: null,
      });
    }
    return mockInvoke(cmd, ...args);
  },
  isTauri: () => mockIsTauri(),
}));

import { RankingClipCard } from "../../../src/features/video-ranking/RankingClipCard";
import type { MediaAsset } from "../../../src/lib/schemas/media";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  RankingClipPropertiesSchema,
  UpdateRankingClipInputSchema,
  parseRankingClipProperties,
  type RankingClip,
} from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";
import { usePlaybackStore } from "../../../src/stores/playbackStore";
import { useProjectStore } from "../../../src/stores/projectStore";

const VIDEO_ASSET: MediaAsset = {
  id: "asset-vol-1",
  kind: "video",
  display_name: "volume-test.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/volume-test.mp4",
  file_size_bytes: 4_000_000,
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
  imported_at: "2026-12-13T00:00:00Z",
};

function makeClip(overrides: Partial<RankingClip> = {}): RankingClip {
  return {
    id: "temp-vol-slot-1",
    ranking_config_id: "temp-draft-ranking-config",
    rank_number: 1,
    playback_order: 0,
    media_asset_id: VIDEO_ASSET.id,
    start_us: 0,
    end_us: 10_000_000,
    volume: 0.65,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
    ...overrides,
  };
}

describe("Task 2: Strict 0–100% Clip Volume & Dedicated Synchronized Mute Controls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
    useDraftRankingStore.getState().resetDraft({ revokeGrants: false });
    usePlaybackStore.getState().resetPlayback();

    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(HTMLMediaElement.prototype, "load", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("enforces strict 0.0–1.0 clip volume in Zod & draft store while keeping future voiceover_volume and sfx_gain unchanged", () => {
    expect(UpdateRankingClipInputSchema.safeParse({ clip_id: "c1", volume: 0 }).success).toBe(true);
    expect(UpdateRankingClipInputSchema.safeParse({ clip_id: "c1", volume: 1.0 }).success).toBe(
      true,
    );
    expect(UpdateRankingClipInputSchema.safeParse({ clip_id: "c1", volume: 1.01 }).success).toBe(
      false,
    );
    expect(UpdateRankingClipInputSchema.safeParse({ clip_id: "c1", volume: 1.5 }).success).toBe(
      false,
    );
    expect(UpdateRankingClipInputSchema.safeParse({ clip_id: "c1", volume: 2.0 }).success).toBe(
      false,
    );

    // Future voiceover_volume and sfx_gain keep existing 0.0–2.0 range unchanged
    const futureGain = RankingClipPropertiesSchema.safeParse({
      ...DEFAULT_RANKING_CLIP_PROPERTIES,
      voiceover_volume: 1.5,
      sfx_gain: 1.8,
    });
    expect(futureGain.success).toBe(true);

    // Draft store rejects > 1.0 volume
    const clip = makeClip({ volume: 0.7 });
    useDraftRankingStore.setState({ mediaAssets: [VIDEO_ASSET], clips: [clip] });
    expect(useDraftRankingStore.getState().updateSlot({ clip_id: clip.id, volume: 1.5 })).toBeNull();
    expect(useDraftRankingStore.getState().clips[0]?.volume).toBe(0.7);
  });

  it("renders a 0–100% slider with dedicated mute/unmute button, synchronizes with Clip Monitor, preserves previous volume across mute/unmute, and handles 0% as muted", async () => {
    const user = userEvent.setup();
    const clip = makeClip({ volume: 0.65 });
    useDraftRankingStore.setState({ mediaAssets: [VIDEO_ASSET], clips: [clip] });

    render(
      <RankingClipCard
        rankNumber={1}
        defaultExpanded={true}
        isSelected={true}
        isTemporarySession={true}
        clip={clip}
        assignedAsset={VIDEO_ASSET}
        projectAssets={[VIDEO_ASSET]}
      />,
    );

    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    const volumeSlider = screen.getByLabelText("Video Rank 1 volume") as HTMLInputElement;
    const volumeMuteBtn = screen.getByRole("button", { name: "Mute Video Rank 1 volume" });
    const monitorMuteBtn = screen.getByRole("button", { name: "Mute Video Rank 1" });

    // Strict 0–100% bounds
    expect(volumeSlider.min).toBe("0");
    expect(volumeSlider.max).toBe("100");
    expect(volumeSlider.value).toBe("65");
    expect(videoEl.volume).toBeCloseTo(0.65, 2);
    expect(videoEl.muted).toBe(false);
    expect(volumeMuteBtn).toHaveAttribute("aria-pressed", "false");
    expect(monitorMuteBtn).toHaveAttribute("aria-pressed", "false");

    // 1. Click dedicated Volume row Mute button -> mutes video, shows 0%, synchronizes Clip Monitor, preserves 0.65 persisted
    await user.click(volumeMuteBtn);
    expect(videoEl.muted).toBe(true);
    expect(volumeSlider.value).toBe("0");
    expect(screen.getByRole("button", { name: "Unmute Video Rank 1 volume" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Unmute Video Rank 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const savedMuted = useDraftRankingStore.getState().clips[0]!;
    expect(savedMuted.volume).toBeCloseTo(0.65, 2);
    expect(parseRankingClipProperties(savedMuted.properties_json).is_muted).toBe(true);

    // 2. Unmute via Clip Monitor transport button -> restores exact 65% and synchronizes Volume row!
    await user.click(screen.getByRole("button", { name: "Unmute Video Rank 1" }));
    expect(videoEl.muted).toBe(false);
    expect(videoEl.volume).toBeCloseTo(0.65, 2);
    expect(volumeSlider.value).toBe("65");
    expect(screen.getByRole("button", { name: "Mute Video Rank 1 volume" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      parseRankingClipProperties(useDraftRankingStore.getState().clips[0]!.properties_json)
        .is_muted,
    ).toBe(false);

    // 3. Dragging slider to 0% behaves consistently as muted, and Unmute restores previous 65%
    fireEvent.change(volumeSlider, { target: { value: "0" } });
    fireEvent.blur(volumeSlider);
    expect(videoEl.muted).toBe(true);
    expect(screen.getByRole("button", { name: "Unmute Video Rank 1 volume" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unmute Video Rank 1 volume" }));
    expect(videoEl.muted).toBe(false);
    expect(volumeSlider.value).toBe("65");
    expect(videoEl.volume).toBeCloseTo(0.65, 2);

    // 4. Mute again, then drag slider to 42% -> automatically unmutes at 42%
    await user.click(screen.getByRole("button", { name: "Mute Video Rank 1 volume" }));
    expect(videoEl.muted).toBe(true);
    fireEvent.change(volumeSlider, { target: { value: "42" } });
    fireEvent.blur(volumeSlider);
    expect(videoEl.muted).toBe(false);
    expect(videoEl.volume).toBeCloseTo(0.42, 2);
    expect(volumeSlider.value).toBe("42");
  });

  it("restores persisted muted state across reopen and restores pre-mute volume on unmute, and clamps legacy >100% safely", async () => {
    const user = userEvent.setup();

    // Persisted muted clip at 0.55 volume (simulating reopen from SQLite)
    const reopenedMutedClip = makeClip({
      volume: 0.55,
      properties_json: JSON.stringify({
        ...DEFAULT_RANKING_CLIP_PROPERTIES,
        is_muted: true,
      }),
    });
    useDraftRankingStore.setState({ mediaAssets: [VIDEO_ASSET], clips: [reopenedMutedClip] });

    const { rerender } = render(
      <RankingClipCard
        rankNumber={1}
        defaultExpanded={true}
        isSelected={true}
        isTemporarySession={true}
        clip={reopenedMutedClip}
        assignedAsset={VIDEO_ASSET}
        projectAssets={[VIDEO_ASSET]}
      />,
    );

    const videoEl = (await screen.findByLabelText("Video Rank 1 video player")) as HTMLVideoElement;
    await waitFor(() => expect(videoEl.muted).toBe(true));
    expect(screen.getByLabelText("Video Rank 1 volume")).toHaveValue("0");

    // Unmuting after reopen restores the saved 55% volume
    await user.click(screen.getByRole("button", { name: "Unmute Video Rank 1 volume" }));
    expect(videoEl.muted).toBe(false);
    expect(videoEl.volume).toBeCloseTo(0.55, 2);
    expect(screen.getByLabelText("Video Rank 1 volume")).toHaveValue("55");

    // Legacy clip carrying volume = 1.8 clamps safely to 100%
    const legacyClip = makeClip({ id: "legacy-slot", volume: 1.8 });
    rerender(
      <RankingClipCard
        rankNumber={1}
        defaultExpanded={true}
        isSelected={true}
        isTemporarySession={true}
        clip={legacyClip}
        assignedAsset={VIDEO_ASSET}
        projectAssets={[VIDEO_ASSET]}
      />,
    );
    expect(screen.getByLabelText("Video Rank 1 volume")).toHaveValue("100");
  });
});
