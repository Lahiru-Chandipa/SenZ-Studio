# Technology Stack — SenZ Studio

**Status:** Pre-Milestone 1 Baseline  
**Target Environment:** macOS (**Provisional Target:** macOS 13+ Ventura — pending compatibility verification across Tauri 2 WebKit, `rusqlite` C build targets, and Apple Silicon/Intel hardware; Apple Silicon `arm64` primary, Intel `x86_64` secondary)

---

## 1. Approved Technology Matrix

| Layer | Technology | Role & Justification |
| :--- | :--- | :--- |
| **Desktop Framework** | **Tauri 2** | Native macOS windowing, scoped filesystem/dialog APIs, and Rust-to-WebView IPC with minimal memory footprint. |
| **Frontend UI** | **React** (TypeScript) | Component-driven editor workspace (Media Bin, Timeline, Inspector, Preview) with mature ecosystem support. |
| **Build Tool** | **Vite** | Sub-second HMR during development and optimized production bundling for the Tauri WebView. |
| **Language (Frontend)** | **TypeScript** (`strict: true`) | Compile-time safety across timeline geometry, microsecond timebase math, and IPC DTO contracts. |
| **Styling** | **Tailwind CSS** | Utility-first styling paired with CSS custom properties for a tight, consistent dark desktop-editor design system. |
| **State Management** | **Zustand** | Lightweight, selector-based reactive store avoiding unnecessary React re-renders during 60fps playhead scrubbing. |
| **Schema Validation** | **Zod** | Runtime validation at IPC boundaries, shared composition payloads, and form inputs—mirroring Rust `serde` types. |
| **Native Backend** | **Rust** (stable toolchain) | Memory-safe concurrency for SQLite transactions, filesystem operations, FFprobe parsing, SVG frame rasterization, and FFmpeg job orchestration. |
| **Database** | **SQLite** via **`rusqlite` (`bundled`)** | Zero-configuration embedded relational persistence in hybrid `app.db` + per-project `project.db` (WAL mode) with deterministic bundled SQLite version. |
| **Video Processing** | **FFmpeg** (local install in dev; distribution-independent runner) | Authoritative offline rendering, proxy transcoding, thumbnail extraction, and audio mixing. |
| **Media Metadata** | **FFprobe** (local install in dev; distribution-independent runner) | Accurate stream inspection (codecs, dimensions, rational FPS, duration, audio layout) on import. |
| **Package Manager** | **pnpm** | Fast, disk-efficient, deterministic dependency resolution via `pnpm-lock.yaml`. |
| **Version Control** | **Git** | Source history, feature branching, and release tagging. |

---

## 2. Explicit Anti-Stack (Disallowed Technologies)

To preserve SenZ Studio's local-first, zero-infrastructure guarantee, the following are **explicitly excluded**:
- **No Cloud Backend / SaaS Auth:** No Firebase, Supabase, Auth0, AWS S3, or remote render queues.
- **No External Database Servers:** No PostgreSQL, MySQL, Redis, or MongoDB.
- **No Containerization Requirement:** No Docker or Podman required to run, develop, or test the app.
- **No Electron / Heavy Chromium Bundling:** Rely on macOS WKWebView via Tauri 2.
- **No Media BLOBs in SQLite:** SQLite never stores raw video/audio/image bytes.
- **No Circumvention Extractors (`yt-dlp`):** Never bundle or shell out to `yt-dlp` or third-party scraping tools to bypass DRM, paywalls, login walls, or platform restrictions.

---

## 3. Key Supporting Libraries (Installed vs. Planned)

### Currently Installed (Milestone 1, Steps 1–4)
#### Frontend (`package.json` via `pnpm 12.3.4`)
- `react` (`19.3.1`), `react-dom` (`19.3.1`)
- `lucide-react` (`1.89.0`) — Uniform 1.5px–1.7px stroke iconography across sidebar, dashboard, and workspace UI
- `zod` (`4.6.7`) — Runtime validation for IPC payloads, project forms, and error contracts
- `zustand` (`5.1.0`) — Selector-based React application state (`useProjectStore`)
- `@tauri-apps/api` (`2.13.0`), `@tauri-apps/cli` (`2.13.0`)
- `vite` (`8.4.2`), `@vitejs/plugin-react` (`6.3.1`)
- `typescript` (`7.0.2`), `@types/react` (`19.3.3`), `@types/react-dom` (`19.3.0`)
- `tailwindcss` (`4.3.5`), `@tailwindcss/vite` (`4.3.5`)
- `vitest` (`5.1.2`), `@vitest/coverage-v8` (`5.1.2`), `@testing-library/react` (`16.3.3`), `@testing-library/jest-dom` (`8.0.0`), `@testing-library/user-event` (`14.6.15`), `jsdom` (`31.1.0`) — Frontend unit, component, and coverage testing (`devDependencies`)

