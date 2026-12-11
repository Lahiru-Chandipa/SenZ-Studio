# Implementation Roadmap — SenZ Studio

**Strategy:** Incremental vertical slices. Every milestone produces a runnable, testable macOS desktop build moving steadily toward the complete 9-step ranking-video workflow.

---

## Milestone 0: Documentation Foundation & Architecture Alignment *(Current — Completed)*
- Establish product requirements, hybrid storage architecture, `rusqlite` (`bundled`) runtime design, shared composition/SVG overlay model, local FFmpeg development strategy, pre-packaging licensing gate, dark design system, testing strategy, and Antigravity rules.
- **Exit Criteria:** All 14 foundational documents created, updated, and cross-checked with zero contradictions.

---

## Milestone 1: App Shell, Toolchain & Hybrid Project Hub *(Completed)*
**Goal:** Runnable Tauri 2 + React + Vite + Tailwind + Rust + Hybrid SQLite skeleton with Project creation, opening, closing, and backups.

### Step 1: Initial Application Scaffolding *(Completed)*
- Initialized `pnpm` + Vite (`8.4.2`) + React (`19.3.1`) + TypeScript (`7.0.2` strict) + Tailwind CSS (`4.3.5` with `src/styles/tokens.css` dark NLE tokens).
- Initialized Tauri 2 (`src-tauri/`, `tauri 2.13.0`, `tauri-plugin-log 2`) with `com.senzstudio.app` bundle identifier, strict CSP, scoped `capabilities/default.json`, and minimal temporary desktop verification screen.
- Verified Vite startup, `pnpm typecheck`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and live macOS window launch via `pnpm tauri dev`.

### Step 2: Main Application Shell, Reference-Aligned Navigation & Dual Clip Import UI *(Completed)*
- Installed `lucide-react` (`1.89.0`) and updated `src/styles/tokens.css` to the deep midnight creative-editor theme (`#080B14`, `#0D111D`, `#131826`, `#3B5BFF` primary accents).
- Built reusable UI primitives (`src/components/ui/`: `Button`, `Badge`, `Card`, `PageHeader`, `ToggleSwitch`, `SliderBar`).
- Implemented data-driven navigation (`src/app/navigation.ts`, `useAppNavigation.ts` with hash sync), collapsible persistent left sidebar (`216px`/`64px`), reference-aligned Home `Creative Tools` 3-column dashboard with category pills and offline CSS/SVG artwork, dedicated Coming Soon pages, and the continuous Video Ranking editor workspace (`RankingTitleSection`, `GeneralSettingsSection`, `PlaybackOrderSection`, collapsible `RankingClipCard` with dual URL + Local File `ClipImportSection` + pure client-side URL capability recognition, 6 underline tabs & trimming timeline, dashed `Add More Video`, `Save as Draft` / `Generate Video Ranking`, and fixed right-side `Preview` panel).

- Implemented unified `tests/` infrastructure: Vitest (`5.1.2`) + React Testing Library + v8 coverage (`tests/unit/frontend/`), Cargo `[[test]]` backend unit & integration suites (`tests/unit/backend/`, `tests/integration/{database,media-import,rendering}/`), tiny synthetic fixtures (`tests/fixtures/`), E2E readiness notes (`tests/e2e/workflows/`), and manual QA / URL import test specifications (`tests/manual/`).

### Step 3: SQLite Database Foundation *(Completed)*
- Added `rusqlite` (`0.32.1`, `bundled` + `backup`), `thiserror`, `tokio`, `uuid`, and `chrono` to `src-tauri/Cargo.toml`.
- Implemented structured `AppError` (`src-tauri/src/error.rs`) with `rusqlite::Error` mapping (`DbBusy`, `AssetInUse`, `DbConstraintViolation`, `DbCorrupt`, `UnsupportedSchemaVersion`, `DbClosed`, `BackupFailed`).
- Implemented shared SQLite runtime (`src-tauri/src/db/connection.rs`, `migrations.rs`) enforcing `PRAGMA foreign_keys = ON`, `WAL`, `NORMAL`, `busy_timeout = 5000`, `BEGIN IMMEDIATE` transactions, `wal_checkpoint(TRUNCATE)` on close, online backup & restore (`rusqlite::backup::Backup`), and automatic pre-migration backup on upgrades.
- Implemented non-blocking (`tokio::task::spawn_blocking`) `GlobalDb` (`app.db` + `migrations/global/0001_global_init.sql`), `ProjectDb` (`<ProjectDir>/project.db` + `migrations/project/0001_project_init.sql` including `ranking_configs`, `ranking_clips`, `media_assets`, `import_jobs`, `tracks`, `timeline_items`, `transitions`, `export_jobs`), typed repositories (`global_repo.rs`, `project_repo.rs`), and `DatabaseManager` wired into Tauri app state with clean exit shutdown.
- Verified with 14 Rust unit & SQLite integration tests covering init, migrations, repeated open, commit/rollback, FK restrict/cascade, close/reopen persistence, backup/restore, concurrent async access, and invalid/corrupt path handling.

