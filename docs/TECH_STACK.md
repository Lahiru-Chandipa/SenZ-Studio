# Technology Stack — SenZ Studio

**Status:** Locked Foundation Decisions  
**Target Environment:** macOS (Apple Silicon `arm64` & Intel `x86_64`)

---

## 1. Approved Technology Matrix

| Layer | Technology | Role & Justification |
| :--- | :--- | :--- |
| **Desktop Framework** | **Tauri 2** | Native macOS windowing, scoped filesystem/dialog APIs, sidecar process management, and Rust-to-WebView IPC with minimal memory footprint. |
| **Frontend UI** | **React** (TypeScript) | Component-driven editor workspace (Media Bin, Timeline, Inspector, Preview) with mature ecosystem support. |
| **Build Tool** | **Vite** | Sub-second HMR during development and optimized production bundling for the Tauri WebView. |
| **Language (Frontend)** | **TypeScript** (`strict: true`) | Compile-time safety across complex timeline geometry, timecode math, and IPC DTO contracts. |
| **Styling** | **Tailwind CSS** | Utility-first styling paired with CSS custom properties for a tight, consistent dark desktop-editor design system. |
| **State Management** | **Zustand** | Lightweight, selector-based reactive store that avoids unnecessary React re-renders during 60fps playhead scrubbing. |
| **Schema Validation** | **Zod** | Runtime validation at IPC boundaries, imported JSON presets, and form inputs—mirroring Rust `serde` types. |
| **Native Backend** | **Rust** (stable toolchain) | Memory-safe concurrency for SQLite transactions, filesystem operations, FFprobe parsing, and FFmpeg job orchestration. |
| **Database** | **SQLite** (embedded, WAL mode) | Zero-configuration local relational persistence for projects, tracks, clips, overlays, and export history. |
| **Video Processing** | **FFmpeg** (bundled sidecar) | Authoritative offline rendering, proxy transcoding, thumbnail extraction, and audio mixing. |
| **Media Metadata** | **FFprobe** (bundled sidecar) | Accurate stream inspection (codecs, dimensions, rational FPS, duration, audio layout) on import. |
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

---

## 3. Key Supporting Libraries (Planned)

> Exact versions will be locked in `package.json` and `Cargo.toml` during Milestone 1 initialization.

### Frontend (`pnpm`)
- `@tauri-apps/api` & `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs` (scoped Tauri 2 plugins)
- `lucide-react` — Crisp, uniform 1.5px stroke iconography suitable for dense dark NLE toolbars
- `@tanstack/react-virtual` (if needed for large Media Bins)
- `vitest` + `@testing-library/react` + `jsdom` — Unit and UI component tests

### Backend (`Cargo.toml`)
- `tauri` (v2) + `tauri-plugin-dialog` + `tauri-plugin-fs` + `tauri-plugin-shell` (for controlled sidecar execution)
- `serde` & `serde_json` — Typed IPC serialization & versioned JSON property blobs
- `rusqlite` (with `bundled` feature recommended; see Open Decisions) — Embedded SQLite without system library drift
- `thiserror` — Ergonomic structured `AppError` definitions
- `tokio` — Async task coordination for background media probing, thumbnailing, and FFmpeg progress streaming
- `uuid` — Stable UUIDv4/v7 identifiers for projects, tracks, items, and assets
- `sha2` — Fast partial content hashing for media asset fingerprinting and relink detection

---

## 4. External Binaries & macOS Integration

### FFmpeg & FFprobe Sidecars
- Bundled per target triple in `src-tauri/binaries/`:
  - `ffmpeg-aarch64-apple-darwin`
  - `ffprobe-aarch64-apple-darwin`
  - (and `x86_64-apple-darwin` when building Universal/Intel targets)
- **Why Sidecars:** Users must never be instructed to install Homebrew or FFmpeg manually. Bundled sidecars guarantee deterministic filter syntax and codec availability.
- **macOS Code Signing & Gatekeeper:** Sidecar binaries must be signed alongside the `.app` bundle during release packaging (`codesign` + notarization).

### macOS Filesystem Directories
- **Application Data (SQLite DB):** `~/Library/Application Support/com.senzstudio.app/senz_studio.db`
- **Cache (Thumbnails, Waveforms, Proxies):** `~/Library/Caches/com.senzstudio.app/`
- **Logs:** `~/Library/Logs/com.senzstudio.app/`
- **Source Media & Exports:** User-controlled locations (e.g., `~/Movies/SenZ Studio Exports/`).

---

## 5. Toolchain Prerequisites (Developer Machine)

1. **macOS** 13+ (Ventura or newer recommended) with Xcode Command Line Tools (`xcode-select --install`).
2. **Rust** stable toolchain (`rustup`, `cargo`, `clippy`, `rustfmt`).
3. **Node.js** LTS + **pnpm** (`corepack enable` or standalone `pnpm`).
4. **Local FFmpeg/FFprobe** available for dev/sidecar staging scripts.