#### Backend (`src-tauri/Cargo.toml`, Rust `1.100.1` / Edition `2024`)
- `tauri` (`2.13.0`, including `register_asynchronous_uri_scheme_protocol` + `tauri::http` for the scoped `senzmedia://` local media streaming protocol — zero extra protocol crates required), `tauri-build` (`2.8.0`)
- `tauri-plugin-log` (`2`), `log` (`0.4`)
- `serde` (`1.0` with `derive`), `serde_json` (`1.0`)
- `rusqlite` (`0.32.1`, `features = ["bundled", "backup"]`) — Embedded SQLite 3 with deterministic bundled engine and online backup API
- `thiserror` (`2`) — Structured `AppError` definitions
- `tokio` (`1`, `rt-multi-thread`, `sync`, `macros`, `fs`, `io-util`, `net`, `process`, `time`) — Non-blocking `spawn_blocking` isolation for SQLite plus async file I/O, DNS/network, `ffprobe` subprocesses, and timeouts for Milestone 2
- `uuid` (`1`, `v4`, `serde`) — Stable UUID identifiers
- `chrono` (`0.4`, `clock`, `std`, `serde`) — ISO-8601 UTC audit timestamps
- `tauri-plugin-dialog` (`2`) — Native macOS `NSOpenPanel` file selection owned by Rust commands (avoids exposing broad dialog/fs plugin permissions to the WebView)
- `sha2` (`0.11`) — Definitive full-file streaming SHA-256 content hashing (64 KiB chunks inside `spawn_blocking`) for duplicate detection and relinking
- `tokio-util` (`0.7`) — `CancellationToken` for cancellable hashing and Stage 4 media downloads
- *Configured in `Cargo.toml` for Milestone 2, Stage 4 (fetched & compiled, wired in Stage 4):*
  - `reqwest` (`0.13`, `default-features = false`, `features = ["rustls", "stream"]`) — Streaming HTTPS client with pure-Rust `rustls` TLS (macOS platform certificate verification) and manual redirect/IP-pinning control
  - `url` (`2`) — Strict RFC 3986 URL parsing and query-parameter redaction
  - `futures-util` (`0.3`) — Async `StreamExt` byte-stream consumption without buffering files in RAM

### Planned Libraries (Not Yet Added)
#### Frontend (`pnpm`)
- `@tauri-apps/plugin-fs` *(deferred — only add if future WebView asset workflows require it; Milestone 2 local file selection stays behind a scoped Rust `tauri-plugin-dialog` command)*

#### Backend (`Cargo.toml`)
- `tauri-plugin-fs` *(deferred until needed for scoped asset workflows)*
- *Overlay Rasterization Candidate (to evaluate in Milestone 5):* Pure-Rust SVG rasterizer (`resvg` / `usvg`) vs. alternative rasterization strategy—not locked until empirical parity & throughput testing.

---

## 4. FFmpeg / FFprobe Strategy & Pre-Packaging Licensing Review

### 4.1 Development & Engine Independence
- **Development Mode:** SenZ Studio uses **locally installed `ffmpeg` and `ffprobe`** binaries discovered on the developer machine (e.g., Homebrew `/opt/homebrew/bin`, `/usr/local/bin`, `PATH`, or a configured settings override), validated at startup/import via `-version`.
- **No Premature Bundling:** FFmpeg binaries are **not** bundled into `src-tauri/` during early development milestones.
- **Distribution Independence:** Rust's `MediaEngine` / `RenderEngine` traits interact with an abstract `BinaryLocator`, keeping filtergraph construction and probing completely independent of whether FFmpeg comes from a local install or a future packaged binary.

### 4.2 Mandatory Pre-Packaging Licensing Review Gate
Before distributing SenZ Studio externally or bundling any FFmpeg/FFprobe binary (Milestone 6/7 packaging):
1. **Build Configuration Audit:** Inspect `ffmpeg -buildconf` to determine whether the candidate build is **LGPL** or **GPL** (`--enable-gpl`, `--enable-nonfree`).
2. **Codec & Linked Library Review:** Evaluate software GPL encoders (`libx264`, `libx265`) vs. LGPL-compatible macOS VideoToolbox hardware encoders (`h264_videotoolbox`, `hevc_videotoolbox`) and audio codecs (`aac` native encoder vs. `libfdk_aac` non-free restrictions).
3. **Distribution & Compliance Obligations:** Document dynamic vs. static linking requirements, source-offer/attribution notices, and macOS code-signing/notarization rules for any distributed binary.

---

## 5. macOS Filesystem Directories

- **Global App Support (`app.db`):** `~/Library/Application Support/com.senzstudio.app/app.db`
- **Project Directories (`project.db`, `project.json`, `assets/`, `backups/`):** Structured per-project directory (default root pending confirmation, e.g., `~/Movies/SenZ Studio Projects/<ProjectDir>/`)
- **Derived Cache (Thumbnails, Waveforms, Proxies):** `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`
- **Logs:** `~/Library/Logs/com.senzstudio.app/`
- **Source Media & Final Exports:** User-controlled locations (external read-only sources; user-chosen `.mp4` destinations).

---

## 6. Toolchain Prerequisites (Developer Machine)

1. **macOS** 13+ (Ventura — *provisional minimum target*) with Xcode Command Line Tools (`xcode-select --install`).
2. **Rust** stable toolchain (`rustup`, `cargo`, `clippy`, `rustfmt`).
3. **Node.js** LTS + **pnpm**.
4. **Local `ffmpeg` and `ffprobe`** installed on the developer machine (e.g., `brew install ffmpeg`) for Milestones 2–6.
