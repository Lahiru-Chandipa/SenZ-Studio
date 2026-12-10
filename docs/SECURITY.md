# Security & Local Privacy — SenZ Studio

**Model:** Offline Local-First macOS Desktop Application  
**Threat Profile:** Local file safety, subprocess injection prevention, WebView privilege isolation, and user privacy.

---

## 1. Security Posture

Because SenZ Studio has **no cloud backend, no accounts, and no network API requirement**, its primary security responsibilities are:
1. **Protecting the user's local filesystem** from unintended modification or deletion.
2. **Preventing command/argument injection** when invoking `ffmpeg` and `ffprobe` on media files with arbitrary filenames.
3. **Enforcing Tauri 2 least-privilege capabilities** between the React WebView and Rust backend.
4. **Maintaining strict offline privacy** (no unrequested network calls or telemetry).

---

## 2. Tauri 2 Capability & IPC Hardening

- **Default-Deny Capabilities:** Use Tauri 2 capability manifests (`src-tauri/capabilities/default.json`) scoped strictly to required plugins (`dialog`, `fs`, `shell` sidecar permissions).
- **No Arbitrary Shell Execution:** Never expose generic `sh -c` or arbitrary binary execution to the frontend. Only allowlisted `ffmpeg` and `ffprobe` sidecar invocations triggered internally by Rust domain commands are permitted.
- **Asset Protocol Scoping:** Configure Tauri's `asset://` protocol with explicit scope rules so the WebView can read only user-imported media files and SenZ Studio's cache directory (`~/Library/Caches/com.senzstudio.app/`), not arbitrary system files like `~/.ssh`.
- **No `eval` / Unsafe HTML Injection:**
  - Never render user-supplied text (filenames, ranking titles, project names) via `dangerouslySetInnerHTML`.
  - Keep Content Security Policy (CSP) strict in `tauri.conf.json` (`default-src 'self'`, `media-src 'self' asset: https://asset.localhost`, no remote `script-src`).

---

## 3. Subprocess & FFmpeg Safety

Media filenames from the internet frequently contain spaces, quotes, emojis, or shell metacharacters (`;`, `$()`, backticks).

- **Mandatory Argument Arrays:** Always pass arguments to `Command::new(...)` via `.arg(...)` / `.args([...])` in Rust. **Never** concatenate command strings or pass arguments through `/bin/sh -c`.
- **FFmpeg Filtergraph Escaping:** User text rendered inside FFmpeg filters (e.g., `drawtext` if used) must pass through a dedicated Rust escaping utility (escaping `:`, `'`, `\`, `%`, `;`) or be passed via `textfile=` pointing to a controlled UTF-8 temp file rather than inline string interpolation.
- **Path Canonicalization & Extension Checks:**
  - Canonicalize paths in Rust before probing or rendering.
  - Validate export output paths are writable and not pointing into app internals or source files currently open for reading (never overwrite an input file in place).
- **Bounded Resource Usage:** Cancel orphaned FFmpeg child processes when a user cancels an export or closes the application (`kill_on_drop` / explicit process termination on app exit).

---

## 4. Source Media & Database Safety

- **Source Media Is Read-Only:** SenZ Studio must **never** modify, rename, or delete a user's original imported video, image, or audio files.
- **Parameterized SQL Only:** All SQLite queries in Rust must use bound parameters (`?1`, `?2` or named params). Dynamic string-formatted SQL is forbidden.
- **Safe Cache Cleanup:** Project cache deletion must construct paths exclusively from validated UUID `project_id` values under the app's own cache root—never from raw user strings.

---

## 5. Privacy & Network Policy

- **Zero Mandatory Network Traffic:** SenZ Studio makes zero outbound HTTP requests during normal editing, previewing, or exporting.
- **No Hidden Telemetry:** Crash logs and diagnostic logs remain strictly local under `~/Library/Logs/com.senzstudio.app/`.
- **Logging Hygiene:** Never log full filesystem contents or unrelated user directory listings; log only project IDs, error codes, and sanitized media technical metadata.

---

## 6. macOS Distribution & Signing Notes

- Production `.app` / `.dmg` builds must sign the main binary and both `ffmpeg`/`ffprobe` sidecars with Hardened Runtime enabled and minimal entitlements.
- Avoid requesting broad macOS TCC permissions (e.g. Full Disk Access); rely on user-initiated `NSOpenPanel` / `NSSavePanel` via `tauri-plugin-dialog` and drag-and-drop grants.
