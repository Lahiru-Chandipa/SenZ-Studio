# System Architecture — SenZ Studio

**Status:** Active Architecture Baseline (Milestone 4 — Video Preview & Playback)  
**Architectural Style:** Local-First Desktop Hybrid (React/TypeScript UI + Rust/Tauri 2 Core + Hybrid SQLite Storage + Distribution-Independent FFmpeg/FFprobe Media Engine)

---

## 1. High-Level Architecture Overview

SenZ Studio separates **interactive editorial state and live preview** from **durable hybrid persistence and heavy media processing**, while binding both preview and export to a **single shared composition model**:

```text
+-----------------------------------------------------------------------------+
|                        React + TypeScript Frontend                          |
|  +--------------+  +---------------+  +---------------+  +---------------+  |
|  |  Media Bin   |  |  Preview &    |  |   Timeline    |  |   Inspector   |  |
|  |   Feature    |  |  SVG Overlay  |  |    Engine     |  |  & Ranking    |  |
|  +------+-------+  +-------+-------+  +-------+-------+  +-------+-------+  |
|         |                  |                  |                  |          |
|  +------v------------------v------------------v------------------v-------+  |
|  |         Zustand Domain Stores + Undo/Redo Command Stack               |  |
|  |   Canonical Composition Model (Transforms, Styling, SVG Overlays)     |  |
|  +----------------------------------+------------------------------------+  |
|                                     | Typed IPC (Zod-validated payloads)    |
+-------------------------------------|---------------------------------------+
                                      v
+-----------------------------------------------------------------------------+
|                         Tauri 2 / Rust Native Core                          |
|  +--------------------+  +---------------------+  +----------------------+  |
|  |  Tauri Commands &  |  |  Hybrid SQLite      |  |  Media & Render      |  |
|  |  Event Emitter     |  |  (rusqlite bundled) |  |  Engine + SVG Raster |  |
|  +---------+----------+  +----+-----------+----+  +----------+-----------+  |
|            |                  |           |                  |              |
+------------|------------------|-----------|--|---------------|--------------+
             |                  v              v               v
             |      +----------------+  +-------------+  +-------------------+
             |      | Global App DB  |  | Project DB  |  | Local FFmpeg /    |
             |      | (app.db)       |  | (project.db)|  | FFprobe Resolver  |
             |      +----------------+  +------+------+  +---------+---------+
             |                                 |                   |
             v                                 v                   v
+-----------------------------------------------------------------------------+
|                     macOS Local Filesystem & Caches                         |
|  - App Registry & Settings: ~/Library/Application Support/com.senzstudio.app|
|  - Structured Project Dir:  <ProjectRoot>/<ProjectDir>/ (db, assets, backups|
|  - External Source Media:   User Folders (read-only, validated paths)       |
|  - Derived Caches:          ~/Library/Caches/com.senzstudio.app/projects/   |
+-----------------------------------------------------------------------------+
```

---

## 2. Core Architectural Principles

1. **Strict Process & Responsibility Boundaries:**
   - **Frontend (WebView):** Owns UI state, timeline interaction math, undo/redo command orchestration, and live interactive preview playback. Never spawns binaries or touches SQLite directly.
   - **Rust Core:** Owns filesystem access, path validation, non-blocking SQLite transactions/migrations (`rusqlite` bundled), FFprobe/FFmpeg discovery & lifecycle, thumbnail/waveform generation, and final render execution.
   - **External Binaries (`ffmpeg`, `ffprobe`):** Invoked exclusively by Rust's media/render modules via explicit argument arrays (`Command::args([...])`), never shell string interpolation.

2. **Canonical Time Representation (`i64` Microseconds + Rational FPS):**
   - All timeline timestamps, clip durations, source trim offsets (`source_in_us`, `source_out_us`), transition durations, and animation offsets are stored and transmitted as **signed 64-bit integers representing microseconds (`us`)**.
   - **Why:** Floating-point seconds (`f64`) accumulate rounding errors across repeated splits/trims and drift out of sync with frame boundaries. Microseconds cleanly represent `23.976`, `24`, `29.97`, `30`, and `60` fps with integer precision while converting cleanly at the final FFmpeg filtergraph boundary.
   - Frame snapping uses the project's rational frame rate (`fps_num`, `fps_den`).

