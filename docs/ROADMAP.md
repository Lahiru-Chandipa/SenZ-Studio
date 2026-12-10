# Implementation Roadmap — SenZ Studio

**Strategy:** Incremental vertical slices. Every milestone produces a runnable, testable macOS desktop build moving steadily toward the complete 9-step ranking-video workflow.

---

## Milestone 0: Documentation Foundation & Architecture Alignment *(Current — Completed)*
- Establish product requirements, hybrid storage architecture, `rusqlite` (`bundled`) runtime design, shared composition/SVG overlay model, local FFmpeg development strategy, pre-packaging licensing gate, dark design system, testing strategy, and Antigravity rules.
- **Exit Criteria:** All 14 foundational documents created, updated, and cross-checked with zero contradictions.

---

## Milestone 1: App Shell, Toolchain & Hybrid Project Hub *(In Progress)*
**Goal:** Runnable Tauri 2 + React + Vite + Tailwind + Rust + Hybrid SQLite skeleton with Project creation, opening, closing, and backups.

### Step 1: Initial Application Scaffolding *(Completed)*
- Initialized `pnpm` + Vite (`8.4.2`) + React (`19.3.1`) + TypeScript (`7.0.2` strict) + Tailwind CSS (`4.3.5` with `src/styles/tokens.css` dark NLE tokens).
- Initialized Tauri 2 (`src-tauri/`, `tauri 2.13.0`, `tauri-plugin-log 2`) with `com.senzstudio.app` bundle identifier, strict CSP, scoped `capabilities/default.json`, and minimal temporary desktop verification screen.
- Verified Vite startup, `pnpm typecheck`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, and live macOS window launch via `pnpm tauri dev`.

### Step 2+: Core Infrastructure & Project Hub *(Next)*
- Verify provisional **macOS 13+** compatibility requirements across Tauri 2 WebKit, `rusqlite` (`bundled`), and Rust build targets.
- Add `AppError`, `vitest`, `zod`, `zustand`, and scoped Tauri plugins (`dialog`, `fs`).
- Implement non-blocking **`rusqlite` (`bundled`)** database layer:
  - `GlobalDb` (`app.db` + `migrations/global/0001_global_init.sql`)
  - `ProjectDb` (`<ProjectDir>/project.db` + `migrations/project/0001_project_init.sql`)
  - Explicit `BEGIN IMMEDIATE` transactions, `wal_checkpoint(TRUNCATE)` on close, and online SQLite backup snapshots in `<ProjectDir>/backups/`.
- Build typed IPC layer (`src/lib/ipc/`) + Zod schemas (`src/lib/schemas/`).
- Implement **Project Hub**: create structured `<ProjectDir>` (9:16, 16:9, 1:1 presets, 30/60fps), list recent projects from `app.db`, open/close/switch projects cleanly, trigger backup, and delete project.
- **Exit Criteria:** User can launch SenZ Studio offline, create/reopen/switch/backup/delete projects cleanly without blocking the UI thread, and navigate into the dark 4-pane editor shell.

---

## Milestone 2: Media Import, Local FFprobe Discovery & Caching
**Goal:** Import external local video, image, and audio files into the Media Bin without copying large source media unnecessarily.
- Implement distribution-independent `BinaryResolver` in Rust to locate and validate locally installed `ffmpeg` and `ffprobe` executables (plus settings override; no bundled FFmpeg binaries yet).
- Implement `media_import_files` Rust command: path canonicalization, file size + partial SHA-256 fingerprint, local `ffprobe` metadata parsing, `media_assets` persistence in `project.db`.
- Background Rust workers for thumbnail generation and audio waveform peak extraction into `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`.
- Build **Media Bin UI**: drag-and-drop + native file picker, type filters (`All`, `Video`, `Image`, `Audio`), duration/resolution badges, missing-media detection on project open, and Finder relink flow.
- **Exit Criteria:** Dropping local `.mp4`, `.png`, and `.mp3` files displays accurate metadata, thumbnails, and waveforms while keeping original media files untouched in place.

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
