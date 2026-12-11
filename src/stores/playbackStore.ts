import { create } from "zustand";

export interface PlaybackStoreState {
  /** Currently selected ranking slot driving the active Clip Monitor. */
  selectedClipId: string | null;
  /** Ranking slot currently playing audio/video (enforces single active decoder/audio stream). */
  activePlaybackClipId: string | null;

  selectClip: (clipId: string | null) => void;
  setActivePlaybackClip: (clipId: string | null) => void;
  clearPlaybackForClip: (clipId: string) => void;
  resetPlayback: () => void;
}

export const usePlaybackStore = create<PlaybackStoreState>((set) => ({
  selectedClipId: null,
  activePlaybackClipId: null,

  selectClip: (clipId) =>
    set((state) => ({
      selectedClipId: clipId,
      // Stop playback in any previously selected slot when switching selection
      activePlaybackClipId:
        state.activePlaybackClipId === clipId ? state.activePlaybackClipId : null,
    })),

  setActivePlaybackClip: (clipId) =>
    set((state) => ({
      activePlaybackClipId: clipId,
      selectedClipId: clipId ?? state.selectedClipId,
    })),

  clearPlaybackForClip: (clipId) =>
    set((state) => ({
      selectedClipId: state.selectedClipId === clipId ? null : state.selectedClipId,
      activePlaybackClipId:
        state.activePlaybackClipId === clipId ? null : state.activePlaybackClipId,
    })),

  resetPlayback: () =>
    set({
      selectedClipId: null,
      activePlaybackClipId: null,
    }),
}));