3. **Shared Composition Model & Preview/Export Consistency:**
   - Preview and export must read from the **same underlying composition definitions**: track stacking order, clip transforms (`fit/cover/fill`, scale, X/Y, opacity), ranking badge data, text styling, layout boxes, transitions, and animation timing/easing curves.
   - **SVG Overlay Representation (Evaluation Baseline):** Ranking badges, cards, and text overlays are modeled as deterministic **SVG templates/documents** parameterized by the shared overlay schema (`properties_json`).
     - **Preview:** Rendered natively via SVG inside the aspect-locked Preview Canvas alongside hardware-decoded `<video>` and Web Audio playback.
     - **Export:** Rasterized from the exact same SVG definitions into transparent RGBA/PNG overlay frames for FFmpeg `overlay` compositing.
   - **Empirical Parity Policy:** We do **not** assume or promise perfect pixel parity without testing. Font shaping/kerning differences (macOS CoreText/WebKit vs. Rust/SVG rasterizer), alpha premultiplication, and `sRGB` ↔ `Rec.709` color conversions must be benchmarked and visually diff-tested before locking the Milestone 6 export pipeline.

4. **Hybrid Project Storage & Media Outside SQLite:**
   - **Global Application DB (`app.db`):** Stores the project registry, recent projects list, and application-wide settings.
   - **Per-Project Structured Directory (`<ProjectDir>`):** Stores `project.db` (authoritative project editing state), `project.json` (lightweight metadata manifest), `assets/` (small project-owned assets such as custom overlay graphics/fonts), and `backups/` (SQLite hot-backup snapshots).
   - **External Source Media:** Large source video, image, and audio files remain in their original user directories and are referenced by validated canonical path + definitive full-file streaming SHA-256 content hash (`file_size_bytes` + `content_hash`)—never duplicated unnecessarily and never stored as BLOBs in SQLite.
   - **Derived Caches:** Regenerable thumbnails, waveform peak arrays, and proxy clips live under `~/Library/Caches/com.senzstudio.app/projects/<project_id>/` so project directories stay lean and backup-friendly.

5. **Distribution-Independent Media Engine:**
   - During development, Rust discovers locally installed `ffmpeg` and `ffprobe` binaries via a dedicated `BinaryResolver` abstraction.
   - No FFmpeg binaries are bundled in the repository yet.
   - `RenderEngine` and `MediaProbe` depend only on an abstract binary capability interface, keeping the codebase decoupled from how FFmpeg is packaged later (pending pre-packaging licensing review).

---

## 3. Repository & Planned Modular Directory Structure

> **Status:** Root configuration (`package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`), the desktop application shell, Project Hub & Video Ranking workspace (`src/main.tsx`, `src/app/`, `src/components/ui/`, `src/features/{home,projects,coming-soon,video-ranking}/`, `src/lib/{ipc,schemas}/`, `src/stores/projectStore.ts`, `src/styles/tokens.css`), and the Tauri 2 + Hybrid SQLite + Project IPC backend (`src-tauri/Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`, `migrations/`, `src/{main.rs,lib.rs,error.rs,domain/,db/,services/,commands/}`) are implemented. Modules marked *(planned)* will be added in subsequent milestones.

