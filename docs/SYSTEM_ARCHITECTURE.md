# System Architecture — SenZ Studio

**Status:** Draft v0.1 (Foundation)  
**Architectural Style:** Local-First Desktop Hybrid (React/TypeScript UI + Rust/Tauri 2 Core + FFmpeg/FFprobe Media Engine + SQLite Persistence)

---

## 1. High-Level Architecture Overview

SenZ Studio separates **interactive editorial state and visual preview** from **durable persistence and heavy media processing**:

```text
+-----------------------------------------------------------------------------+
|                        React + TypeScript Frontend                          |
|  +--------------+  +---------------+  +---------------+  +---------------+  |
|  |  Media Bin   |  |  Preview &    |  |   Timeline    |  |   Inspector   |  |
|  |   Feature    |  |  Compositor   |  |    Engine     |  |  & Ranking    |  |
|  +------+-------+  +-------+-------+  +-------+-------+  +-------+-------+  |
|         |                  |                  |                  |          |
|  +------v------------------v------------------v------------------v-------+  |
|  |         Zustand Domain Stores + Undo/Redo Command Stack               |  |
|  +----------------------------------+------------------------------------+  |
|                                     | Typed IPC (Zod-validated payloads)    |
+-------------------------------------|---------------------------------------+
                                      v
+-----------------------------------------------------------------------------+
|                         Tauri 2 / Rust Native Core                          |
|  +--------------------+  +---------------------+  +----------------------+  |
|  |  Tauri Commands &  |  |  SQLite Repository  |  |    Media & Render    |  |
|  |  Event Emitter     |  |  & Migrations (WAL) |  |       Engine         |  |
|  +---------+----------+  +----------+----------+  +----------+-----------+  |
|            |                        |                        |              |
+------------|------------------------|------------------------|--------------+
             |                        v                        v
             |             +---------------------+  +----------------------+
             |             |  SQLite Database    |  |  FFmpeg & FFprobe    |
             |             |  (Metadata & State) |  |  Sidecar Processes   |
             |             +---------------------+  +----------+-----------+
             |                                                 |
             v                                                 v
+-----------------------------------------------------------------------------+
|                     macOS Local Filesystem & Caches                         |
|  - Source Media (User Folders, read-only)                                   |
|  - Derived Caches (~/Library/Caches/com.senzstudio.app/: thumbs, proxies)   |
|  - Exported Videos (User-selected output folder)                            |
+-----------------------------------------------------------------------------+
```

---

## 2. Core Architectural Principles

1. **Strict Process & Responsibility Boundaries:**
   - **Frontend (WebView):** Owns UI state, timeline interaction math, undo/redo command orchestration, and live interactive preview playback. Never spawns binaries or touches SQLite directly.
   - **Rust Core:** Owns filesystem access, path validation, SQLite transactions/migrations, FFprobe/FFmpeg process lifecycle, thumbnail/waveform generation, and final render execution.
   - **External Binaries (`ffmpeg`, `ffprobe`):** Invoked exclusively by Rust's media/render modules with explicit argument arrays (never shell string interpolation).

2. **Canonical Time Representation (`i64` Microseconds):**
   - All timeline timestamps, clip durations, source trim offsets (`source_in_us`, `source_out_us`), transition durations, and animation offsets are stored and transmitted as **signed 64-bit integers representing microseconds (`us`)**.
   - **Why:** Floating-point seconds (`f64`) accumulate rounding errors across repeated splits/trims and drift out of sync with frame boundaries. Microseconds cleanly represent `23.976`, `24`, `29.97`, `30`, and `60` fps with integer precision while mapping directly to FFmpeg timestamps (`us / 1_000_000.0` at the final filtergraph boundary).
   - Frame snapping uses the project's rational frame rate (`fps_num`, `fps_den`).

