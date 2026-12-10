# Implementation Roadmap — SenZ Studio

**Strategy:** Incremental vertical slices. Every milestone produces a runnable, testable macOS desktop build moving steadily toward the complete 9-step ranking-video workflow.

---

## Milestone 0: Documentation Foundation *(Current — Completed)*
- Establish product requirements, system architecture, database design, dark editor design system, security rules, coding standards, testing strategy, and Antigravity project rules.
- **Exit Criteria:** All 14 foundational documents created and cross-checked for consistency.

---

## Milestone 1: App Shell, Toolchain & Project Hub
**Goal:** Runnable Tauri 2 + React + Vite + Tailwind + Rust + SQLite skeleton with Project creation and opening.
- Initialize `pnpm` + Vite + React + TypeScript + Tailwind CSS (with `tokens.css` dark theme).
- Initialize Tauri 2 (`src-tauri/`) with scoped capabilities, `AppError`, and `rusqlite`/SQLite WAL initialization + `0001_init.sql` migration.
- Build typed IPC layer (`src/lib/ipc/`) + Zod schemas (`src/lib/schemas/`).
- Implement **Project Hub**: create project (9:16, 16:9, 1:1 presets, 30/60fps), list recent projects, open project into empty 4-zone Editor Workspace shell, delete project.
- **Exit Criteria:** User can launch SenZ Studio offline, create/reopen/delete a project persisted in SQLite, and navigate into the dark 4-pane editor layout.

---

## Milestone 2: Media Import, FFprobe & Local Caching
**Goal:** Import local video, image, and audio files into the Media Bin without copying originals into SQLite.
- Stage/configure FFmpeg & FFprobe sidecar resolution (`src-tauri/binaries/` + dev fallback).
- Implement `media_import_files` Rust command: file validation, partial SHA-256 fingerprint, FFprobe metadata parsing, `media_assets` persistence.
- Background workers for thumbnail generation (images/videos) and audio waveform peak extraction into `~/Library/Caches/com.senzstudio.app/`.
- Build **Media Bin UI**: drag-and-drop + native file picker, type filters (`All`, `Video`, `Image`, `Audio`), duration/resolution badges, missing-file detection & relink flow.
- **Exit Criteria:** Dropping local `.mp4`, `.png`, and `.mp3` files displays accurate metadata, thumbnails, and waveforms while keeping source files in place.

---

## Milestone 3: Multi-Track Timeline & Core Clip Editing
**Goal:** Arrange, trim, split, and organize video, image, and audio clips on a timeline with Undo/Redo.
- Implement integer microsecond timebase utilities (`src/lib/time/`) and frame snapping.
- Build Zustand `timelineStore` + reversible Command history (`Cmd+Z` / `Cmd+Shift+Z`).
- Implement `timeline_apply_commands` Rust transactional persistence.
- Build **Timeline UI**: ruler, zoom, playhead scrubbing, drag-from-Media-Bin, move across time/tracks, edge trim with duration tooltip, split at playhead (`S` / `Cmd+B`), delete, magnetic snap lines.
- **Exit Criteria:** User can build a multi-track timeline of video, image, and audio clips, trim/split/reorder them, undo/redo, close the app, and reopen with identical state.

---

## Milestone 4: Real-Time Preview Compositor & Audio Mixing
**Goal:** Watch and scrub the assembled timeline with synchronized video, images, and multi-track audio.
- Implement deterministic `evaluateCompositionAt(timeline, t)` engine.
- Build **Preview Canvas**: aspect-locked viewport (`9:16` / `16:9` / `1:1`), hardware `<video>` playback + image rendering, transform support (`fit/cover/fill`, `scale`, `x/y`, `opacity`).
- Build Web Audio API mixer for timeline audio tracks + video clip audio (volume gain, fade-in/out, mute/solo).
- Transport controls (`Space` play/pause, frame step `Left`/`Right`, timecode display) + optional proxy generation for heavy 4K/HEVC clips.
- **Exit Criteria:** Timeline plays smoothly with synchronized visuals and mixed BGM/SFX audio.

---

## Milestone 5: Ranking System, Text Overlays & Animations
**Goal:** First-class ranking-video workflow—fast rank badges, titles, entrance/exit animations, and transitions.
- Build **Ranking Tools** (Left Dock tab + `+ Add Rank` timeline action): auto-numbering (`10 -> 1` or `1 -> 10`), rank badge presets (Top-Left Pill, Center Impact Card, Bottom-Third Bar), title/subtitle fields.
- Build **Inspector** controls for ranking/text styling (font, size, colors, radius, shadow, canvas drag positioning).
- Implement entrance/exit **Animations** (Fade, Slide, Pop, Bounce) and between-clip **Transitions** (Crossfade, Slide, Wipe, Dip to Black) in both Preview Compositor and data model.
- **Exit Criteria:** User can construct a complete Top-N ranking sequence with animated badges, text overlays, and clip transitions in preview.

---

## Milestone 6: Local FFmpeg Export Pipeline (v1 Complete)
**Goal:** Deterministic, high-quality local `.mp4` export completing the full 9-step v1 product workflow.
- Implement Rust `RenderPlan` compiler and FFmpeg `-filter_complex` pipeline (trims, scaling/padding to project canvas, transitions, overlay compositing, audio volume/fades/amix).
- Stream `-progress pipe:1` events to **Export Modal** (`High`, `Balanced`, `Draft` presets, progress bar, ETA, Cancel, Reveal in Finder).
- End-to-end QA across `9:16`, `16:9`, and `1:1` ranking videos with BGM + SFX + overlays.
- **Exit Criteria:** Complete 9-step v1 workflow verified end-to-end offline on macOS.

---

## Post-v1 Expansion Milestones (Planned Architecture Extensions)
- **M7 — Performance & macOS Polish:** VideoToolbox hardware encoding (`h264_videotoolbox` / `hevc_videotoolbox`), ProRes export, `.app`/`.dmg` notarization.
- **M8 — Reusable Templates & Custom Presets:** Save/import ranking badge styles and project templates locally.
- **M9 — Advanced Editing Core:** Keyframe animation curves, speed ramping, color adjustments, and multi-project library management.
