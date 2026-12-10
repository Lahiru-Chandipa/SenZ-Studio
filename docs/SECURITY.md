# Security & Local Privacy — SenZ Studio

**Model:** Offline Local-First macOS Desktop Application  
**Threat Profile:** Local file safety, subprocess injection prevention, WebView privilege isolation, SQLite integrity, and user privacy.

---

## 1. Security Posture

Because SenZ Studio has **no cloud backend, no accounts, and no network API requirement**, its primary security responsibilities are:
1. **Protecting the user's local filesystem** from unintended modification or deletion.
2. **Preventing command/argument injection** when invoking local `ffmpeg` and `ffprobe` executables on media files with arbitrary filenames.
3. **Enforcing Tauri 2 least-privilege capabilities** between the React WebView and Rust backend.
4. **Maintaining strict offline privacy** (no unrequested network calls or telemetry).

---

## 2. Tauri 2 Capability & IPC Hardening

- **Default-Deny Capabilities:** Use Tauri 2 capability manifests (`src-tauri/capabilities/default.json`) scoped strictly to required plugins (`dialog`, `fs`).
- **No Arbitrary Shell Execution:** Never expose generic `sh -c`, shell execution APIs, or arbitrary binary spawning to the frontend. All `ffmpeg` and `ffprobe` invocations occur exclusively inside Rust domain services.
- **Asset Protocol Scoping:** Configure Tauri's `asset://` protocol with explicit scope rules so the WebView can read only:
  - User-imported external media files (registered in `project.db`)
  - `<ProjectDir>/assets/`
  - SenZ Studio's cache directory (`~/Library/Caches/com.senzstudio.app/`)
  — never arbitrary sensitive user directories like `~/.ssh` or `~/Library/Keychains`.
- **No `eval` / Unsafe HTML Injection:**
  - Never render user-supplied text (filenames, ranking titles, project names) via `dangerouslySetInnerHTML`.
  - Keep Content Security Policy (CSP) strict in `tauri.conf.json` (`default-src 'self'`, `media-src 'self' asset: https://asset.localhost`, `img-src 'self' asset: https://asset.localhost data: blob:`, no remote `script-src`).
  - SVG overlays constructed from user text must escape XML entities cleanly and strip scripts/event handlers (never injecting raw user HTML/SVG markup).

---

## 3. Subprocess & FFmpeg Safety

Media filenames frequently contain spaces, quotes, emojis, or shell metacharacters (`;`, `$()`, backticks).

- **Verified Binary Resolution:** In development, Rust resolves `ffmpeg` and `ffprobe` to canonicalized executable paths (from an explicit validated user setting or trusted standard directories/`PATH`) and verifies executable identity (`-version`) before use.
- **Mandatory Argument Arrays:** Always pass arguments to `std::process::Command::new(&resolved_bin)` via `.arg(...)` / `.args([...])`. **Never** concatenate command strings or pass arguments through `/bin/sh -c`.
- **Filtergraph & SVG Safety:**
  - Because overlays use rasterized transparent SVG frames rather than unescaped inline `drawtext` user strings, user ranking text never enters FFmpeg filtergraph syntax directly. Any remaining filter parameters (numeric timestamps, dimensions, file inputs) must be validated/typed in Rust.
- **Path Canonicalization & Overwrite Guards:**
  - Canonicalize paths in Rust before probing, relinking, or rendering.
  - Validate export output paths are writable and never overwrite an active source file, `app.db`, or `project.db`.
- **Bounded Resource Usage:** Terminate active FFmpeg child processes cleanly on export cancellation or app exit (`kill_on_drop` / explicit process cleanup).

---

## 4. Source Media & Database Safety

- **Source Media Is Read-Only:** SenZ Studio must **never** modify, rename, or delete a user's original imported external video, image, or audio files.
- **Parameterized SQL Only:** All SQLite queries in `rusqlite` must use bound parameters (`params![]` or named params). Dynamic string-formatted SQL is forbidden.
- **Safe Directory & Cache Deletion:** Project deletion and cache cleanup must validate canonical paths against the registered `<ProjectDir>` and `~/Library/Caches/com.senzstudio.app/projects/<project_id>/` UUID root—never constructing `remove_dir_all` targets from unvalidated strings.

---

## 5. Privacy & Network Policy

- **Zero Mandatory Network Traffic:** SenZ Studio makes zero outbound HTTP requests during normal editing, previewing, or exporting.
- **No Hidden Telemetry:** Crash logs and diagnostic logs remain strictly local under `~/Library/Logs/com.senzstudio.app/`.
- **Logging Hygiene:** Never log full unrelated filesystem contents; log only project IDs, error codes, and sanitized media technical metadata.

---

## 6. macOS Distribution & Signing Notes (Future Packaging)

- Before any external distribution or bundling of FFmpeg/FFprobe binaries, complete the licensing review in `docs/TECH_STACK.md` §4.2.
- Production `.app` / `.dmg` builds must sign the main binary and any packaged binaries with Hardened Runtime enabled and minimal entitlements.
- Avoid requesting broad macOS TCC permissions (e.g., Full Disk Access); rely on user-initiated `NSOpenPanel` / `NSSavePanel` via `tauri-plugin-dialog` and drag-and-drop grants.