3. **Relational Core + Versioned JSON Extensibility:**
   - Structural entities (`projects`, `media_assets`, `tracks`, `timeline_items`, `transitions`, `export_jobs`) are stored in normalized SQLite tables for fast querying, referential integrity, and deterministic timeline loading.
   - Visual/effect properties (`transform`, `ranking_badge`, `text_style`, `animation`, `audio_envelope`) live in schema-versioned JSON columns (`properties_json`) validated by Zod on the frontend and `serde` on the backend.
   - **Why:** Allows adding new ranking card templates, transitions, or animations in future milestones without disruptive SQLite column migrations.

4. **Media Outside SQLite:**
   - SQLite stores metadata, paths, and partial/content hashes. Original video, image, and audio files stay in their user-chosen locations on disk.
   - Derived assets (thumbnails, waveform peak arrays, proxy videos) are stored in `~/Library/Caches/com.senzstudio.app/projects/<project_id>/` and can be safely regenerated if purged by macOS.

---

## 3. Planned Modular Directory Structure

> **Note:** This structure defines the target implementation layout (not yet scaffolded).

```text
SenZ-Studio/
├── .agent/rules/                # Antigravity project rules
├── docs/                        # Architecture, product, DB, design, and workflow docs
├── assets/                      # App icons, bundled fonts, default SFX/ranking assets
├── scripts/                     # Dev/build/sidecar verification scripts
├── src/                         # React + TypeScript Frontend
│   ├── app/                     # App shell, workspace layout, error boundaries, shortcuts
│   ├── components/              # Shared low-level UI primitives (Button, Scrubber, SplitPane)
│   ├── features/
│   │   ├── projects/            # Project Hub, creation wizard, project settings
│   │   ├── media-bin/           # Import dropzone, asset grid/list, relink flow
│   │   ├── timeline/            # Multi-track canvas/DOM timeline, snapping, trim/split
│   │   ├── preview/             # Video/audio playback engine, overlay renderer, transport
│   │   ├── ranking/             # Ranking number generator, badge presets, text editor
│   │   ├── inspector/           # Context-sensitive clip/overlay/transition inspector
│   │   └── export/              # Export presets, progress drawer, output actions
│   ├── stores/                  # Zustand stores + Undo/Redo command history
│   ├── lib/
│   │   ├── ipc/                 # Typed Tauri invoke/listen client
│   │   ├── schemas/             # Zod contracts mirroring Rust DTOs
│   │   ├── time/                # Microsecond/frame/timecode utilities
│   │   └── composition/         # Deterministic timeline evaluation at time `t`
│   └── styles/                  # Design tokens & Tailwind CSS theme
└── src-tauri/                   # Rust Backend (Tauri 2)
    ├── capabilities/            # Tauri 2 least-privilege capability manifests
    ├── migrations/              # Sequential SQLite migrations (0001_init.sql, ...)
    ├── binaries/                # Target-triple sidecar binaries (ffmpeg, ffprobe)
    └── src/
        ├── main.rs / lib.rs     # App initialization & Tauri plugin registration
        ├── error.rs             # Unified AppError serialized to IPC
        ├── domain/              # Core Rust structs, time math, validation
        ├── db/                  # SQLite manager, migrations, repositories
        ├── media/               # FFprobe wrapper, thumbnailer, waveform peak extractor, proxy gen
        ├── render/              # RenderPlan builder, FFmpeg filtergraph compiler, job runner
        └── commands/            # Thin #[tauri::command] entrypoints per domain
```

---

## 4. Key Subsystems & Data Flows

### 4.1 Media Import Flow
1. User drops files or selects them via Tauri dialog.
2. Frontend invokes `media_import_files(project_id, paths)`.
3. Rust validates paths, computes a fast file fingerprint (size + partial hash), and runs `ffprobe -v quiet -print_format json -show_format -show_streams`.
4. Rust persists the `media_assets` row in SQLite and returns the `MediaAssetDto` immediately so the asset appears in the Media Bin.
5. Background Rust worker tasks generate:
   - Video/image thumbnails (`jpg`/`webp` strip)
   - Audio waveform peaks (downsampled binary/JSON peak array)
   - Optional proxy MP4 (if codec/resolution exceeds smooth preview threshold)