### Step 4: Typed IPC Contracts, Zod/Zustand & Project Hub Integration *(Completed)*
- Installed `zod` (`4.6.7`) and `zustand` (`5.1.0`) for strict runtime IPC validation and selector-driven React state management.
- Implemented Rust `ProjectService` (`src-tauri/src/services/project_service.rs`) enforcing project name/slug/canvas validation, duplicate-directory/registry overwrite protection, managed `<Application Support>/com.senzstudio.app/projects/<slug>/` provisioning (never exposing arbitrary filesystem paths over IPC), and atomic `project_config` + `ranking_configs` + `project.json` draft saves.
- Implemented thin `#[tauri::command]` handlers (`src-tauri/src/commands/project.rs`) for `create_project`, `list_projects`, `open_project`, `close_project`, `get_project_details`, and `save_project_draft`, registered in `src-tauri/src/lib.rs` with clean exit shutdown.
- Built typed frontend IPC layer (`src/lib/schemas/project.ts`, `src/lib/ipc/client.ts`, `src/lib/ipc/projects.ts`) and Zustand `useProjectStore` (`src/stores/projectStore.ts`).
- Wired the `Library` sidebar route (`src/features/projects/LibraryPage.tsx`, `CreateProjectForm.tsx`) and Video Ranking workspace (`RecentlyCreatedDrawer.tsx`, controlled `RankingTitleSection`, `GeneralSettingsSection`, `PlaybackOrderSection`, and `Save as Draft` / `Close` controls) with loading, empty, error, retry, and success feedback states while preserving full screenshot fidelity.
- Verified with Rust `backend_unit` + `database_integration` `ProjectService` tests and frontend `projectIpc` + `projectHub` tests. *(Note: provisional macOS 13+ compatibility verification and scoped `dialog`/`fs` Tauri plugins carry directly into Milestone 2 Media Import.)*

---

## Milestone 2: Dual Media Import (Provider-Based URL + Local Files), Local FFprobe & Caching
**Goal:** Implement both primary media-import workflows—provider-based URL import and local-file import—with strict security, rights compliance, FFprobe probing, and local caching.
- Implement distribution-independent `BinaryResolver` in Rust to locate and validate locally installed `ffmpeg` and `ffprobe` executables (plus settings override; no bundled FFmpeg binaries yet).
- Implement modular Rust `media::import` subsystem:
  - `MediaImportService`, `ProviderRegistry`, `MediaSourceAdapter` trait + capability declarations, `DirectMediaUrlAdapter` (accessible HTTPS direct media URLs), platform recognition/policy adapters (honestly reporting unsupported/auth-required platforms without `yt-dlp` or circumvention), `MediaMetadataService`, `MediaDownloadManager`, `ImportJob`, and `ImportResult`.
  - Enforce HTTPS, redirect validation, DNS/IP SSRF blocking, size limits, timeouts, MIME + magic-byte signature validation, sanitized `<ProjectDir>/assets/imported/` storage, `.part` atomic rename, and cancellation cleanup.
- Implement `media_import_files` (external local paths, partial SHA-256 fingerprint, never duplicating large user files) and `media_import_url` / `media_cancel_import` commands persisting `import_jobs` and `media_assets` in `project.db`.
- Background Rust workers for thumbnail generation and audio waveform peak extraction into `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`.
- Wire Video Ranking's `ClipImportSection` (URL input, live `ImportJob` progress & cancel, unsupported/auth guidance, local file picker) and **Media Bin UI** with missing-media detection & Finder relink flow.
- **Exit Criteria:** Users can import both direct HTTPS media URLs (with SSRF/size/signature checks and cancellation) and local `.mp4`/`.png`/`.mp3` files with accurate `ffprobe` metadata, thumbnails, waveforms, and clear messaging for unsupported platforms.

---

