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

## Milestone 2: Dual Media Import (Provider-Based URL + Local Files), Local FFprobe & Caching *(In Progress)*
**Goal:** Implement both primary media-import workflows—provider-based URL import and local-file import—with strict security, rights compliance, FFprobe probing, and local caching.

### Stage 1: Native Local Media Import *(Completed)*
- Registered `tauri-plugin-dialog` in `src-tauri/src/lib.rs` (keeping `capabilities/default.json` at minimal `core:default` with no broad `fs` grants).
- Implemented `src-tauri/src/media/format.rs` and `local_import.rs` for non-blocking (`spawn_blocking`) existence, readability, file-size, extension allowlist, and magic-byte + container header signature validation across Video (`MP4`, `MOV`, `MKV`, `WebM`), Image (`PNG`, `JPG/JPEG`, `WebP`), and Audio (`MP3`, `WAV`, `AAC`, `M4A`, `FLAC`), explicitly rejecting disguised HTML/scripts/executables and cross-kind mismatches.
- Added thin Rust commands (`pick_and_validate_local_media`, `validate_local_media_paths`), Zod frontend contracts (`src/lib/schemas/media.ts`, `src/lib/ipc/media.ts`), and wired **Browse Files** in `ClipImportSection` + `RankingClipCard` while preserving screenshot fidelity.

### Stage 2: FFprobe Metadata Extraction *(Completed)*
- Implemented distribution-independent `BinaryResolver` (`src-tauri/src/media/binary_resolver.rs`) locating optional overrides, standard macOS Homebrew/system directories (`/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`), and `PATH`, verifying executable identity via `-version` with strict timeouts.
- Implemented non-blocking `MediaMetadataService` (`src-tauri/src/media/ffprobe.rs`) invoking local `ffprobe` via `tokio::process::Command::args([...])` (with `--` path delimiter and `kill_on_drop(true)` timeout), parsing exact integer-microsecond durations (pure integer decimal parser, zero floating-point drift) and GCD-reduced rational FPS across video, still image (no duration required), and audio (ignoring `attached_pic` cover art).
- Added `probe_local_media` command, enriched `pick_and_validate_local_media` & `validate_local_media_paths` with real `ProbedMediaMetadata`, updated Zod schemas (`ProbedMediaMetadataSchema`), and wired live probed resolution/duration/FPS/codec readouts into `ClipImportSection` & `RankingClipCard`.

### Stage 3: Media Storage, Definitive SHA-256 & SQLite Persistence *(Completed)*
- Added forward-only project migration `0002_media_content_hash_index.sql` (`idx_media_assets_content_hash` on `media_assets(content_hash)`, upgrading `project.db` to schema v2 with automatic pre-migration backup for existing v1 projects).
- Implemented `src-tauri/src/media/hash.rs` computing definitive full-file streaming SHA-256 digests in 64 KiB chunks inside `tokio::task::spawn_blocking` with `CancellationToken` support (never partial hashing, never loading files into RAM).
- Implemented `src-tauri/src/media/persistence.rs` and atomic `ProjectDb::commit_imported_media_asset` (`BEGIN IMMEDIATE` transaction) persisting `media_assets` (`storage_mode = 'external'`, original user files untouched) + `import_jobs` (`completed` / `failed` / `cancelled`), deduplicating identical content by full SHA-256, detecting missing external media on project open/reopen (`is_missing`), and verifying full SHA-256 before accepting relinked files (`CONTENT_HASH_MISMATCH` on mismatch).
- Added thin Rust commands (`import_local_media_files`, `list_project_media`, `relink_media_asset`), included `media_assets` in `ProjectDetails`, extracted `src/lib/schemas/time.ts` to keep Zod schemas acyclic, updated `useProjectStore`, and added `ProjectMediaStrip` + active-project persistence in `ClipImportSection` / `VideoRankingPage`.

### Stage 4A: Ranking Slot Database & Rust IPC Foundation *(Completed — Prioritized Core Workflow)*
- Added forward-only project migration `0003_ranking_clips_indexes.sql` (`idx_ranking_clips_media_asset` on `ranking_clips(media_asset_id)` and `idx_ranking_clips_rank_number` on `ranking_clips(ranking_config_id, rank_number ASC)`, upgrading `project.db` to schema v3 with automatic pre-migration backup for existing v1/v2 projects).
- Implemented versioned `RankingClipProperties` (`schemaVersion: 1`, `src-tauri/src/domain/ranking.rs`) validating independent per-slot position offsets, rank badge appearance, title style, animation/transition presets, voiceover volume, and SFX gain.
- Implemented `RankingService` (`src-tauri/src/services/ranking_service.rs`) and `ProjectDb` / `project_repo` helpers for idempotent 2-slot seeding (`Rank 1`, `Rank 2` without duplicating on repeated opens), `add_slot`, `assign_media_to_slot` (assign/replace/clear without deleting `media_assets` and validating project ownership), `import_and_assign_local_media_to_slot`, `update_slot` (integer microsecond trim bounds validated against source duration + independent per-slot properties), `reorder_slots` (playback order & optional rank renumbering), and `delete_slot` (keeping >= 1 slot and compacting ranks/order).
- Added 7 thin `#[tauri::command]` handlers (`src-tauri/src/commands/ranking.rs`), hydrated `ranking_clips` inside `ProjectDetails` on project open/reopen, and added strict TypeScript Zod schemas + typed IPC client (`src/lib/schemas/ranking.ts`, `src/lib/ipc/ranking.ts`).

