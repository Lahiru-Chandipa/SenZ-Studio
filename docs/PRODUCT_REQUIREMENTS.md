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

1. **Local-First & Offline-Capable Core:** Project creation, local-file import, editing, previewing, and exporting must work completely offline with zero mandatory cloud backend. Optional user-initiated **Import from URL** uses network access strictly for validated, authorized media acquisition and stores acquired media locally in the project directory.
2. **Zero SaaS / Zero Mandatory Cloud:** No user accounts, login walls, telemetry requirements, cloud transcoding, PostgreSQL servers, or Docker containers.
3. **Filesystem-First Hybrid Storage:** Global app state (`app.db`) tracks the project registry and preferences, while each project lives in a structured directory with its own `project.db`. Large user-owned external media files remain in their original folders referenced by validated paths—never stored as BLOBs in SQLite and never duplicated unnecessarily. Media downloaded via authorized URL import is saved safely inside `<ProjectDir>/assets/imported/`.
4. **Native Desktop Performance:** Responsive 60fps UI interactions in React backed by Rust (`rusqlite` bundled off the UI thread) and local FFmpeg/FFprobe execution.
5. **Modular Extensibility:** Timeline tracks, clip types, SVG overlay presets, transitions, and export profiles must be modeled as extensible abstractions shared across preview and export.

---

## 3. Target Users, Creative Suite Positioning & Primary Use Cases

- **Creative Suite Navigation (Data-Driven):** SenZ Studio launches into a desktop creative suite shell featuring **Video Ranking** as its first dedicated active tool alongside visible roadmap entries for planned tools (`Auto Clipping`, `Full Video Editor`, `AI Video Generator`, `Image Tools`, `Voiceover Tools`, `Split Screen`), plus `Library`, `Settings`, and `Help`. Navigation definitions, tool ordering, and categories are intentionally kept data-driven (`src/app/navigation.ts`) so the suite structure can evolve cleanly. Unfinished tools open dedicated Coming Soon views until implemented.
- **Dual Media-Import Posture:** SenZ Studio treats **Import from URL** and **Import from Local Files** as two distinct primary import workflows. URL importing is strictly provider-based and rights-respecting (no DRM/paywall/auth bypass, no browser credential extraction, no `yt-dlp`).
- **Short-Form & Long-Form Ranking Creators:** YouTube Shorts, TikTok, Reels, and YouTube Top-10 creators producing vertical (`9:16`), horizontal (`16:9`), or square (`1:1`) ranking videos.
- **Editorial & Commentary Creators:** Creators assembling curated clips, commentary audio, background music, and animated callouts locally from large media libraries.

---

## 4. v1 End-to-End Product Workflow

The first complete, shippable product workflow consists of nine sequential user capabilities:

### 4.1 Create a Project (or Start in Project-less Video Ranking Draft Mode)
- Create a named project from the Project Hub (allocating a structured project directory with `project.db`, `project.json`, `assets/`, and `backups/`, and registering it in `app.db`).
- Alternatively, start directly inside **Video Ranking** without first creating or opening a project: edit global settings, import local media, configure/add/remove/reorder independent ranking slots inside an explicit temporary draft session, and click **Save as Draft** to name/create a new project and persist the complete draft atomically (preserving the draft untouched if creation or persistence fails).
- Configure canvas preset:
  - Vertical (`1080x1920`, 9:16 — default for ranking Shorts/Reels)
  - Horizontal (`1920x1080`, 16:9)
  - Square (`1080x1080`, 1:1)
- Configure frame rate (`30 fps` default, `60 fps` supported; rational timebase stored cleanly).
- Configure optional ranking defaults (e.g., countdown direction `10 -> 1` or `1 -> 10`).

### 4.2 Import Media (URL Import & Local Files)
SenZ Studio supports **two primary media-import workflows** (both surfaced inside the Video Ranking clip import card and planned Media Bin):

1. **Import from URL (Provider-Based & Rights-Respecting):**
   - Paste a URL into the Video Link input with live source/provider recognition and an explicit **Import** action, progress bar, and **Cancel** control.
   - **Supported in v1:** Accessible direct HTTPS media-file URLs (`DirectMediaUrlAdapter`, e.g., `.mp4`, `.mov`, `.webm`, `.mkv`, `.png`, `.jpg`, `.webp`, `.mp3`, `.wav`, `.m4a`) where the user holds rights.
   - **Platform & Rights Compliance:**
     - Clearly distinguish **URL recognition**, **metadata retrieval**, **preview capability**, and **authorized media download**.
     - A pasted URL is **never** treated as an imported video until validated, safely acquired locally, signature-checked, and probed with `ffprobe`.
     - Do **not** circumvent DRM, paywalls, login/auth gates, or platform restrictions; do **not** read browser cookies/credentials; do **not** bundle `yt-dlp` or third-party scraping extractors.
     - For recognized platforms that restrict downloading (e.g., YouTube, TikTok, Instagram without an official authorized API integration), display a clear unsupported/authorization-required message and direct the user to **Local File Import**.
   - Downloaded files are stored cleanly inside `<ProjectDir>/assets/imported/` (owned by the project) and verified by local `ffprobe`.

2. **Import from Local Files:**
   - Import via macOS native file picker or drag-and-drop from Finder.
   - Supported v1 container/codec targets:
     - **Video:** `.mp4`, `.mov`, `.mkv`, `.webm` (H.264, H.265/HEVC, VP9, ProRes)
     - **Image:** `.png`, `.jpg`, `.jpeg`, `.webp`
     - **Audio:** `.mp3`, `.wav`, `.aac`, `.m4a`, `.flac`
   - Automatically probe metadata via local `ffprobe` (duration, resolution, FPS, audio channels, sample rate, codec) without duplicating large source files.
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
- Local hardware-decoded preview playback via Rust's scoped `senzmedia://` byte-range streaming protocol (native macOS WKWebView playback for supported `MP4`/`MOV`/images/audio, with an honest unsupported-preview fallback for `MKV` and unsupported `WebM` codecs; FFmpeg proxy transcoding deferred).
- **Milestone 4** implements the interactive **Clip Monitor** for the selected ranking slot (Stage 2, complete and manually verified on macOS: play/pause, single-click slot switching, full-duration seek bar and trimming timeline with pointer-drag scrubbing and keyboard controls, strict integer-microsecond clamping to `[Start at, End at]`, authoritative source-duration Start/End validation, strict `0–100%` clip volume with synchronized Mute/Unmute persistence, Project Media individual Delete and Delete All with zero disk deletion, loading/buffering/missing/replaced/unsupported states, and decoder cleanup) AND the right-side **Main Ranking Preview** (**Milestone 4, Stage 3**, automated-tested and awaiting manual macOS verification: full assembled sequential playback across all assigned ranking slots in rank/manual/shuffle order, `object-contain` scaling across `9:16`/`16:9`/`1:1`, global ranking title + full left-side ranking ladder with active-rank highlight + active clip title overlays, exact per-clip trim/volume/mute enforcement, `3.0s` default still-image playback, assembled scrubbing, and single-owner mutual exclusion with Clip Monitor). Full multi-track timeline composition, audio mixing, and SVG rasterization parity follow in Milestone 5.
- Transport controls: Play/Pause, click/drag full-duration timeline scrubbing clamped to trim bounds, live trim boundary enforcement, volume/mute, fullscreen, and timecode readouts (`tabular-nums`).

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
