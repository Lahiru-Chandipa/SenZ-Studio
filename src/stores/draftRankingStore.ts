import { create } from "zustand";
import { isTauriRuntime } from "../lib/ipc/client";
import { revokeTemporaryPlaybackGrants } from "../lib/ipc/playback";
import type { MediaAsset, ValidatedLocalMedia } from "../lib/schemas/media";
import type {
  CreateProjectFromDraftInput,
  CreateProjectInput,
} from "../lib/schemas/project";
import {
  DEFAULT_RANKING_CLIP_PROPERTIES,
  parseRankingClipProperties,
  type RankingClip,
  type UpdateRankingClipInput,
} from "../lib/schemas/ranking";

export const DEFAULT_DRAFT_VIDEO_HEIGHT = 80;
export const DEFAULT_DRAFT_BACKGROUND_COLOR = "#2B2A2A";
const DEFAULT_IMAGE_SLOT_DURATION_US = 3_000_000;
const DRAFT_CONFIG_ID = "temp-draft-ranking-config";

let nextDraftSlotCounter = 3;
let nextDraftAssetCounter = 1;

function createEmptyDraftClip(id: string, rankNumber: number, playbackOrder: number): RankingClip {
  const now = new Date().toISOString();
  return {
    id,
    ranking_config_id: DRAFT_CONFIG_ID,
    rank_number: rankNumber,
    playback_order: playbackOrder,
    media_asset_id: null,
    start_us: 0,
    end_us: 0,
    volume: 1.0,
    title_text: "",
    properties_json: JSON.stringify(DEFAULT_RANKING_CLIP_PROPERTIES),
    created_at: now,
    updated_at: now,
  };
}

function createInitialDraftClips(): RankingClip[] {
  return [
    createEmptyDraftClip("temp-slot-1", 1, 0),
    createEmptyDraftClip("temp-slot-2", 2, 1),
  ];
}

function validatedLocalToTempAsset(media: ValidatedLocalMedia): MediaAsset {
  const id = `temp-media-${nextDraftAssetCounter++}`;
  const meta = media.metadata;
  const codecName =
    media.kind === "audio"
      ? (meta?.audio_codec ?? null)
      : (meta?.video_codec ?? meta?.audio_codec ?? null);

  return {
    id,
    kind: media.kind,
    display_name: media.display_name,
    storage_mode: "external",
    source_type: "local_file",
    source_url: null,
    source_provider: null,
    file_path: media.canonical_path,
    file_size_bytes: meta?.file_size_bytes ?? media.file_size_bytes,
    content_hash: `pending:${id}`,
    duration_us: meta?.duration_us ?? null,
    width: meta?.width ?? null,
    height: meta?.height ?? null,
    fps_num: meta?.fps?.num ?? null,
    fps_den: meta?.fps?.den ?? null,
    has_audio: meta?.has_audio ?? media.kind === "audio",
    codec_name: codecName,
    thumbnail_path: null,
    waveform_path: null,
    proxy_path: null,
    is_missing: false,
    imported_at: new Date().toISOString(),
  };
}

export interface DraftRankingState {
  title: string;
  videoHeightPercent: number;
  backgroundColor: string;
  enableCaption: boolean;
  customPlaybackOrder: boolean;
  playbackMode: "manual" | "shuffle";
  mediaAssets: MediaAsset[];
  clips: RankingClip[];

  setTitle: (title: string) => void;
  setVideoHeightPercent: (height: number) => void;
  setBackgroundColor: (color: string) => void;
  setEnableCaption: (enabled: boolean) => void;
  setCustomPlaybackOrder: (enabled: boolean) => void;
  setPlaybackMode: (mode: "manual" | "shuffle") => void;

  /** Adds a validated/probed local file into the temporary draft media list (deduped by path). */
  registerValidatedMedia: (media: ValidatedLocalMedia) => {
    asset: MediaAsset;
    deduplicated: boolean;
  };
  addSlot: () => RankingClip[];
  assignMediaToSlot: (clipId: string, mediaAssetId: string | null) => RankingClip | null;
  updateSlot: (input: UpdateRankingClipInput) => RankingClip | null;
  reorderSlots: (orderedClipIds: readonly string[], updateRankNumbers?: boolean) => RankingClip[];
  deleteSlot: (clipId: string) => RankingClip[];