### Stage 4B: Video Ranking Slot UI & Collapsible Project Media Integration *(Completed)*
- Made `ProjectMediaStrip` compact and collapsible by default when healthy (auto-expanding when missing media requires relinking), showing slot usage counts (`Used in N slots`) while preserving the full underlying asset library and `Import Media` / `Relink` actions.
- Added inline `ProjectMediaPicker` (`Choose from Project Media`) inside every ranking slot so already-imported project media can be assigned or replaced in one click without re-browsing Finder, alongside direct in-slot `Browse Files` importing (`import_and_assign_media_to_ranking_clip`).
- Replaced `"No clip loaded"` with the actual assigned media filename, metadata summary, duration, and `Missing File` + inline `Relink` state in both the slot status bar and compact Clip Monitor.
- Bound `Start at`, `End at` (integer microseconds + dynamic trimming timeline markers), `Volume` (`0%–200%`), `Video Title`, `Number Appearance`, `Size & Position`, `Voiceover` volume, `Animation & Transition`, and `SFX Gain` to each slot's independent persisted `RankingClip` record (extracted `RankingClipConfigTabs.tsx` and made `SliderBar` interactively accessible).
- Enabled dynamic slot management (`+ Add More Video`, per-slot Delete with >= 1 slot guard, Up/Down rank reordering, custom `PlaybackOrderSection` row reordering + `Sync All`, and pending-slot flush on `Save as Draft`) with full restoration across close/reopen.

### Stage 4C: Project-less Video Ranking Draft Workflow & Atomic Save-as-Project *(Completed)*
- Added explicit temporary draft store (`src/stores/draftRankingStore.ts`), strictly isolated from persisted `useProjectStore.activeProject`, allowing users to open **Video Ranking** with no active project and immediately edit global settings, import local media (with full `ffprobe` metadata), assign/replace/remove media across independent ranking slots, edit per-slot trim/volume/tabs, add/delete/reorder slots, and reorder `Playback Order` without any `"awaiting project"` blocking state.
- Kept collapsible `Project Media` always visible (displaying temporary draft media and slot usage counts before saving, and persisted project assets or an explicit empty state after saving).
- Hardened `ProjectDb::create_in_dir` and `DatabaseManager::create_project` / `open_project` to initialize new projects before closing an active project, provision `<ProjectDir>/assets/` + `assets/imported/` + `backups/` even when zero media are imported, and clean up partial folders on failure.
- Added atomic `ProjectDb::save_complete_ranking_draft`, `DatabaseManager::rollback_created_project`, `ProjectService::create_project_from_ranking_draft`, and thin `#[tauri::command] create_project_from_ranking_draft`: clicking **Save as Draft** with no active project opens an inline project naming/creation form, creates the project, SHA-256-deduplicates and registers referenced local media, commits all global settings and ranking slots in one `BEGIN IMMEDIATE` transaction, switches to the new active project, and rolls back cleanly (preserving the frontend temporary draft) on any error. Clicking **Save as Draft** when a project is already active continues to save directly via `save_project_draft`.

### Remaining Stages *(Deferred — Gated)*
- **Stage 5 (Deferred):** Optional secure streaming direct HTTPS media downloader (`MediaDownloadManager` with `reqwest` `rustls` + `stream`, SSRF/DNS IP pinning, per-hop redirect validation, size limits, timeouts, `CancellationToken`, `.part` cleanup, magic-byte + `ffprobe` verification, atomic finalization).
- **Stage 6 (Deferred):** Complete URL-import verification and manual QA sign-off.

---

## Milestone 3: Video Preview & Playback *(In Progress — Prioritized Core Workflow)*
**Goal:** Deliver secure local media playback, interactive Clip Monitor controls, and a live 9:16 Main Ranking Preview for the selected ranking slot without exposing arbitrary filesystem access.