6. Rust emits `media://asset-ready` Tauri events as derived caches finish.

### 4.2 Timeline Editing & Persistence Flow
1. User edits a clip (trim, move, split, add rank badge, change volume).
2. Frontend executes a reversible **Command** against the Zustand `timelineStore` (pushing onto the Undo/Redo stack) for instant 0ms UI feedback.
3. A serialized mutation batch (or debounced command delta) is sent via IPC (`timeline_apply_commands`) to Rust.
4. Rust validates constraints (non-negative timestamps, valid track references, no overlapping clips on the same video track unless transition-bounded) and commits atomically inside a SQLite transaction.

### 4.3 Preview Composition Engine
- **Evaluation:** Given playhead `t` (microseconds), `evaluateCompositionAt(timeline, t)` deterministically computes:
  - Active visual clips (with `source_time_us`, transform, opacity, transition blend factor)
  - Active ranking/text overlays (with entrance/exit animation progress `[0.0, 1.0]`)
  - Active audio clips (with gain and fade multipliers)
- **Playback:**
  - Underlying video frames play via hardware-decoded `<video>` elements (using source or proxy URL via Tauri `asset://` protocol).
  - Ranking badges, text overlays, and transition effects render in a synchronized high-DPI Canvas/HTML overlay layer locked to the canvas aspect ratio (`9:16`, `16:9`, `1:1`).
  - Audio mixing uses the Web Audio API (`GainNode` scheduling for volume + fades).

### 4.4 Export & Render Pipeline
1. User clicks **Export** and selects preset (`High`, `Balanced`, `Draft`) and output path.
2. Frontend sends `export_start(project_id, export_config)`.
3. Rust loads the authoritative project snapshot from SQLite (never trusting stale UI memory) and compiles an immutable `RenderPlan`.
4. `RenderPlan` translates tracks, trims, transitions, audio mixes, and overlays into an FFmpeg `-filter_complex` pipeline (and/or rasterized overlay layers — see Open Decisions).
5. Rust spawns the `ffmpeg` sidecar with `-progress pipe:1 -nostats` and streams parsed progress (`out_time_us`, `fps`, `speed`, `percent`) back to the UI via `export://progress` events.
6. Cancellation kills the child process cleanly and deletes partial output files.

---

## 5. Key Architectural Decisions & Rationale

| Decision | Chosen Approach | Rationale |
| :--- | :--- | :--- |
| **Desktop Shell** | Tauri 2 (Rust + WebView) | Small binary footprint, native macOS memory efficiency, safe Rust concurrency for FFmpeg/SQLite without Node/Electron overhead. |
| **Time Units** | Integer microseconds (`i64`) | Prevents floating-point rounding bugs during splits/trims and supports NTSC/integer frame rates accurately. |
| **State Management** | Zustand + Explicit Command History | Minimal boilerplate, fine-grained selector subscriptions for 60fps timeline rendering, clean Undo/Redo model. |
| **Database** | Embedded SQLite (WAL mode) | Zero-setup local durability, ACID transactions, single-file metadata storage, fast startup. |
| **Media Engine** | Bundled FFmpeg & FFprobe sidecars | Industry-standard codec support, offline determinism, zero user prerequisite installs. |
| **Overlay Parity** | Modular `RenderPlan` compiler | Decouples timeline data from FFmpeg syntax so preview and export evolve cleanly. |

---

## 6. Future Extensibility Hooks

- **Track Types:** `TrackKind` enum (`video`, `overlay`, `audio`, extensible to `adjustment`, `subtitle`).
- **Item Types:** `ItemKind` enum (`video_clip`, `image_clip`, `audio_clip`, `ranking_overlay`, `text_overlay`, extensible to `shape`, `effect`).
- **Preset Registry:** Ranking styles, transitions, and animations are data-driven descriptors rather than hardcoded React components, enabling user-saved presets later.
- **Render Backends:** `RenderEngine` trait in Rust allows swapping `libx264` software encoding for macOS `h264_videotoolbox` hardware encoding behind a capability check.
