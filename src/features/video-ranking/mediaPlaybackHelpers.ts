import { DEFAULT_IMAGE_DURATION_US } from "../../lib/composition/rankingPreviewSequence";

export { DEFAULT_IMAGE_DURATION_US };

export interface MediaRuntimeError {
  kind: "unsupported" | "error";
  title: string;
  message: string;
}

export function classifyHtmlMediaError(
  mediaError: MediaError | null,
  format: string | undefined,
): MediaRuntimeError {
  const code = mediaError?.code ?? 0;
  if (code === 4) {
    if (format === "webm" || format === "mkv") {
      return {
        kind: "unsupported",
        title: "Preview Format Unsupported",
        message:
          "macOS WKWebView cannot natively decode this container or codec. Media metadata is saved and local FFmpeg export remains supported.",
      };
    }
    return {
      kind: "error",
      title: "Unable to Load Media",
      message:
        "Playback source could not be loaded (unsupported codec, missing file, or expired playback grant). Click Retry to reload.",
    };
  }
  if (code === 2) {
    return {
      kind: "error",
      title: "Stream Interrupted",
      message:
        "Local playback stream was interrupted or its authorization was revoked. Click Retry to reload.",
    };
  }
  if (code === 3) {
    return {
      kind: "error",
      title: "Decode Error",
      message:
        "macOS WKWebView encountered a decode error for this stream. Metadata remains saved for local FFmpeg export.",
    };
  }
  if (code === 1) {
    return {
      kind: "error",
      title: "Playback Aborted",
      message: "Media loading was interrupted before completion. Click Retry to reload.",
    };
  }
  return {
    kind: "error",
    title: "Playback Error",
    message: "An unexpected playback error occurred. Click Retry to reload.",
  };
}

export function clampPreviewVolume(volumePercent: number): number {
  if (!Number.isFinite(volumePercent)) {
    return 1;
  }
  return Math.max(0, Math.min(1, volumePercent / 100));
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  return "name" in err && (err as { name?: unknown }).name === "AbortError";
}

export function hasFutureMediaData(el: HTMLMediaElement | null): boolean {
  if (!el) {
    return false;
  }
  const haveFutureData =
    typeof HTMLMediaElement !== "undefined" && typeof HTMLMediaElement.HAVE_FUTURE_DATA === "number"
      ? HTMLMediaElement.HAVE_FUTURE_DATA
      : 3;
  return el.readyState >= haveFutureData;
}

/**
 * Deterministically stops playback and detaches the active decoder/buffer from an HTMLMediaElement.
 */
export function cleanupHtmlMediaElement(el: HTMLMediaElement | null): void {
  if (!el) {
    return;
  }
  try {
    if (typeof el.pause === "function") {
      el.pause();
    }
    el.removeAttribute("src");
    if (typeof el.load === "function") {
      el.load();
    }
  } catch {
    // Safe cleanup guard for teardown or test environments without full media stubs.
  }
}