```text
SenZ-Studio/
├── .agent/rules/                # Antigravity project rules
├── docs/                        # Architecture, product, DB, design, and workflow docs
├── assets/                      # App icons, bundled fonts, default SFX/ranking assets
├── scripts/                     # Dev/build/verification scripts
├── index.html                   # Vite HTML entry point
├── package.json                 # pnpm manifest
├── tsconfig.json                # Strict TypeScript compiler config
├── vite.config.ts               # Vite + React + Tailwind v4 config
├── src/                         # React + TypeScript Frontend
│   ├── main.tsx                 # React entry point
│   ├── app/                     # App, AppShell, Sidebar, navigation registry & useAppNavigation
│   ├── components/ui/           # Reusable Button, Badge, Card, PageHeader, ToggleSwitch, SliderBar, FeedbackBanner
│   ├── features/
│   │   ├── home/                # HomePage, ToolCard, original offline ToolArtwork
│   │   ├── projects/            # LibraryPage (Project Hub) & CreateProjectForm
│   │   ├── coming-soon/         # ComingSoonPage for planned tools and utility sections
│   │   └── video-ranking/       # VideoRankingPage, RecentlyCreatedDrawer, ProjectMediaStrip (memoized collapsible), ProjectMediaPicker, ClipImportSection, ClipMonitorPlayer, mediaPlaybackHelpers, useMediaPlaybackSource, previewPlaybackClock, PreviewTransportOverlay, useRankingPreviewPlayer, RankingPreviewStage, RankingPreviewPanel, RankingClipCard, RankingClipConfigTabs, PlaybackOrderSection
│   ├── styles/tokens.css        # Design tokens & Tailwind CSS v4 theme
│   ├── stores/                  # Zustand stores (projectStore.ts, draftRankingStore.ts, playbackStore.ts; timeline/undo store planned for Milestone 5)
│   └── lib/                     # ipc/ (typed Tauri wrappers: client, projects, media, ranking, playback), schemas/ (Zod DTOs: time, project, media, ranking, playback), time/ (trimTime.ts), composition/ (rankingPreviewSequence.ts + scoped ValidatedClipPropertiesCache, rankingComposition.ts, richText.ts, textPresets.ts; full multi-track evaluator planned for Milestone 5)
└── src-tauri/                   # Rust Backend (Tauri 2)
    ├── Cargo.toml               # Rust crate manifest + [[test]] targets into ../tests/
    ├── tauri.conf.json          # Window, bundle & CSP configuration
    ├── capabilities/            # Tauri 2 least-privilege capability manifests
    ├── migrations/              # Forward-only SQLite migrations (global/0001_*.sql, project/0001_–0003_*.sql)
    └── src/
        ├── main.rs / lib.rs     # App initialization, Tauri state (ProjectService, MediaMetadataService), command registration & shutdown hooks
        ├── error.rs             # Unified AppError serialized to IPC + rusqlite error mapping
        ├── domain/              # Core Rust structs (project, ranking properties, media, timeline) & time validators
        ├── db/                  # Non-blocking rusqlite managers (GlobalDb, ProjectDb, DatabaseManager), repos, migrations & backups
        ├── services/            # Application services (ProjectService lifecycle + RankingService slot management & isolation)
        ├── commands/            # Thin #[tauri::command] entrypoints (project.rs, media.rs, ranking.rs)
        ├── media/               # format.rs, local_import.rs, binary_resolver.rs, ffprobe.rs, hash.rs, persistence.rs & playback.rs (senzmedia:// scoped protocol); direct HTTPS downloader (Milestone 2 deferred)
        └── render/              # (planned) RenderPlan compiler, SVG rasterizer, FFmpeg runner
```

---

## 4. Hybrid Storage Layout & Project Lifecycle

### 4.1 Filesystem Layout
- **Global App Support Root:** `~/Library/Application Support/com.senzstudio.app/`
  - `app.db` (+ `-wal` / `-shm`) — Project registry, recent projects, global settings.
- **Structured Project Directory (`<ProjectDir>`):** Default location under managed projects root (e.g. `~/Movies/SenZ Studio Projects/<slug>-<short_id>/`, exact default/prompting UX pending user approval):
  - `project.db` (+ `-wal` / `-shm`) — Authoritative SQLite database for that project's editing state.
  - `project.json` — Lightweight metadata manifest (`schema_version`, `project_id`, `name`, `canvas`, `updated_at`) for fast diagnostics and recovery.
  - `assets/` — Project-owned assets (`assets/imported/` for media safely acquired via URL import, plus small custom overlay graphics/fonts); **never** duplicates external local source video/audio files unless explicitly requested by a future "Collect Media" archive feature.
  - `backups/` — Timestamped SQLite hot-backup snapshots (`project-YYYYMMDD-HHMMSS.db`).
