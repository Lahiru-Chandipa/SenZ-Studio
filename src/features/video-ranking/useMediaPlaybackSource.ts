import { useCallback, useEffect, useRef, useState } from "react";
import { isTauriRuntime, normalizeIpcError } from "../../lib/ipc/client";
import {
  resolveProjectMediaPlaybackSource,
  resolveTemporaryDraftPlaybackSource,
} from "../../lib/ipc/playback";
import type { MediaAsset } from "../../lib/schemas/media";
import type { MediaPlaybackSource } from "../../lib/schemas/playback";

export type ResolvedPlaybackStateKind =
  | "idle"
  | "loading"
  | "ready"
  | "missing"
  | "replaced"
  | "unsupported_preview"
  | "unavailable"
  | "error";

export interface MediaPlaybackResolution {
  status: ResolvedPlaybackStateKind;
  source: MediaPlaybackSource | null;
  errorCode: string | null;
  errorMessage: string | null;
  retry: () => void;
}

interface UseMediaPlaybackSourceOptions {
  asset: MediaAsset | null;
  isTemporarySession: boolean;
  /** Active project ID (null in project-less temporary draft mode). Forces re-resolution on draft promotion or project switch. */
  projectId: string | null;
  /** Only resolve when this slot's Clip Monitor is active/selected. */
  enabled: boolean;
}

interface InternalResolutionState {
  status: ResolvedPlaybackStateKind;
  source: MediaPlaybackSource | null;
  errorCode: string | null;
  errorMessage: string | null;
}

const IDLE_STATE: InternalResolutionState = {
  status: "idle",
  source: null,
  errorCode: null,
  errorMessage: null,
};

/**
 * Resolves a Rust-issued opaque `senzmedia://localhost/<grant_id>` playback descriptor
 * for a single ranking slot's media asset.
 *
 * Security & lifecycle invariants:
 * - Never constructs playback URLs manually on the frontend.
 * - Discards stale responses when selection, asset, project scope, or mount state changes.
 * - Cleanly reports missing, replaced, unsupported-preview (e.g. MKV), and revoked-grant states.
 */
export function useMediaPlaybackSource({
  asset,
  isTemporarySession,
  projectId,
  enabled,
}: UseMediaPlaybackSourceOptions): MediaPlaybackResolution {
  const [state, setState] = useState<InternalResolutionState>(IDLE_STATE);
  const [retryNonce, setRetryNonce] = useState(0);
  const requestSeqRef = useRef(0);

  const retry = useCallback(() => {
    setRetryNonce((prev) => prev + 1);
  }, []);

  const assetId = asset?.id ?? null;
  const assetPath = asset?.file_path ?? null;
  const assetName = asset?.display_name ?? null;
  const assetMissing = asset?.is_missing ?? false;

  useEffect(() => {
    const seq = ++requestSeqRef.current;

    if (!enabled || !assetId || !assetPath) {
      setState(IDLE_STATE);
      return;
    }

    if (assetMissing) {
      setState({
        status: "missing",
        source: null,
        errorCode: "FILE_NOT_FOUND",
        errorMessage: `'${assetName ?? "Media file"}' is missing from disk. Relink the file to restore playback.`,
      });
      return;
    }

    if (!isTauriRuntime()) {
      setState({
        status: "unavailable",
        source: null,
        errorCode: "DESKTOP_RUNTIME_UNAVAILABLE",
        errorMessage: "Local media playback requires the SenZ Studio macOS desktop runtime.",
      });
      return;
    }

    let cancelled = false;
    setState({
      status: "loading",
      source: null,
      errorCode: null,
      errorMessage: null,
    });

    const resolvePromise = isTemporarySession
      ? resolveTemporaryDraftPlaybackSource(assetPath)
      : resolveProjectMediaPlaybackSource(assetId);

    void resolvePromise
      .then((resolved) => {
        if (cancelled || requestSeqRef.current !== seq) {
          return;
        }
        setState({
          status: resolved.status,
          source: resolved,
          errorCode: resolved.error_code,
          errorMessage: resolved.error_message ?? resolved.unsupported_reason,
        });
      })
      .catch((err: unknown) => {
        if (cancelled || requestSeqRef.current !== seq) {
          return;
        }
        const normalized = normalizeIpcError(err);
        if (normalized.code === "FILE_NOT_FOUND") {
          setState({
            status: "missing",
            source: null,
            errorCode: normalized.code,
            errorMessage: normalized.message,
          });
          return;
        }
        setState({
          status: "error",
          source: null,
          errorCode: normalized.code,
          errorMessage: normalized.message,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [assetId, assetMissing, assetName, assetPath, enabled, isTemporarySession, projectId, retryNonce]);

  return {
    ...state,
    retry,
  };
}
