import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInvoke, mockIsTauri } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockIsTauri: vi.fn(() => true),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mockInvoke,
  isTauri: mockIsTauri,
}));

import {
  resolveProjectMediaPlaybackSource,
  resolveTemporaryDraftPlaybackSource,
  revokeTemporaryPlaybackGrants,
} from "../../../src/lib/ipc/playback";
import { ImportLocalMediaInputSchema } from "../../../src/lib/schemas/media";
import { MediaPlaybackSourceSchema } from "../../../src/lib/schemas/playback";
import { ImportAndAssignSlotInputSchema } from "../../../src/lib/schemas/ranking";
import { useDraftRankingStore } from "../../../src/stores/draftRankingStore";

const VALID_GRANT_ID = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const VALID_URL = `senzmedia://localhost/${VALID_GRANT_ID}`;

describe("Milestone 3 Stage 1: Secure Local Media Playback IPC & Schemas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsTauri.mockReturnValue(true);
  });

  it("validates opaque senzmedia://localhost/<64-hex> playback sources and rejects raw filesystem paths", () => {
    const validReady = MediaPlaybackSourceSchema.safeParse({
      status: "ready",
      url: VALID_URL,
      grant_id: VALID_GRANT_ID,
      scope: "project",
      kind: "video",
      format: "mp4",
      mime_type: "video/mp4",
      file_size_bytes: 2_400_000,
      native_preview_support: "supported",
      unsupported_reason: null,
      error_code: null,
      error_message: null,
    });
    expect(validReady.success).toBe(true);

    const validUnsupportedMkv = MediaPlaybackSourceSchema.safeParse({
      status: "unsupported_preview",
      url: null,
      grant_id: null,
      scope: "project",
      kind: "video",
      format: "mkv",
      mime_type: "video/x-matroska",
      file_size_bytes: 1_200_000,
      native_preview_support: "unsupported",
      unsupported_reason: "MKV containers cannot be previewed natively in macOS WKWebView.",
      error_code: "PREVIEW_FORMAT_UNSUPPORTED",
      error_message: "MKV containers cannot be previewed natively in macOS WKWebView.",
    });
    expect(validUnsupportedMkv.success).toBe(true);

    // Reject raw file paths, asset:// URLs, path traversal, and malformed tokens
    const forbiddenUrls = [
      "file:///Users/demo/Movies/clip.mp4",
      "asset://localhost/%2FUsers%2Fdemo%2Fclip.mp4",
      "senzmedia://localhost/../etc/passwd",
      "senzmedia://evilhost/" + VALID_GRANT_ID,
      "senzmedia://localhost/not-hex-token",
    ];

    for (const url of forbiddenUrls) {
      const result = MediaPlaybackSourceSchema.safeParse({
        status: "ready",
        url,
        grant_id: VALID_GRANT_ID,
        scope: "project",
        kind: "video",
        format: "mp4",
        mime_type: "video/mp4",
        file_size_bytes: 100,
        native_preview_support: "supported",
        unsupported_reason: null,
        error_code: null,
        error_message: null,
      });
      expect(result.success).toBe(false);
    }

    // Ready status without URL must fail validation
    const readyWithoutUrl = MediaPlaybackSourceSchema.safeParse({
      status: "ready",
      url: null,
      grant_id: null,
      scope: "project",
      kind: "video",
      format: "mp4",
      mime_type: "video/mp4",
      file_size_bytes: 100,
      native_preview_support: "supported",
      unsupported_reason: null,
      error_code: null,
      error_message: null,
    });
    expect(readyWithoutUrl.success).toBe(false);
  });

  it("invokes resolve_media_playback_source for persisted project assets and temporary drafts", async () => {
    mockInvoke.mockResolvedValueOnce({
      status: "ready",
      url: VALID_URL,
      grant_id: VALID_GRANT_ID,
      scope: "project",
      kind: "video",
      format: "mov",
      mime_type: "video/quicktime",
      file_size_bytes: 4_096_000,
      native_preview_support: "supported",
      unsupported_reason: null,
      error_code: null,
      error_message: null,
    });

    const projectSource = await resolveProjectMediaPlaybackSource("asset-123");
    expect(projectSource.status).toBe("ready");
    expect(projectSource.url).toBe(VALID_URL);
    expect(mockInvoke).toHaveBeenCalledWith("resolve_media_playback_source", {
      input: { scope: "project", asset_id: "asset-123" },
    });

    mockInvoke.mockResolvedValueOnce({
      status: "missing",
      url: null,
      grant_id: null,
      scope: "temporary_draft",
      kind: "video",
      format: "mp4",
      mime_type: "video/mp4",
      file_size_bytes: 1024,
      native_preview_support: "supported",
      unsupported_reason: null,
      error_code: "FILE_NOT_FOUND",
      error_message: "Selected temporary media file was moved or deleted from disk.",
    });

    const draftSource = await resolveTemporaryDraftPlaybackSource("/tmp/validated-clip.mp4");
    expect(draftSource.status).toBe("missing");
    expect(draftSource.url).toBeNull();
    expect(mockInvoke).toHaveBeenCalledWith("resolve_media_playback_source", {
      input: { scope: "temporary_draft", canonical_path: "/tmp/validated-clip.mp4" },
    });
  });

  it("rejects empty IDs/paths client-side before calling Tauri invoke", async () => {
    await expect(resolveProjectMediaPlaybackSource("   ")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(resolveTemporaryDraftPlaybackSource("")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it("revokes temporary playback grants explicitly and when resetting temporary draft store", async () => {
    mockInvoke.mockResolvedValue(2);

    const revoked = await revokeTemporaryPlaybackGrants();
    expect(revoked).toBe(2);
    expect(mockInvoke).toHaveBeenCalledWith("revoke_temporary_playback_grants");

    mockInvoke.mockClear();
    mockInvoke.mockResolvedValue(1);
    useDraftRankingStore.getState().registerValidatedMedia({
      canonical_path: "/tmp/temp-clip.mp4",
      display_name: "temp-clip.mp4",
      kind: "video",
      format: "mp4",
      extension: "mp4",
      file_size_bytes: 1024,
      signature_verified: true,
      metadata: null,
    });
    useDraftRankingStore.getState().resetDraft();
    expect(mockInvoke).toHaveBeenCalledWith("revoke_temporary_playback_grants");
    expect(useDraftRankingStore.getState().mediaAssets).toHaveLength(0);
  });

  it("strips any arbitrary path fields from Finder-only import and slot-assignment IPC schemas", () => {
    const parsedImport = ImportLocalMediaInputSchema.parse({
      multiple: true,
      allowed_kinds: ["video"],
      paths: ["/Users/victim/Movies/private.mp4"],
    });
    expect("paths" in parsedImport).toBe(false);

    const parsedSlotImport = ImportAndAssignSlotInputSchema.parse({
      clip_id: "clip-1",
      allowed_kinds: ["video"],
      candidate_path: "/Users/victim/Movies/private.mp4",
    });
    expect("candidate_path" in parsedSlotImport).toBe(false);
  });
});