- **Derived Cache Root:** `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`
  - `thumbnails/`, `waveforms/`, `proxies/` — Regenerable media caches kept outside the project directory.

### 4.2 Project Lifecycle Operations
1. **Create (Direct or From Project-less Video Ranking Draft):**
   - **Direct Create:** Rust allocates UUID + `<ProjectDir>`, creates subdirectories (`assets/`, `assets/imported/`, `backups/`), initializes `project.db` via project migrations, writes `project.json`, and registers the project path in `app.db` (`project_registry`) inside an atomic global transaction. If any initialization step fails, any newly created partial `<ProjectDir>` is removed cleanly and any currently active project remains intact.
   - **Project-less Video Ranking Draft Promotion (`create_project_from_ranking_draft`):** Users may open **Video Ranking** without an active project and work inside an explicit temporary draft session (`src/stores/draftRankingStore.ts`, strictly separated from persisted `useProjectStore.activeProject`). When the user clicks **Save as Draft**, the UI opens a project creation flow and submits the complete draft to Rust. `ProjectService::create_project_from_ranking_draft` pre-validates all inputs, provisions `<ProjectDir>` (`assets/`, `assets/imported/`, `backups/`) + `project.db` (migrations `0001`–`0003`), imports and SHA-256-deduplicates all referenced local media files, and atomically commits `project_config`, `ranking_configs`, all `ranking_clips`, and `project.json` in a single `BEGIN IMMEDIATE` transaction. If any step fails, `DatabaseManager::rollback_created_project` deletes the registry entry and `<ProjectDir>`, and the frontend preserves the temporary draft intact with the exact error.
2. **Open:**
   - Look up `<ProjectDir>` in `app.db` (or open an external `<ProjectDir>` folder directly and upsert into `project_registry`).
   - Verify `project.db` exists and passes schema migration checks; acquire active `ProjectDb` handle.
   - Run non-blocking external-media existence/fingerprint validation (`is_missing` flag update if files moved/unmounted) and update `last_opened_at` in `app.db`.
3. **Close / Switch:**
   - Flush any pending timeline persistence commands.
   - Run `PRAGMA wal_checkpoint(TRUNCATE)` on `project.db` and drop the connection cleanly before opening another project or exiting.
4. **Backup:**
   - Triggered automatically before destructive schema migrations and manually/periodically via SQLite's online backup API (`rusqlite::backup::Backup` or `VACUUM INTO`) into `<ProjectDir>/backups/` with retention pruning (e.g., keep latest N snapshots).
5. **Missing Media & Relinking:**
   - When `file_path` is missing or file size/hash mismatches, `media_assets.is_missing` is marked `1`. Clips remain intact on the timeline; user relinks via Finder picker, updating `file_path` and validating metadata via `ffprobe`.
6. **Future Portability:**
   - Because `project.db` is self-contained (with `assets/` and `project.json` alongside it), moving `<ProjectDir>` to another Mac preserves the entire edit; a future "Relink Missing Media" or optional "Archive / Collect External Media" command can bundle external sources on demand without changing the core schema.

---

## 5. Key Subsystems & Data Flows

### 5.1 Provider-Based Media Import Architecture (URL + Local Files)

SenZ Studio supports two first-class import workflows coordinated by a modular Rust `media` subsystem (Milestone 2: local import Stages 1–3 implemented; optional direct HTTPS downloader deferred):

#### Core Components & Responsibilities
- **`MediaImportService`:** Single entry point for both `import_local_files(paths)` and `import_from_url(url)`; creates tracked `ImportJob` records in `project.db` and returns structured `ImportResult` / `AppError`.
- **`ProviderRegistry`:** Ordered registry of `MediaSourceAdapter` implementations; classifies a sanitized URL and selects an adapter without performing network I/O during pure recognition.
- **`MediaSourceAdapter` (Trait):** Every adapter declares immutable `ProviderCapabilities`:
  - `can_recognize_url`, `supports_metadata`, `supports_thumbnail`, `supports_authorized_media`, `supports_download`, `requires_authorization`, and explicit unsupported/authorization error reasons.
  - **`DirectMediaUrlAdapter`:** Handles accessible direct HTTPS media-file URLs where the user holds rights.
  - **Platform Policy / Future Authorized Adapters:** Recognizes known platform URLs (e.g., YouTube, TikTok, Instagram) and honestly reports `unsupported` or `auth_required` unless an official, authorized API integration is registered—never bypassing DRM, paywalls, auth, or rate limits, and never invoking `yt-dlp`.
