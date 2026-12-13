import { create } from "zustand";

export type PlaybackSurface = "none" | "clip-monitor" | "main-preview";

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
  /**
   * Single active playback surface across the workspace so Clip Monitor and Main Ranking
   * Preview never run two independent audio/video streams simultaneously.
   */
  activePlaybackSurface: PlaybackSurface;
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
  startMainPreviewPlayback: () => void;
  stopMainPreviewPlayback: () => void;
  clearPlaybackForClip: (clipId: string) => void;
  resetPlayback: () => void;
}

export const usePlaybackStore = create<PlaybackStoreState>((set) => ({
  selectedClipId: null,
  activePlaybackSurface: "none",
  activePlaybackClipId: null,
  pendingPlayRequest: null,

  selectClip: (clipId) =>
    set((state) => {
      const nextActiveClipId =
        state.activePlaybackClipId === clipId ? state.activePlaybackClipId : null;
      // Passive slot selection never stops an already-running Main Ranking Preview (Decision 4 Option A).
      const nextSurface: PlaybackSurface =
        state.activePlaybackSurface === "main-preview"
          ? "main-preview"
          : nextActiveClipId !== null
            ? "clip-monitor"
            : "none";
      return {
        selectedClipId: clipId,
        activePlaybackSurface: nextSurface,
        // Stop playback in any previously selected slot when switching selection
        activePlaybackClipId: nextActiveClipId,
        // Plain slot selection never carries over or initiates pending playback
        pendingPlayRequest: null,
      };
    }),

  requestPlayForClip: (clipId, assetId) => {
    const requestId = ++nextPlayRequestSeq;
    set((state) => ({
      selectedClipId: clipId,
      // Explicitly requesting Play in Clip Monitor immediately yields Main Ranking Preview
      activePlaybackSurface: "clip-monitor",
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
      return {
        pendingPlayRequest: null,
        activePlaybackSurface:
          state.activePlaybackSurface === "clip-monitor" && state.activePlaybackClipId === null
            ? "none"
            : state.activePlaybackSurface,
      };
    }),

  setActivePlaybackClip: (clipId) =>
    set((state) => {
      if (clipId !== null) {
        return {
          activePlaybackSurface: "clip-monitor",
          activePlaybackClipId: clipId,
          selectedClipId: clipId,
          pendingPlayRequest:
            state.pendingPlayRequest?.clipId !== clipId ? null : state.pendingPlayRequest,
        };
      }
      return {
        activePlaybackSurface:
          state.activePlaybackSurface === "clip-monitor" ? "none" : state.activePlaybackSurface,
        activePlaybackClipId: null,
        selectedClipId: state.selectedClipId,
        pendingPlayRequest: null,
      };
    }),

  startMainPreviewPlayback: () =>
    set({
      // Starting Main Ranking Preview immediately stops any active or pending Clip Monitor stream
      activePlaybackSurface: "main-preview",
      activePlaybackClipId: null,
      pendingPlayRequest: null,
    }),

  stopMainPreviewPlayback: () =>
    set((state) =>
      state.activePlaybackSurface === "main-preview"
        ? { activePlaybackSurface: "none" }
        : state,
    ),

  clearPlaybackForClip: (clipId) =>
    set((state) => {
      const clearedActiveClip = state.activePlaybackClipId === clipId;
      const clearedPending = state.pendingPlayRequest?.clipId === clipId;
      const nextActiveClipId = clearedActiveClip ? null : state.activePlaybackClipId;
      const nextPending = clearedPending ? null : state.pendingPlayRequest;
      return {
        selectedClipId: state.selectedClipId === clipId ? null : state.selectedClipId,
        activePlaybackClipId: nextActiveClipId,
        pendingPlayRequest: nextPending,
        activePlaybackSurface:
          state.activePlaybackSurface === "clip-monitor" &&
          nextActiveClipId === null &&
          nextPending === null
            ? "none"
            : state.activePlaybackSurface,
      };
    }),

  resetPlayback: () =>
    set({
      selectedClipId: null,
      activePlaybackSurface: "none",
      activePlaybackClipId: null,
      pendingPlayRequest: null,
    }),
}));