  /** Serializes the complete temporary draft for atomic persistence into a newly created project. */
  buildCreateProjectPayload: (projectInput: CreateProjectInput) => CreateProjectFromDraftInput;

  /** Resets the temporary draft session (call only after persistence succeeds or explicit reset). */
  resetDraft: (options?: { revokeGrants?: boolean }) => void;
}

export const useDraftRankingStore = create<DraftRankingState>((set, get) => ({
  title: "",
  videoHeightPercent: DEFAULT_DRAFT_VIDEO_HEIGHT,
  backgroundColor: DEFAULT_DRAFT_BACKGROUND_COLOR,
  enableCaption: false,
  customPlaybackOrder: true,
  playbackMode: "manual",
  mediaAssets: [],
  clips: createInitialDraftClips(),

  setTitle: (title) => set({ title }),
  setVideoHeightPercent: (videoHeightPercent) => set({ videoHeightPercent }),
  setBackgroundColor: (backgroundColor) => set({ backgroundColor }),
  setEnableCaption: (enableCaption) => set({ enableCaption }),
  setCustomPlaybackOrder: (customPlaybackOrder) => set({ customPlaybackOrder }),
  setPlaybackMode: (playbackMode) => set({ playbackMode }),

  registerValidatedMedia: (media) => {
    const existing = get().mediaAssets.find((item) => item.file_path === media.canonical_path);
    if (existing) {
      return { asset: existing, deduplicated: true };
    }
    const created = validatedLocalToTempAsset(media);
    set((state) => ({
      mediaAssets: [created, ...state.mediaAssets],
    }));
    return { asset: created, deduplicated: false };
  },

  addSlot: () => {
    const state = get();
    const nextRank =
      state.clips.reduce((max, clip) => Math.max(max, clip.rank_number), 0) + 1;
    const nextOrder =
      state.clips.reduce((max, clip) => Math.max(max, clip.playback_order), -1) + 1;
    const newClip = createEmptyDraftClip(
      `temp-slot-${nextDraftSlotCounter++}`,
      nextRank,
      nextOrder,
    );
    const nextClips = [...state.clips, newClip];
    set({ clips: nextClips });
    return nextClips;
  },

  assignMediaToSlot: (clipId, mediaAssetId) => {
    const state = get();
    const target = state.clips.find((clip) => clip.id === clipId);
    if (!target) {
      return null;
    }

    let nextStart = 0;
    let nextEnd = 0;
    let resolvedId: string | null = null;

    if (mediaAssetId !== null) {
      const asset = state.mediaAssets.find((item) => item.id === mediaAssetId);
      if (!asset) {
        return null;
      }
      resolvedId = asset.id;
      nextStart = 0;
      nextEnd =
        asset.kind === "image" ? DEFAULT_IMAGE_SLOT_DURATION_US : (asset.duration_us ?? 0);
    }

    const updated: RankingClip = {
      ...target,
      media_asset_id: resolvedId,
      start_us: nextStart,
      end_us: nextEnd,
      updated_at: new Date().toISOString(),
    };

    set({
      clips: state.clips.map((clip) => (clip.id === clipId ? updated : clip)),
    });
    return updated;
  },

  updateSlot: (input) => {
    const state = get();
    const target = state.clips.find((clip) => clip.id === input.clip_id);
    if (!target) {
      return null;
    }

    const nextStart = input.start_us ?? target.start_us;
    const nextEnd = input.end_us ?? target.end_us;
    if (nextStart < 0 || nextEnd < nextStart) {
      return null;
    }

    const updated: RankingClip = {
      ...target,
      start_us: nextStart,
      end_us: nextEnd,
      volume: input.volume ?? target.volume,
      title_text: input.title_text ?? target.title_text,
      properties_json: input.properties
        ? JSON.stringify(input.properties)
        : target.properties_json,
      updated_at: new Date().toISOString(),
    };

    set({
      clips: state.clips.map((clip) => (clip.id === input.clip_id ? updated : clip)),
    });
    return updated;
  },

  reorderSlots: (orderedClipIds, updateRankNumbers = false) => {
    const state = get();
    if (orderedClipIds.length !== state.clips.length) {
      return state.clips;
    }
    const byId = new Map(state.clips.map((clip) => [clip.id, clip]));
    const now = new Date().toISOString();
    const reordered: RankingClip[] = [];

    for (let idx = 0; idx < orderedClipIds.length; idx += 1) {
      const id = orderedClipIds[idx]!;
      const existing = byId.get(id);
      if (!existing) {
        return state.clips;
      }
      reordered.push({
        ...existing,
        playback_order: idx,
        rank_number: updateRankNumbers ? idx + 1 : existing.rank_number,
        updated_at: now,
      });
    }

    const sortedByRank = [...reordered].sort((a, b) => a.rank_number - b.rank_number);
    set({ clips: sortedByRank });
    return sortedByRank;
  },

  deleteSlot: (clipId) => {
    const state = get();
    if (state.clips.length <= 1) {
      return state.clips;
    }
    const remaining = state.clips.filter((clip) => clip.id !== clipId);
    if (remaining.length === state.clips.length) {
      return state.clips;
    }

    const playbackOrderRank = new Map<string, number>();
    [...remaining]
      .sort((a, b) => a.playback_order - b.playback_order)
      .forEach((clip, idx) => playbackOrderRank.set(clip.id, idx));

    const now = new Date().toISOString();
    const compacted = [...remaining]
      .sort((a, b) => a.rank_number - b.rank_number)
      .map((clip, idx) => ({
        ...clip,
        rank_number: idx + 1,
        playback_order: playbackOrderRank.get(clip.id) ?? idx,
        updated_at: now,
      }));

    set({ clips: compacted });
    return compacted;
  },

  buildCreateProjectPayload: (projectInput) => {
    const state = get();
    const normalizedColor = state.backgroundColor.trim().toUpperCase();
    const clipsByRank = [...state.clips].sort((a, b) => a.rank_number - b.rank_number);

    return {
      project: {
        ...projectInput,
        background_color: projectInput.background_color ?? normalizedColor,
      },
      ranking: {
        ranking_title: state.title,
        video_height_percent: state.videoHeightPercent,
        background_color: normalizedColor,
        enable_caption: state.enableCaption,
        custom_playback_order: state.customPlaybackOrder,
        playback_mode: state.playbackMode,
      },
      media_sources: state.mediaAssets.map((asset) => ({
        temp_id: asset.id,
        file_path: asset.file_path,
      })),
      ranking_clips: clipsByRank.map((clip, idx) => ({
        rank_number: idx + 1,
        playback_order: clip.playback_order,
        temp_media_id: clip.media_asset_id,
        start_us: clip.start_us,
        end_us: clip.end_us,
        volume: clip.volume,
        title_text: clip.title_text,
        properties: parseRankingClipProperties(clip.properties_json),
      })),
    };
  },

  resetDraft: (options) => {
    const hadTemporaryMedia = get().mediaAssets.length > 0;
    const shouldRevoke = options?.revokeGrants ?? true;
    nextDraftSlotCounter = 3;
    nextDraftAssetCounter = 1;
    set({
      title: "",
      videoHeightPercent: DEFAULT_DRAFT_VIDEO_HEIGHT,
      backgroundColor: DEFAULT_DRAFT_BACKGROUND_COLOR,
      enableCaption: false,
      customPlaybackOrder: true,
      playbackMode: "manual",
      mediaAssets: [],
      clips: createInitialDraftClips(),
    });
    if (hadTemporaryMedia && shouldRevoke && isTauriRuntime()) {
      void revokeTemporaryPlaybackGrants().catch(() => {
        // Best-effort revocation when resetting local temporary session.
      });
    }
  },
}));
