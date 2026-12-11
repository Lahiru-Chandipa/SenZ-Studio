import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInvoke, mockIsTauri } = vi.hoisted(() => ({
  mockInvoke: vi.fn(),
  mockIsTauri: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mockInvoke,
  isTauri: mockIsTauri,
}));

import { RankingClipCard } from "../../../src/features/video-ranking/RankingClipCard";
import { VideoRankingPage } from "../../../src/features/video-ranking/VideoRankingPage";
import {
  importLocalMediaFiles,
  listProjectMedia,
  pickAndValidateLocalMedia,
  probeLocalMedia,
  relinkMediaAsset,
  validateLocalMediaPaths,
} from "../../../src/lib/ipc/media";
import {
  formatDurationSecondsUs,
  formatProbedMetadataSummary,
  formatTimecodeUs,
  type LocalMediaImportOutcome,
  type MediaAsset,
  type PickLocalMediaResult,
  type ValidatedLocalMedia,
} from "../../../src/lib/schemas/media";
import type { ProjectDetails } from "../../../src/lib/schemas/project";
import { useProjectStore } from "../../../src/stores/projectStore";

const SAMPLE_VIDEO: ValidatedLocalMedia = {
  canonical_path: "/Users/test/Videos/storm-clip.mp4",
  display_name: "storm-clip.mp4",
  kind: "video",
  format: "mp4",
  extension: "mp4",
  file_size_bytes: 2_621_440,
  signature_verified: true,
  metadata: {
    kind: "video",
    format_name: "mov,mp4,m4a,3gp,3g2,mj2",
    file_size_bytes: 2_621_440,
    duration_us: 7_000_000,
    width: 1080,
    height: 1920,
    fps: { num: 30, den: 1 },
    video_codec: "h264",
    audio_codec: "aac",
    has_audio: true,
    audio_sample_rate: 48_000,
    audio_channels: 2,
    bit_rate: 2_995_000,
  },
};

const SAMPLE_IMAGE: ValidatedLocalMedia = {
  canonical_path: "/Users/test/Images/banner.png",
  display_name: "banner.png",
  kind: "image",
  format: "png",
  extension: "png",
  file_size_bytes: 120_000,
  signature_verified: true,
  metadata: {
    kind: "image",
    format_name: "png_pipe",
    file_size_bytes: 120_000,
    duration_us: null,
    width: 1920,
    height: 1080,
    fps: null,
    video_codec: "png",
    audio_codec: null,
    has_audio: false,
    audio_sample_rate: null,
    audio_channels: null,
    bit_rate: null,
  },
};

const SAMPLE_AUDIO: ValidatedLocalMedia = {
  canonical_path: "/Users/test/Audio/whoosh.wav",
  display_name: "whoosh.wav",
  kind: "audio",
  format: "wav",
  extension: "wav",
  file_size_bytes: 512_000,
  signature_verified: true,
  metadata: {
    kind: "audio",
    format_name: "wav",
    file_size_bytes: 512_000,
    duration_us: 2_500_000,
    width: null,
    height: null,
    fps: null,
    video_codec: null,
    audio_codec: "pcm_s16le",
    has_audio: true,
    audio_sample_rate: 48_000,
    audio_channels: 2,
    bit_rate: 1_536_000,
  },
};

const SAMPLE_PERSISTED_VIDEO: MediaAsset = {
  id: "asset-video-1",
  kind: "video",
  display_name: "storm-clip.mp4",
  storage_mode: "external",
  source_type: "local_file",
  source_url: null,
  source_provider: null,
  file_path: "/Users/test/Videos/storm-clip.mp4",
  file_size_bytes: 2_621_440,
  content_hash: "a".repeat(64),
  duration_us: 7_000_000,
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
  imported_at: "2026-12-11T12:00:00Z",
};

const SAMPLE_PROJECT_DETAILS: ProjectDetails = {
  summary: {
    id: "proj-media-1",
    name: "Weather Ranking",
    project_dir: "/tmp/senz-test/projects/weather-ranking",
    width: 1080,
    height: 1920,
    fps: { num: 30, den: 1 },
    duration_us: 0,
    preview_thumb_path: null,
    last_opened_at: "2026-12-11T12:00:00Z",
    created_at: "2026-12-11T11:00:00Z",
    updated_at: "2026-12-11T12:00:00Z",
  },
  config: {
    id: "proj-media-1",
    name: "Weather Ranking",
    width: 1080,
    height: 1920,
    fps: { num: 30, den: 1 },
    background_color: "#2B2A2A",
    settings_json: '{"schemaVersion":1}',
    created_at: "2026-12-11T11:00:00Z",
    updated_at: "2026-12-11T12:00:00Z",
  },
  ranking_config: {
    id: "rc-1",
    project_id: "proj-media-1",
    title_text: "Top 3 Storms",
    title_style_json: '{"schemaVersion":1}',
    video_height_percent: 80,
    background_color: "#2B2A2A",
    enable_caption: false,
    custom_playback_order: true,
    playback_mode: "manual",
    updated_at: "2026-12-11T12:00:00Z",
  },
  ranking_clips: [],
  media_assets: [],
  schema_version: 3,
};

