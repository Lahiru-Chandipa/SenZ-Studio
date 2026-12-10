# System Architecture — SenZ Studio

**Status:** Architecture Baseline v0.2 (Pre-Milestone 1)  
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
   - **External Source Media:** Large source video, image, and audio files remain in their original user directories and are referenced by validated canonical path + content fingerprint (`file_size_bytes` + partial SHA-256)—never duplicated unnecessarily and never stored as BLOBs in SQLite.
   - **Derived Caches:** Regenerable thumbnails, waveform peak arrays, and proxy clips live under `~/Library/Caches/com.senzstudio.app/projects/<project_id>/` so project directories stay lean and backup-friendly.

5. **Distribution-Independent Media Engine:**
   - During development, Rust discovers locally installed `ffmpeg` and `ffprobe` binaries via a dedicated `BinaryResolver` abstraction.
   - No FFmpeg binaries are bundled in the repository yet.
   - `RenderEngine` and `MediaProbe` depend only on an abstract binary capability interface, keeping the codebase decoupled from how FFmpeg is packaged later (pending pre-packaging licensing review).

---

## 3. Planned Modular Directory Structure

> **Note:** This structure defines the target implementation layout (not yet scaffolded).

```text
SenZ-Studio/
├── .agent/rules/                # Antigravity project rules
├── docs/                        # Architecture, product, DB, design, and workflow docs
├── assets/                      # App icons, bundled fonts, default SFX/ranking assets
├── scripts/                     # Dev/build/verification scripts
├── src/                         # React + TypeScript Frontend
│   ├── app/                     # App shell, workspace layout, error boundaries, shortcuts
│   ├── components/              # Shared low-level UI primitives (Button, Scrubber, SplitPane)
│   ├── features/
│   │   ├── projects/            # Project Hub, creation wizard, open/backup/relink UI
│   │   ├── media-bin/           # Import dropzone, asset grid/list, missing-media relink flow
│   │   ├── timeline/            # Multi-track timeline, snapping, trim/split
│   │   ├── preview/             # Video/audio playback engine, SVG overlay canvas, transport
│   │   ├── ranking/             # Ranking number generator, SVG badge presets, text editor
│   │   ├── inspector/           # Context-sensitive clip/overlay/transition inspector
│   │   └── export/              # Export presets, progress drawer, output actions
│   ├── stores/                  # Zustand stores + Undo/Redo command history
│   ├── lib/
│   │   ├── ipc/                 # Typed Tauri invoke/listen client
│   │   ├── schemas/             # Zod contracts mirroring Rust DTOs
│   │   ├── time/                # Microsecond/frame/timecode utilities
│   │   └── composition/         # Canonical composition evaluation & SVG overlay builder
│   └── styles/                  # Design tokens & Tailwind CSS theme
└── src-tauri/                   # Rust Backend (Tauri 2)
    ├── capabilities/            # Tauri 2 least-privilege capability manifests
    ├── migrations/
    │   ├── global/              # Sequential migrations for app.db (0001_global_init.sql, ...)
    │   └── project/             # Sequential migrations for project.db (0001_project_init.sql, ...)
    └── src/
        ├── main.rs / lib.rs     # App initialization & Tauri plugin registration
        ├── error.rs             # Unified AppError serialized to IPC
        ├── domain/              # Core Rust structs, composition model, time math, validation
        ├── db/                  # Non-blocking rusqlite managers (GlobalDb, ProjectDb), tx, backups
        ├── media/               # Local binary resolver, FFprobe wrapper, thumbs, waveforms, proxies
        ├── render/              # Shared RenderPlan compiler, SVG frame rasterizer, FFmpeg runner
        └── commands/            # Thin #[tauri::command] entrypoints per domain
```

---

## 4. Hybrid Storage Layout & Project Lifecycle

### 4.1 Filesystem Layout
- **Global App Support Root:** `~/Library/Application Support/com.senzstudio.app/`
  - `app.db` (+ `-wal` / `-shm`) — Project registry, recent projects, global settings.
- **Structured Project Directory (`<ProjectDir>`):** Default location under managed projects root (e.g. `~/Movies/SenZ Studio Projects/<slug>-<short_id>/`, exact default/prompting UX pending user approval):
  - `project.db` (+ `-wal` / `-shm`) — Authoritative SQLite database for that project's editing state.
  - `project.json` — Lightweight metadata manifest (`schema_version`, `project_id`, `name`, `canvas`, `updated_at`) for fast diagnostics and recovery.
  - `assets/` — Optional small project-owned assets (custom fonts, static overlay graphics); **never** copies large external video/audio files unless explicitly requested by a future "Collect Media" archive feature.
  - `backups/` — Timestamped SQLite hot-backup snapshots (`project-YYYYMMDD-HHMMSS.db`).
- **Derived Cache Root:** `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`
  - `thumbnails/`, `waveforms/`, `proxies/` — Regenerable media caches kept outside the project directory.

### 4.2 Project Lifecycle Operations
1. **Create:** Rust allocates UUID + `<ProjectDir>`, creates subdirectories (`assets/`, `backups/`), initializes `project.db` via project migrations, writes `project.json`, and registers the project path in `app.db` (`project_registry`) inside an atomic global transaction.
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

### 5.1 Media Import Flow
1. User drops files or selects them via Tauri dialog.
2. Frontend invokes `media_import_files(paths)` against the currently open project.
3. Rust validates paths, computes a fast file fingerprint (`file_size_bytes` + partial SHA-256), and runs the resolved local `ffprobe` binary (`-v quiet -print_format json -show_format -show_streams`).
4. Rust persists the `media_assets` row in `project.db` (without copying the source file) and returns `MediaAssetDto` immediately.
5. Background Rust worker tasks generate thumbnails, waveform peak data, and optional proxy clips into `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`, emitting `media://asset-ready` events.

### 5.2 Timeline Editing & Persistence Flow
1. User edits a clip (trim, move, split, add rank badge, change volume).
2. Frontend executes a reversible **Command** against the Zustand `timelineStore` (Undo/Redo stack) for instant UI feedback.
3. A serialized mutation batch is sent via IPC (`timeline_apply_commands`) to Rust.
4. Rust validates constraints and commits atomically inside a `BEGIN IMMEDIATE` transaction on `project.db` off the UI thread.

### 5.3 Preview Composition Engine
- **Evaluation:** Given playhead `t` (microseconds), `evaluateCompositionAt(timeline, t)` deterministically computes active visual clips, SVG overlay descriptors (rank badges/text + animation progress `[0.0, 1.0]`), transition blend factors, and audio gains/fades.
- **Playback:** Hardware-decoded `<video>` elements (via scoped `asset://` URLs), synchronized SVG overlay rendering in the aspect-locked viewport, and Web Audio API mixing (`GainNode`).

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