- **`MediaDownloadManager`:** Performs hardened, cancellable (`CancellationToken`) streaming HTTPS downloads with SSRF/DNS-rebinding protection, redirect validation, strict byte/timeout limits, MIME + magic-byte verification, and atomic staging (`.part` -> `<ProjectDir>/assets/imported/<uuid>.<ext>`), emitting `media://import-progress` events.
- **`MediaMetadataService`:** Runs validated local `ffprobe` (`Command::args([...])`) on completed local or URL-acquired files to extract authoritative stream metadata, computes file fingerprints, and queues thumbnail/waveform generation into `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`.
- **`ImportJob` & `ImportResult`:** Tracks explicit lifecycle states (`queued -> validating -> downloading -> verifying -> probing -> completed | cancelled | unsupported | auth_required | failed`) with clean retry and cancellation handling. A pasted URL is **never** considered an imported media asset until `probing` succeeds and `media_assets` is committed.

#### Local-File Import Flow
1. User clicks **Browse Files**, invoking a thin Rust IPC command backed by `tauri-plugin-dialog` (native macOS `NSOpenPanel`, keeping broad filesystem/dialog permissions out of the WebView) — or selects explicit paths validated in Rust.
2. `MediaImportService` validates canonical paths + magic-byte signatures, computes a definitive full-file streaming SHA-256 hash (`sha2` in bounded chunks off the UI thread, Stage 3), and invokes `MediaMetadataService` (`ffprobe` via `BinaryResolver` and `tokio::process::Command::args([...])`, Stage 2).
3. Rust persists `media_assets` (`storage_mode = 'external'`, `source_type = 'local_file'`) in `project.db` without copying the source file (Stage 3) and queues background thumbnail/waveform/proxy generation.

#### URL Import Flow
1. User pastes a URL into the Video Ranking clip import section (client-side pure classifier provides immediate capability/security preview without making network calls) and clicks **Import** (`media_import_url(url)`).
2. `MediaImportService` resolves the URL via `ProviderRegistry` and verifies `ProviderCapabilities`. If unsupported or authorization is required, the job terminates cleanly with a structured error (`PlatformDownloadUnsupported` / `AuthorizationRequired`) and offers local-file import.
3. For authorized/direct HTTPS media URLs, `MediaDownloadManager` (`reqwest` `0.13` with `rustls` + `stream`, `default-features = false`, `url`, `futures-util`, and `tokio_util::sync::CancellationToken`) validates HTTPS, DNS/IP safety (blocking private/loopback ranges and pinning resolved IPs), redirects, size cap, MIME type, and file signature while streaming to a temporary `.part` file.
4. On completion, the verified file is atomically moved to `<ProjectDir>/assets/imported/<asset_uuid>.<ext>`, probed via `MediaMetadataService` (`ffprobe`), and committed to `project.db` (`storage_mode = 'url_downloaded'`, `source_type = 'url'`). On failure or cancellation, `.part` files are deleted cleanly.

### 5.2 Timeline Editing & Persistence Flow
1. User edits a clip (trim, move, split, add rank badge, change volume).
2. Frontend executes a reversible **Command** against the Zustand `timelineStore` (Undo/Redo stack) for instant UI feedback.
3. A serialized mutation batch is sent via IPC (`timeline_apply_commands`) to Rust.
4. Rust validates constraints and commits atomically inside a `BEGIN IMMEDIATE` transaction on `project.db` off the UI thread.

