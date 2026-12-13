import { create } from "zustand";

export interface PendingPlayRequest {
  /** Monotonically increasing request identity guarding against stale async resolutions. */
  requestId: number;
  clipId: string;
  assetId: string;
}

let nextPlayRequestSeq = 0;

export interface PlaybackStoreState {
  /** Currently selected ranking slot driving the active Clip Monitor. */
  selectedClipId: string | null;
  /** Ranking slot currently playing audio/video (enforces single active decoder/audio stream). */
  activePlaybackClipId: string | null;
  /**
   * Single global pending Play intention created ONLY when the user explicitly clicks Play
   * on an unselected slot or before media readiness completes. Plain slot selection clears it
   * so selecting a slot alone never autoplays.
   */
  pendingPlayRequest: PendingPlayRequest | null;

  selectClip: (clipId: string | null) => void;
  requestPlayForClip: (clipId: string, assetId: string) => number;
  clearPendingPlay: (requestId?: number) => void;
  setActivePlaybackClip: (clipId: string | null) => void;
  clearPlaybackForClip: (clipId: string) => void;
  resetPlayback: () => void;
}

export const usePlaybackStore = create<PlaybackStoreState>((set) => ({
  selectedClipId: null,
  activePlaybackClipId: null,
  pendingPlayRequest: null,

  selectClip: (clipId) =>
    set((state) => ({
      selectedClipId: clipId,
      // Stop playback in any previously selected slot when switching selection
      activePlaybackClipId:
        state.activePlaybackClipId === clipId ? state.activePlaybackClipId : null,
      // Plain slot selection never carries over or initiates pending playback
      pendingPlayRequest: null,
    })),

  requestPlayForClip: (clipId, assetId) => {
    const requestId = ++nextPlayRequestSeq;
    set((state) => ({
      selectedClipId: clipId,
      activePlaybackClipId:
        state.activePlaybackClipId === clipId ? state.activePlaybackClipId : null,
      pendingPlayRequest: {
        requestId,
        clipId,
        assetId,
      },
    }));
    return requestId;
  },

  clearPendingPlay: (requestId) =>
    set((state) => {
      if (!state.pendingPlayRequest) {
        return state;
      }
      if (requestId !== undefined && state.pendingPlayRequest.requestId !== requestId) {
        return state;
      }
      return { pendingPlayRequest: null };
    }),

  setActivePlaybackClip: (clipId) =>
    set((state) => ({
      activePlaybackClipId: clipId,
      selectedClipId: clipId ?? state.selectedClipId,
      pendingPlayRequest:
        clipId === null || state.pendingPlayRequest?.clipId !== clipId
          ? null
          : state.pendingPlayRequest,
    })),

  clearPlaybackForClip: (clipId) =>
    set((state) => ({
      selectedClipId: state.selectedClipId === clipId ? null : state.selectedClipId,
      activePlaybackClipId:
        state.activePlaybackClipId === clipId ? null : state.activePlaybackClipId,
      pendingPlayRequest:
        state.pendingPlayRequest?.clipId === clipId ? null : state.pendingPlayRequest,
    })),

  resetPlayback: () =>
    set({
      selectedClipId: null,
      activePlaybackClipId: null,
      pendingPlayRequest: null,
    }),
}));