describe("Local media import & FFprobe IPC contracts and UI integration", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockIsTauri.mockReset();
    mockIsTauri.mockReturnValue(true);
    useProjectStore.getState().reset();
  });

  it("validates pick_and_validate_local_media, validate_local_media_paths, and probe_local_media IPC contracts with Zod", async () => {
    const pickerResponse: PickLocalMediaResult = {
      cancelled: false,
      accepted: [SAMPLE_VIDEO],
      rejected: [],
    };
    mockInvoke
      .mockResolvedValueOnce(pickerResponse)
      .mockResolvedValueOnce({
        accepted: [SAMPLE_AUDIO],
        rejected: [],
      })
      .mockResolvedValueOnce(SAMPLE_IMAGE);

    const picked = await pickAndValidateLocalMedia({
      multiple: false,
      allowed_kinds: ["video", "image", "audio"],
    });
    expect(picked.cancelled).toBe(false);
    expect(picked.accepted[0]?.metadata?.duration_us).toBe(7_000_000);
    expect(picked.accepted[0]?.metadata?.fps).toEqual({ num: 30, den: 1 });
    expect(mockInvoke).toHaveBeenNthCalledWith(1, "pick_and_validate_local_media", {
      input: {
        multiple: false,
        allowed_kinds: ["video", "image", "audio"],
      },
    });

    const batch = await validateLocalMediaPaths(["/Users/test/Audio/whoosh.wav"], ["audio"]);
    expect(batch.accepted[0]?.metadata?.audio_sample_rate).toBe(48_000);
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "validate_local_media_paths", {
      input: {
        paths: ["/Users/test/Audio/whoosh.wav"],
        allowed_kinds: ["audio"],
      },
    });

    const probedImage = await probeLocalMedia("/Users/test/Images/banner.png");
    expect(probedImage.metadata?.width).toBe(1920);
    expect(probedImage.metadata?.duration_us).toBeNull();
    expect(mockInvoke).toHaveBeenNthCalledWith(3, "probe_local_media", {
      path: "/Users/test/Images/banner.png",
    });
  });

  it("formats integer microsecond durations and probed metadata summaries accurately", () => {
    expect(formatDurationSecondsUs(7_000_000)).toBe("7.0s");
    expect(formatDurationSecondsUs(2_540_000)).toBe("2.5s");
    expect(formatTimecodeUs(7_000_000)).toBe("0:07");
    expect(formatTimecodeUs(65_000_000)).toBe("1:05");

    expect(formatProbedMetadataSummary(SAMPLE_VIDEO)).toBe(
      "Video · MP4 · 1080×1920 · 7.0s · 30 fps · H264 · 2.5 MB",
    );
    expect(formatProbedMetadataSummary(SAMPLE_IMAGE)).toBe("Image · PNG · 1920×1080 · 117.2 KB");
    expect(formatProbedMetadataSummary(SAMPLE_AUDIO)).toBe(
      "Audio · WAV · 2.5s · PCM_S16LE · 48 kHz · 2ch · 500.0 KB",
    );
  });

  it("rejects empty paths client-side, malformed IPC responses, and surfaces BinaryNotFound errors", async () => {
    await expect(validateLocalMediaPaths([])).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(probeLocalMedia("   ")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(mockInvoke).not.toHaveBeenCalled();

    mockInvoke.mockResolvedValueOnce({ unexpected: true });
    await expect(pickAndValidateLocalMedia()).rejects.toMatchObject({
      code: "INVALID_IPC_RESPONSE",
    });

    mockInvoke.mockRejectedValueOnce({
      code: "BINARY_NOT_FOUND",
      message: "Local 'ffprobe' executable was not found.",
      retryable: false,
    });
    await expect(probeLocalMedia("/tmp/clip.mp4")).rejects.toMatchObject({
      code: "BINARY_NOT_FOUND",
      retryable: false,
    });

    mockIsTauri.mockReturnValue(false);
    await expect(pickAndValidateLocalMedia()).rejects.toMatchObject({
      code: "DESKTOP_RUNTIME_UNAVAILABLE",
    });
  });

  it("opens native file picker from Browse Files, displays FFprobe metadata, and updates End at & Clip Monitor", async () => {
    const user = userEvent.setup();
    let resolvePick!: (value: PickLocalMediaResult) => void;
    const pendingPick = new Promise<PickLocalMediaResult>((resolve) => {
      resolvePick = resolve;
    });
    mockInvoke.mockReturnValueOnce(pendingPick);

    render(<RankingClipCard rankNumber={1} defaultExpanded />);

    const browseButton = screen.getByRole("button", {
      name: "Browse local files for Video Rank 1",
    });
    // Without an active project, importLocalMedia first checks get_project_details (returns null), then picks locally
    mockInvoke.mockReset();
    mockInvoke.mockResolvedValueOnce(null).mockReturnValueOnce(pendingPick);

    await user.click(browseButton);

    await waitFor(() => expect(browseButton).toBeDisabled());
    expect(screen.getByText("Validating...")).toBeInTheDocument();

    resolvePick({
      cancelled: false,
      accepted: [SAMPLE_VIDEO],
      rejected: [],
    });

    const statusBox = await screen.findByRole("status", {
      name: "Selected local media for Video Rank 1",
    });
    expect(statusBox).toHaveTextContent("storm-clip.mp4");
    expect(statusBox).toHaveTextContent(/Temporary selection \(not saved\)/i);
    expect(statusBox).toHaveTextContent(
      "Video · MP4 · 1080×1920 · 7.0s · 30 fps · H264 · 2.5 MB",
    );

    // Real probed duration updates both End at readout and Clip Monitor timecode
    expect(screen.getByText("End at").parentElement).toHaveTextContent("7.0s");
    expect(screen.getByText("0:00 / 0:07")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Clear selected local media for Video Rank 1" }),
    );
    expect(screen.getByText("No clip loaded")).toBeInTheDocument();
    expect(screen.getByText("0:00 / 0:00")).toBeInTheDocument();
  });

  it("surfaces clear validation or FFprobe errors for corrupt/disguised files without pretending success", async () => {
    const user = userEvent.setup();
    mockInvoke
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        cancelled: false,
        accepted: [],
        rejected: [
          {
            display_name: "corrupt-video.mp4",
            code: "MEDIA_PROBE_FAILED",
            message: "ffprobe could not decode media file: Invalid data found when processing input",
          },
        ],
      } satisfies PickLocalMediaResult);

    render(<RankingClipCard rankNumber={1} defaultExpanded />);

    await user.click(
      screen.getByRole("button", { name: "Browse local files for Video Rank 1" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/ffprobe could not decode/i);
    expect(alert).toHaveTextContent("Code: MEDIA_PROBE_FAILED");
    expect(screen.getByText("No clip loaded")).toBeInTheDocument();
  });

  it("handles cancelled native file picker cleanly without error or clearing prior state", async () => {
    const user = userEvent.setup();
    mockInvoke
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        cancelled: false,
        accepted: [SAMPLE_AUDIO],
        rejected: [],
      } satisfies PickLocalMediaResult)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        cancelled: true,
        accepted: [],
        rejected: [],
      } satisfies PickLocalMediaResult);

    render(<RankingClipCard rankNumber={1} defaultExpanded />);

    const browseButton = screen.getByRole("button", {
      name: "Browse local files for Video Rank 1",
    });
    await user.click(browseButton);
    expect(
      await screen.findByRole("status", { name: "Selected local media for Video Rank 1" }),
    ).toHaveTextContent("whoosh.wav");

    await user.click(browseButton);
    await waitFor(() => expect(browseButton).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: "Selected local media for Video Rank 1" }),
    ).toHaveTextContent("whoosh.wav");
  });

  it("validates Stage 3 importLocalMediaFiles, listProjectMedia, and relinkMediaAsset IPC contracts", async () => {
    const outcome: LocalMediaImportOutcome = {
      cancelled: false,
      imported: [
        {
          asset: SAMPLE_PERSISTED_VIDEO,
          deduplicated: false,
          import_job_id: "job-1",
        },
      ],
      rejected: [],
    };
    mockInvoke
      .mockResolvedValueOnce(outcome)
      .mockResolvedValueOnce([SAMPLE_PERSISTED_VIDEO])
      .mockResolvedValueOnce(SAMPLE_PERSISTED_VIDEO);

    const res = await importLocalMediaFiles({ multiple: false, allowed_kinds: ["video"] });
    expect(res.imported[0]?.asset.content_hash).toHaveLength(64);
    expect(mockInvoke).toHaveBeenNthCalledWith(1, "import_local_media_files", {
      input: { multiple: false, allowed_kinds: ["video"] },
    });

    const list = await listProjectMedia();
    expect(list).toHaveLength(1);
    expect(mockInvoke).toHaveBeenNthCalledWith(2, "list_project_media", {});

    const relinked = await relinkMediaAsset("asset-video-1", "/Users/test/Videos/storm-clip.mp4");
    expect(relinked?.is_missing).toBe(false);
    expect(mockInvoke).toHaveBeenNthCalledWith(3, "relink_media_asset", {
      input: {
        asset_id: "asset-video-1",
        candidate_path: "/Users/test/Videos/storm-clip.mp4",
      },
    });
  });

  it("persists local imports in an active project, shows duplicate reuse, and relinks missing external media", async () => {
    const user = userEvent.setup();
    const missingAsset: MediaAsset = {
      ...SAMPLE_PERSISTED_VIDEO,
      id: "asset-missing-1",
      display_name: "moved-clip.mp4",
      is_missing: true,
    };
    const relinkedAsset: MediaAsset = {
      ...missingAsset,
      display_name: "moved-clip-found.mp4",
      is_missing: false,
    };

    useProjectStore.setState({
      activeProject: {
        ...SAMPLE_PROJECT_DETAILS,
        media_assets: [missingAsset],
      },
    });

    // 1. First relink fails with SHA-256 mismatch; second relink succeeds
    mockInvoke
      .mockRejectedValueOnce({
        code: "CONTENT_HASH_MISMATCH",
        message: "Selected file does not match original SHA-256 hash.",
        retryable: false,
      })
      .mockResolvedValueOnce(relinkedAsset)
      // 2. Browse Files in active project imports & deduplicates
      .mockResolvedValueOnce({
        cancelled: false,
        imported: [
          {
            asset: SAMPLE_PERSISTED_VIDEO,
            deduplicated: true,
            import_job_id: "job-dup-1",
          },
        ],
        rejected: [],
      } satisfies LocalMediaImportOutcome);

    render(<VideoRankingPage />);

    // Persisted missing asset is restored in Project Media strip
    expect(screen.getByText("moved-clip.mp4")).toBeInTheDocument();
    expect(screen.getByText("Missing File")).toBeInTheDocument();

    // First Relink attempt -> surfaces CONTENT_HASH_MISMATCH cleanly
    await user.click(screen.getByRole("button", { name: "Relink" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Code: CONTENT_HASH_MISMATCH");

    // Second Relink attempt -> succeeds and removes Missing File badge
    await user.click(screen.getByRole("button", { name: "Relink" }));
    expect(await screen.findByText(/Relinked "moved-clip-found.mp4"/)).toBeInTheDocument();
    expect(screen.queryByText("Missing File")).not.toBeInTheDocument();

    // Clicking Import Media in active project invokes import_local_media_files and shows duplicate reuse confirmation
    await user.click(screen.getByRole("button", { name: "Import Media" }));
    expect(
      await screen.findByText(
        '"storm-clip.mp4" is already in "Weather Ranking" — reused existing Project Media asset.',
      ),
    ).toBeInTheDocument();
  });

  it("shows empty Project Media when opening a project, saves new imports, preserves unsaved title edits, and surfaces DB errors", async () => {
    const user = userEvent.setup();

    useProjectStore.setState({
      activeProject: {
        ...SAMPLE_PROJECT_DETAILS,
        media_assets: [],
      },
    });

    mockInvoke
      .mockResolvedValueOnce({
        cancelled: false,
        imported: [
          {
            asset: SAMPLE_PERSISTED_VIDEO,
            deduplicated: false,
            import_job_id: "job-save-1",
          },
        ],
        rejected: [],
      } satisfies LocalMediaImportOutcome)
      .mockRejectedValueOnce({
        code: "DB_QUERY_FAILED",
        message: "SQLite disk I/O error during commit.",
        retryable: false,
      });

    render(<VideoRankingPage />);

    // Compact collapsible Project Media starts collapsed when healthy; clicking expands it
    const toggleBtn = screen.getByRole("button", { name: "Toggle Project Media" });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/No media saved to/i)).toBeInTheDocument();

    // User types an unsaved ranking title before importing media
    const titleInput = screen.getByRole("textbox", { name: "Video Ranking Title" });
    await user.clear(titleInput);
    await user.type(titleInput, "Unsaved Working Title");

    // Import succeeds via Import Media -> saved confirmation notice + asset appears in Project Media + unsaved title stays intact!
    await user.click(screen.getByRole("button", { name: "Import Media" }));
    expect(
      await screen.findByText('Saved "storm-clip.mp4" to "Weather Ranking" (Project Media).'),
    ).toBeInTheDocument();
    const projectMediaSection = screen.getByRole("region", { name: "Project Media Assets" });
    expect(within(projectMediaSection).getByText("1")).toBeInTheDocument();
    expect(within(projectMediaSection).getByText("storm-clip.mp4")).toBeInTheDocument();
    expect(titleInput).toHaveValue("Unsaved Working Title");

    // Next import hits DB error -> error alert is visible and does not falsely claim success
    await user.click(screen.getByRole("button", { name: "Import Media" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("SQLite disk I/O error during commit.");
    expect(alert).toHaveTextContent("Code: DB_QUERY_FAILED");
  });
});