### 5.3 Preview Composition Engine & Scoped Local Playback (`senzmedia://`)
- **Scoped Playback Transport (Active & Hardened — Milestone 4, Stage 1):** Local media playback streams read-only through a custom asynchronous Tauri 2 protocol (`senzmedia://localhost/<grant_id>`) backed by Rust's `MediaPlaybackRegistry` (`src-tauri/src/media/playback.rs`). Only native Finder (`NSOpenPanel`) selection and verified active-project `media_assets` can authorize new files; Rust enforces exact trusted-origin CORS (`http://localhost:1420` dev / `tauri://localhost` prod, never `*`), main-webview context checks, single-handle `O_NOFOLLOW | O_NONBLOCK` + pre/post-read `fstat` identity validation, RFC 9110 `HEAD` (`200 OK` full `Content-Length`) and bounded `206 Partial Content` (`<= 2 MiB`, `413` on oversized non-Range `GET`, `200 OK` on images `<= 32 MiB`), and immediate grant revocation on project open/create/close, draft reset, or relink.
- **Native WKWebView Codec Policy (Approved):** Native WKWebView playback targets `MP4`, `MOV`, images, and audio. Containers/codecs unsupported by macOS WKWebView (`MKV` and unsupported `WebM` codecs) resolve honestly to `unsupported_preview` fallback UI while keeping metadata saved for local FFmpeg export; FFmpeg playback-proxy transcoding is intentionally deferred.
- **Clip Monitor Controls (Active & Manually Verified on macOS — Milestone 4, Stage 2):** `ClipMonitorPlayer.tsx` + `useMediaPlaybackSource.ts` + `usePlaybackStore` + `src/lib/time/trimTime.ts` resolve only the currently selected ranking slot's media via `resolve_media_playback_source` and mount a single native HTML `<video>` / `<img>` / `<audio>` player using the Rust-issued `senzmedia://localhost/<grant_id>` URL. Supports Play/Pause, single-click playback across ranking slots via a single global monotonic `pendingPlayRequest` (selecting a slot alone never autoplays; pending Play switches `preload="auto"`, waits for `canplay` / `readyState >= HAVE_FUTURE_DATA` or image `onLoad` rather than `loadedmetadata` alone, applies exact `trimStartUs`, verifies `(clipId, assetId, sourceUrl, isSelected, attemptSeq)` before and after `await el.play()`, invalidates cleanly on slot switch / asset replacement / source change / Pause / error / unmount, and ignores cancelled `AbortError`), full-duration seek bar & full-duration trimming timeline (never rescaled to trimmed length) with pointer-drag scrubbing and keyboard slider controls, strict integer-microsecond clamping of all seek operations to `[trimStartUs, trimEndUs]`, immediate trim-boundary enforcement even during active playback, authoritative source-duration Start/End validation (never retaining or persisting values above source duration), strict `0–100%` (`0.0–1.0`) clip volume with a dedicated synchronized Mute/Unmute control persisting `is_muted` while preserving pre-mute volume, tabular timecodes, loading/buffering/missing/replaced/unsupported-codec states, safe metadata-only Project Media individual Delete and Delete All (`remove_project_media_asset` / `remove_all_project_media_assets` with `revoke_project_grants_only` keeping the active project open and zero external disk deletion), and explicit media decoder cleanup (`pause()`, `removeAttribute("src")`, `load()`) on slot change or unmount.
- **Main Ranking Preview (Milestone 4, Stage 3 — Phases 2A–2D-4 & Stages 2D-5A/2D-5B/2D-5B-R Complete & Automated-Tested, Awaiting Manual macOS WKWebView Verification):** Full assembled sequential ranking preview (`src/lib/composition/{rankingComposition.ts,rankingPreviewSequence.ts,richText.ts}`, `src/components/ui/{NumericStepper.tsx,RichTextDisplay.tsx,RichTextOverlayEditor.tsx}`, `src/features/video-ranking/{BlurredCanvasBackground.tsx,mediaPlaybackHelpers.ts,useRankingPreviewPlayer.ts,RankingPreviewStage.tsx,RankingPreviewPanel.tsx,GeneralSettingsSection.tsx,PlaybackOrderSection.tsx,RankingTitleSection.tsx,RankingClipConfigTabs.tsx,RankingClipCard.tsx}`, wired into `VideoRankingPage.tsx`, `projectStore.ts`, and `draftRankingStore.ts`). Uses a shared pure composition resolver (`rankingComposition.ts`) and zero-dependency `RichTextDocument` (`schemaVersion: 1`, `lines` → `runs`, zero HTML storage / zero `dangerouslySetInnerHTML`) over normalized canvas coordinates with validated backward-compatible `ProjectSettings` (`project_config.settings_json`: `canvas_background` + `ranking_numbers`), `RankingHeaderStyle` (`ranking_configs.title_style_json`), and `RankingClipProperties` (`ranking_clips.properties_json`: `title_style` with `alignment`, `number_appearance`, and optional `background_override` / `panel_override`). Renders a 7-layer preview stack with a single-decoder `BlurredCanvasBackground` (`Blurred` / `Solid` / `Original`, WKWebView `preload="auto"` Frame 0 decoding in Blurred mode, transient `pause`/`emptied` transition recovery, and `segmentTransitionNonce` same-asset redraws), crisp native antialiased CSS text stroke (`-webkit-text-stroke` + `paint-order: stroke fill`), full-range uncapped preview typography scaling (`96px`/`120px`/`200%`), full-bleed canvas geometry with overlaid transport bar and symmetrical `video_height_percent` framing, `object-contain` scaling across `9:16`/`16:9`/`1:1`, independent Ranking-Number Panel showing all configured slots `1..N` (even when unassigned) without depending on playback order or clip label text, full editable multi-line rich-text Clip Labels (`Rank clip NN` default, alignment, emoji, Undo/Redo, Reset Label, Reset Formatting, live in-memory preview patch via `patchRankingSlotLocal`, and 350ms debounced SQLite commits), pointer drag-and-drop & keyboard playback-order controls with real crypto-random persisted Shuffle, persistent single active HTML `<video>` decoder over existing `senzmedia://` grants with primitive-keyed playback decoupling, and single-owner mutual exclusion (`activePlaybackSurface`) with Clip Monitor. Multi-track timeline evaluation, SVG rasterization, and FFmpeg export remain in Milestones 5–6.

