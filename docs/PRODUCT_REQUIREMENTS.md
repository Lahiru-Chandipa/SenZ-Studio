# Product Requirements Document — SenZ Studio

**Status:** Draft v0.2 (Architecture Baseline Updated)  
**Platform:** macOS Desktop (**Provisional target:** macOS 13+ pending compatibility verification; `arm64` primary, `x86_64` secondary)  
**Product Category:** Local-First Ranking & Modular Desktop Video Editor  

---

## 1. Executive Summary & Product Vision

**SenZ Studio** is a local-first, offline-capable macOS desktop application built specifically for creating **ranking-style videos** (e.g., Top 10 countdowns, tier/rank showcases, comparison lists with synchronized audio, dynamic rank badges, titles, transitions, and music) while establishing a clean, modular editing core that can grow into a general-purpose desktop video editor without a rewrite.

Traditional NLEs (Premiere, DaVinci Resolve, Final Cut) require tedious manual duplication of text layers, badges, keyframes, and audio cues for every ranked item. Online editors force cloud uploads, subscriptions, and watermarks. **SenZ Studio** solves both problems: fast, opinionated ranking-video tooling backed by native local FFmpeg processing and zero cloud dependencies.

---

## 2. Operating Principles & Non-Negotiable Constraints

1. **Local-First & Offline-Capable:** Every core workflow—creating projects, importing media, editing, previewing, and exporting—must work with zero internet connectivity.
2. **Zero SaaS / Zero Mandatory Cloud:** No user accounts, login walls, telemetry requirements, cloud transcoding, PostgreSQL servers, or Docker containers.
3. **Filesystem-First Hybrid Storage:** Global app state (`app.db`) tracks the project registry and preferences, while each project lives in a structured directory with its own `project.db`. Large source media files remain in their original user folders referenced by validated paths—never copied unnecessarily or stored as BLOBs in SQLite.
4. **Native Desktop Performance:** Responsive 60fps UI interactions in React backed by Rust (`rusqlite` bundled off the UI thread) and local FFmpeg/FFprobe execution.
5. **Modular Extensibility:** Timeline tracks, clip types, SVG overlay presets, transitions, and export profiles must be modeled as extensible abstractions shared across preview and export.

---

## 3. Target Users & Primary Use Cases

- **Short-Form & Long-Form Ranking Creators:** YouTube Shorts, TikTok, Reels, and YouTube Top-10 creators producing vertical (`9:16`), horizontal (`16:9`), or square (`1:1`) ranking videos.
- **Editorial & Commentary Creators:** Creators assembling curated clips, commentary audio, background music, and animated callouts locally from large media libraries.

---

## 4. v1 End-to-End Product Workflow

The first complete, shippable product workflow consists of nine sequential user capabilities:

### 4.1 Create a Project
- Create a named project from the Project Hub (allocating a structured project directory with its own `project.db` and registering it in `app.db`).
- Configure canvas preset:
  - Vertical (`1080x1920`, 9:16 — default for ranking Shorts/Reels)
  - Horizontal (`1920x1080`, 16:9)
  - Square (`1080x1080`, 1:1)
- Configure frame rate (`30 fps` default, `60 fps` supported; rational timebase stored cleanly).
- Configure optional ranking defaults (e.g., countdown direction `10 -> 1` or `1 -> 10`).

### 4.2 Import Local Video, Image, and Audio Files
- Import via macOS native file picker or drag-and-drop from Finder into the Media Bin.
- Supported v1 container/codec targets:
  - **Video:** `.mp4`, `.mov`, `.mkv`, `.webm` (H.264, H.265/HEVC, VP9, ProRes)
  - **Image:** `.png`, `.jpg`, `.jpeg`, `.webp`
  - **Audio:** `.mp3`, `.wav`, `.aac`, `.m4a`, `.flac`
- Automatically probe metadata via local `ffprobe` (duration, resolution, FPS, audio channels, sample rate, codec) without duplicating large files.
- Generate lightweight local thumbnails and audio waveform peak caches asynchronously without blocking UI interaction.
- Detect and surface missing/moved external source files gracefully with a relink action.

### 4.3 Arrange Clips on a Timeline
- Multi-track timeline supporting at least:
  - **Video/Visual Track(s):** Video clips and still images (with configurable default duration for images, e.g., `3.0s`).
  - **Overlay/Ranking Track(s):** Ranking badges, rank titles, and custom text overlays.
  - **Audio Track(s):** Voiceover/SFX clips and background music (BGM).
- Drag-and-drop from Media Bin onto tracks; move clips across time or compatible tracks.
- Timeline navigation: zoom in/out, playhead scrubbing, time ruler, and magnetic snap-to-edge/playhead.

### 4.4 Trim and Organize Clips
- Trim clip head/tail handles directly on the timeline (updating `source_in_us` / `source_out_us` or item duration).
- Split a clip at the playhead into two independent items.
- Reorder, duplicate, or delete clips with full **Undo / Redo** (`Cmd+Z` / `Cmd+Shift+Z`).
- Basic clip transforms in Inspector: fit/fill/crop mode, scale, X/Y position, opacity, and mute toggle for video audio.