### Stage 1: Secure Local Media Playback Transport *(Completed & Security-Hardened)*
- Implemented Rust `MediaPlaybackRegistry` and custom asynchronous Tauri 2 URI scheme protocol (`senzmedia://localhost/<grant_id>`) in `src-tauri/src/media/playback.rs` (zero new Cargo dependencies).
- Closed all Stage 1 security audit findings:
  - Enforced native Finder (`NSOpenPanel`) as the sole frontend IPC authorization path (removed frontend path bypasses from `import_local_media_files`, `import_and_assign_media_to_ranking_clip`, `relink_media_asset`, removed grant minting from `validate_local_media_paths`, and verified `create_project_from_ranking_draft` media paths against active Finder-issued `TemporaryDraft` grants).
  - Enforced RFC 9110 HTTP semantics (`HEAD` without `Range` always `200 OK` with full `Content-Length`, images `<= 32 MiB` return `200 OK`, case-insensitive `bytes=` `Range` returns bounded `206` `<= 2 MiB`, oversized non-Range `GET` returns `413 Payload Too Large` with `Accept-Ranges: bytes` and zero unsolicited `206`).
  - Added trusted-origin CORS derived from Tauri runtime config (`http://localhost:1420` dev / `tauri://localhost` prod, never `*`), `Vary: Origin`, `Access-Control-Expose-Headers`, `"main"` webview label checks, unexpected-origin `403` rejection, and deliberate absent-Origin allowance for native WKWebView media elements.
  - Closed file-access TOCTOU windows using single-handle validation + macOS `O_NOFOLLOW | O_NONBLOCK` + pre-read and post-read `fstat` (`size`, `mtime`, `dev`, `ino`, `ctime`), revoked stale `TemporaryDraft` grants on project open/create, enforced `active_project_id.is_none()` under write lock for draft grants, revoked project grants before `close_project` SQLite shutdown, propagated relink grant errors, and enforced exact `senzmedia://localhost/<64-hex>` URI parsing.
- Recorded approved Milestone 3 architectural decisions: custom opaque `senzmedia://` protocol (Option A), native WKWebView playback with honest unsupported-preview fallback for `MKV` / unsupported `WebM` codecs & deferred FFmpeg proxies (Option A), and selected ranking slot as Main Preview target with deferred sequential Play All (Option A).
- Added strict Zod schemas (`src/lib/schemas/playback.ts`) and typed IPC wrappers (`src/lib/ipc/playback.ts`), keeping `capabilities/default.json` at minimal `core:default` and narrowing `tauri.conf.json` CSP to `senzmedia:`. *(Live macOS WKWebView playback verification begins in Stage 2.)*

### Stage 2: Clip Monitor Controls *(Completed — Pending Live macOS WKWebView Runtime Verification)*
- Added `src/stores/playbackStore.ts` (`usePlaybackStore`) coordinating the currently selected ranking slot and single active playback stream across ranking cards.
- Added `src/features/video-ranking/useMediaPlaybackSource.ts` resolving only Rust-issued opaque `senzmedia://localhost/<grant_id>` descriptors through `resolveProjectMediaPlaybackSource` / `resolveTemporaryDraftPlaybackSource`, discarding stale in-flight responses when selection, asset, project scope, or mount state changes.
- Extracted modular `src/features/video-ranking/ClipMonitorPlayer.tsx` wired into `RankingClipCard.tsx` and `VideoRankingPage.tsx` (preserving exact screenshot layout and keeping the right-side Main Preview panel untouched for Stage 3):
  - Native HTML `<video>` / `<img>` / `<audio>` playback using `senzmedia://` URLs (zero raw filesystem paths in DOM).
  - Working Play/Pause, interactive progress seek bar + trimming-timeline playhead needle & click-to-seek, tabular current time / total duration readouts, mute/unmute, native `[0.0, 1.0]` volume synchronization (preserving `0%–200%` slot gain for future export/optional Web Audio boost), trim boundary (`start_us`/`end_us`) enforcement, fullscreen toggle, loading/buffering/missing/replaced/unsupported-preview (`MKV`/codec) and revoked-grant error + Retry states, and deterministic cleanup (`pause()`, `removeAttribute("src")`, `load()`) on source change or unmount.
- Verified with 5 automated frontend tests in `tests/unit/frontend/clipMonitorPlayer.test.tsx`; actual live macOS WKWebView `AVFoundation` playback (`MP4`/`MOV` seeking, audio, grant revocation) requires manual verification in `pnpm tauri dev`.

### Upcoming Milestone 3 Stages *(Gated)*
- **Stage 3 (Next):** Main 9:16 Ranking Preview foundation for the selected ranking slot (background color, video height, ranking title, rank badge, clip title, `Size & Position`, synchronized transport).
- **Stage 4:** Cross-workflow playback synchronization, verification, and manual macOS QA sign-off.

---

## Milestone 4: Multi-Track Timeline, Shared Composition Core & Clip Editing *(Planned)*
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