### 5.4 Export & Render Pipeline
1. User clicks **Export** and selects preset (`High`, `Balanced`, `Draft`) and output path.
2. Frontend invokes `export_start(export_config)`.
3. Rust reads the authoritative project snapshot from `project.db` and compiles an immutable `RenderPlan` using the shared composition model.
4. Overlay items are rendered from their canonical SVG definitions into transparent RGBA/PNG frames and composited with trimmed video/audio streams via the resolved local `ffmpeg` executable (`-filter_complex` + `-progress pipe:1 -nostats`).
5. Rust streams `export://progress` events to the UI; cancellation kills the child process and cleans up partial files/temp frames.

---

## 6. Key Architectural Decisions & Rationale

| Decision | Chosen Approach | Rationale |
| :--- | :--- | :--- |
| **Desktop Shell** | Tauri 2 (Rust + WebView) | Small footprint, native macOS memory efficiency, safe Rust concurrency. |
| **Time Units** | Integer microseconds (`i64`) + Rational FPS | Eliminates floating-point drift across splits/trims and preserves exact frame math. |
| **Storage Topology** | Hybrid Global (`app.db`) + Per-Project (`project.db` + `<ProjectDir>`) | Fast Project Hub registry + isolated, portable, crash-resilient per-project editing state without duplicating large media. |
| **SQLite Rust Driver** | `rusqlite` (`bundled` feature) on blocking workers | Deterministic SQLite version/WAL behavior across macOS builds, zero UI thread blocking, explicit `BEGIN IMMEDIATE` transactions. |
| **Overlay Consistency** | Shared composition model + evaluated SVG overlay pipeline | Single source of truth for visual layout/styling across preview and export (subject to empirical parity testing). |
| **FFmpeg Strategy** | Local system `ffmpeg`/`ffprobe` in dev behind `MediaEngine` interface | Avoids premature binary bundling and keeps rendering decoupled from packaging/licensing choices. |
| **State Management** | Zustand + Explicit Command History | Fine-grained 60fps selector subscriptions and clean Undo/Redo semantics. |