## Milestone 3: Multi-Track Timeline, Shared Composition Core & Clip Editing
**Goal:** Arrange, trim, split, and organize clips on a timeline backed by the canonical shared composition model and Undo/Redo.
- Implement integer microsecond (`i64`) timebase utilities (`src/lib/time/` and Rust `domain/time`) and rational FPS frame snapping.
- Define canonical shared composition data structures (`src/lib/composition/` mirrored in Rust `src-tauri/src/domain/composition`) for tracks, transforms, animations, and transitions.
- Build Zustand `timelineStore` + reversible Command history (`Cmd+Z` / `Cmd+Shift+Z`) + transactional `timeline_apply_commands` persistence into `project.db`.
- Build **Timeline UI**: ruler, zoom, playhead scrubbing, drag-from-Media-Bin, move across time/tracks, edge trim with duration tooltip, split at playhead (`S` / `Cmd+B`), delete, and magnetic snap lines.
- **Exit Criteria:** User can build a multi-track timeline, trim/split/reorder clips, undo/redo, close/reopen the project, and recover identical timeline state.

---

## Milestone 4: Real-Time Preview Compositor & Audio Mixing
**Goal:** Watch and scrub the assembled timeline using the shared composition evaluator with synchronized video, images, and multi-track audio.
- Implement deterministic `evaluateCompositionAt(timeline, t)` engine consuming canonical composition definitions.
- Build **Preview Canvas**: aspect-locked viewport (`9:16` / `16:9` / `1:1`), hardware `<video>` playback + image rendering via scoped `asset://` URLs, transform support (`fit/cover/fill`, `scale`, `x/y`, `opacity`).
- Build Web Audio API mixer for timeline audio tracks + video clip audio (volume gain, fade-in/out, mute/solo).
- Transport controls (`Space` play/pause, frame step `Left`/`Right`, timecode display) + optional local proxy generation for heavy 4K/HEVC clips.
- **Exit Criteria:** Timeline plays smoothly with synchronized visuals and mixed BGM/SFX audio.

---

## Milestone 5: Ranking System, SVG Overlay Architecture & Parity Spike
**Goal:** First-class ranking-video workflow with shared SVG overlay definitions and empirically tested preview-to-export rasterization.
- Build **Ranking Tools** (Left Dock tab + `+ Add Rank` timeline action): auto-numbering (`10 -> 1` or `1 -> 10`), rank badge presets (Top-Left Pill, Center Impact Card, Bottom-Third Bar), title/subtitle fields.
- Implement **SVG Overlay Representation**: canonical SVG template generator driven by `properties_json` for preview rendering, plus **Rust SVG-to-transparent-RGBA rasterizer prototype** (`resvg`/`usvg` or evaluated alternative).
- Execute **Preview vs. Export Parity & Throughput Spike**: benchmark frame rasterization speed, test font resolution/kerning/alpha edges against WebView SVG preview, and fix layout discrepancies before Milestone 6.
- Build **Inspector** controls for ranking/text styling and implement entrance/exit **Animations** (Fade, Slide, Pop, Bounce) and between-clip **Transitions** (`crossfade`, `slide_left`, `slide_right`, `wipe`, `dip_black`).
- **Exit Criteria:** User can construct a complete animated Top-N ranking sequence in preview, and automated visual-diff tests validate SVG rasterization accuracy and frame throughput.

---

## Milestone 6: Local FFmpeg Export Pipeline & Pre-Packaging Gate (v1 Complete)
**Goal:** Deterministic, high-quality local `.mp4` export completing the full 9-step v1 product workflow.
- Implement distribution-independent Rust `RenderPlan` compiler and FFmpeg `-filter_complex` pipeline combining video/audio trims, canvas scaling/padding, transitions, audio mixing/fades, and rasterized transparent SVG overlay frames.
- Stream `-progress pipe:1` events to **Export Modal** (`High`, `Balanced`, `Draft` presets, progress bar, ETA, Cancel, Reveal in Finder).
- End-to-end QA across `9:16`, `16:9`, and `1:1` ranking videos with BGM + SFX + overlays.
- **Pre-Packaging Licensing Gate:** Complete formal FFmpeg build/linked-library licensing review (LGPL vs. GPL, VideoToolbox vs. `libx264`, attribution/source rules) prior to any external binary bundling or release packaging.
- **Exit Criteria:** Complete 9-step v1 workflow verified end-to-end offline on macOS using local FFmpeg, with packaging licensing plan documented.

---

## Post-v1 Expansion Milestones (Planned Architecture Extensions)
- **M7 — Packaging, Performance & macOS Distribution:** Approved FFmpeg distribution/packaging, VideoToolbox hardware encoding (`h264_videotoolbox` / `hevc_videotoolbox`), ProRes export, `.app`/`.dmg` signing & notarization.
- **M8 — Portability & Reusable Templates:** Portable project archive ("Collect External Media"), saved ranking badge styles, and local project templates.
- **M9 — Advanced Editing Core:** Keyframe animation curves, speed ramping, and color adjustments.