### 4.5 Add Ranking Numbers and Text
- Add ranking items/overlays bound to timeline ranges or clips using a shared SVG-capable overlay definition model.
- Core ranking capabilities:
  - Rank label/number (`#1`, `#2`, ... or custom badge text) with auto-increment / countdown helpers.
  - Item title / subtitle text overlay.
  - Customizable position, font family, font size, color, background pill/card, border radius, and drop shadow.
  - Built-in ranking badge presets (e.g., Top-Left Pill, Center Impact Card, Bottom-Third Bar, Ranking List Ladder).

### 4.6 Apply Animations and Transitions
- **Clip & Overlay Animations (Presets):** Entrance and exit animations (Fade, Slide Up/Down/Left/Right, Pop/Scale, Bounce) with configurable duration and easing, driven by the shared composition model.
- **Between-Clip Transitions:** Crossfade (dissolve), Slide, Wipe, and Dip-to-Black applied at clip boundaries with adjustable transition duration.

### 4.7 Add Background Music and Sound Effects
- Dedicated audio placement on Audio tracks (BGM + SFX such as whooshes, countdown dings, bass drops).
- Per-clip audio controls: volume/gain (`0%–200%` / dB display), fade-in duration, fade-out duration, mute, and track-level mute/solo.
- Visual waveform rendering on audio clips to assist beat/cue alignment.

### 4.8 Preview the Composition
- Real-time / near-real-time preview canvas showing active video/image layers, SVG ranking badges, text, transitions, and mixed audio synchronized to the timeline playhead.
- Transport controls: Play/Pause (`Space`), Step Frame (`Left`/`Right`), Jump to Start/End, and Loop toggle.
- Automatic background proxy generation (optional/configurable) for high-bitrate 4K/HEVC source clips so scrubbing remains smooth.

### 4.9 Export the Final Video Locally
- Export modal with quality presets:
  - High (`1080p` / source canvas, high bitrate)
  - Balanced (`1080p`, web-optimized MP4)
  - Fast Draft (`720p`, quick preview render)
- Output format: `.mp4` saved to a user-selected local directory via the local FFmpeg render pipeline (using rasterized transparent overlay frames generated from the same composition model).
- Live progress indicator (percentage, current frame/time, ETA, cancel button) driven by FFmpeg progress output.
- Post-export actions: "Reveal in Finder" and "Open Video".

---

## 5. Non-Functional Requirements

| Area | Requirement |
| :--- | :--- |
| **Time Precision** | All timeline coordinates use integer **microseconds (`i64`)** internally to eliminate floating-point drift across frame rates. |
| **Preview / Export Consistency** | Preview and export must read from a single shared composition and overlay definition model; visual parity between preview and rasterized export frames must be empirically tested before v1 release. |
| **Responsiveness** | UI thread must remain under 16ms frame budget during scrubbing and dragging; SQLite (`rusqlite` bundled), media probing, cache generation, and exports run off the UI thread. |
| **Crash Safety & Backups** | Hybrid `app.db` + per-project `project.db` (WAL mode) use atomic `BEGIN IMMEDIATE` transactions; projects support local snapshot backups in `<ProjectDir>/backups/`. |
| **Startup Speed** | Cold launch to Project Hub in `< 1.5s`. |
| **Disk Hygiene** | Regenerable caches (thumbnails, waveforms, proxies) live in `~/Library/Caches/com.senzstudio.app/projects/<project_id>/` and are cleaned up on project deletion without touching external source media. |
| **Accessibility & Ergonomics** | Keyboard shortcuts for primary editing actions (`Space`, `Cmd+Z`, `Cmd+Shift+Z`, `S` or `Cmd+B` split, `Delete`, `Cmd+E` export). |

---

## 6. Out of Scope for v1 (Deferred to Future Milestones)

- Cloud sync, team collaboration, or web-hosted rendering.
- AI auto-captioning / cloud speech-to-text / remote generative AI APIs.
- Multi-cam editing, 3D camera space, node-based color grading, or VST audio plugin hosting.
- Bundling/distributing FFmpeg binaries inside releases (deferred until the pre-packaging licensing review).
- Windows and Linux installers (architecture keeps Tauri/Rust portable, but QA targets macOS first).

---

## 7. Future Extensibility Goals

The v1 data model and engine must accommodate later additions without schema or architecture rewrites:
- Custom keyframe animation curves (beyond preset entrance/exit animations).
- Reusable project & ranking templates and portable project archive ("Collect External Media") export.
- Speed ramping / retiming (`playback_rate`).
- Hardware-accelerated macOS VideoToolbox encoding (`h264_videotoolbox`) and ProRes export (pending licensing & target review).
- Plugin/preset system for custom SVG overlays, LUTs, and transitions.
