import { useSyncExternalStore } from "react";

/**
 * Instance-scoped external clock for high-frequency Main Ranking Preview playhead updates.
 *
 * Isolates requestAnimationFrame / HTMLMediaElement `timeupdate` playhead ticks from the
 * parent `RankingPreviewPanel` and `RankingPreviewStage` React trees so only subscribed
 * transport leaf components re-render during smooth playback.
 */
export interface PreviewPlaybackClock {
  /** Returns the current playhead timestamp in non-negative integer microseconds. */
  getTimeUs: () => number;
  /** Updates the current playhead timestamp and notifies subscribers only when the value changes. */
  setTimeUs: (nextUs: number) => void;
  /** Subscribes a listener invoked synchronously whenever `timeUs` changes; returns unsubscribe. */
  subscribe: (listener: () => void) => () => void;
  /** Removes all active listeners during player unmount cleanup. */
  clear: () => void;
}

export function createPreviewPlaybackClock(initialTimeUs = 0): PreviewPlaybackClock {
  let currentTimeUs = Math.max(0, Math.round(initialTimeUs));
  const listeners = new Set<() => void>();

  return {
    getTimeUs: () => currentTimeUs,
    setTimeUs: (nextUs: number) => {
      const clamped = Math.max(0, Math.round(nextUs));
      if (clamped === currentTimeUs) {
        return;
      }
      currentTimeUs = clamped;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => {
      listeners.clear();
    },
  };
}

/**
 * Subscribes a leaf component (such as `PreviewTransportOverlay`) to high-frequency
 * integer-microsecond playback clock updates via React 19 `useSyncExternalStore`.
 */
export function usePreviewPlaybackTimeUs(clock: PreviewPlaybackClock): number {
  return useSyncExternalStore(clock.subscribe, clock.getTimeUs, clock.getTimeUs);
}
