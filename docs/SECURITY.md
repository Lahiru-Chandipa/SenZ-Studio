# Security & Local Privacy — SenZ Studio

**Model:** Local-First macOS Desktop Application (Offline Editing Core + Hardened Optional User-Initiated URL Import)  
**Threat Profile:** Local file safety, untrusted URL / SSRF defense, subprocess injection prevention, WebView privilege isolation, SQLite integrity, and user privacy.

---

## 1. Security Posture

Because SenZ Studio has **no cloud backend, no SaaS accounts, and no background network requirements**, its primary security responsibilities are:
1. **Protecting the user's local filesystem** from unintended modification or deletion.
2. **Treating all user-provided media URLs as untrusted input** with strict SSRF, redirect, size, MIME, and file-signature validation.
3. **Preventing command/argument injection** when invoking local `ffmpeg` and `ffprobe` executables on media files with arbitrary names or remote metadata.
4. **Enforcing Tauri 2 least-privilege capabilities** between the React WebView and Rust backend.
5. **Respecting platform access controls & user privacy** (zero credential/cookie scraping, zero DRM/paywall circumvention, zero unrequested network calls or telemetry).

---

## 2. Tauri 2 Capability & IPC Hardening

- **Default-Deny Capabilities:** Use Tauri 2 capability manifests (`src-tauri/capabilities/default.json`) with minimal WebView permissions (`core:default`). Native macOS file picking (`tauri-plugin-dialog`) is orchestrated from Rust commands so the WebView never receives direct broad `fs` or unrestricted dialog privileges.
- **No Arbitrary Shell Execution:** Never expose generic `sh -c`, shell execution APIs, or arbitrary binary spawning to the frontend. All `ffmpeg` and `ffprobe` invocations occur exclusively inside Rust domain services.
- **Scoped Opaque-Token Media Playback Protocol (`senzmedia://`):** Local media playback uses a custom asynchronous Tauri 2 URI scheme protocol (`senzmedia://localhost/<grant_id>`) backed by Rust's default-deny `MediaPlaybackRegistry`—never exposing raw filesystem paths in WebView URLs and never adding broad `fs` plugin permissions:
  - **Finder-Only Frontend Authorization:** Native macOS `NSOpenPanel` selection (`pick_and_validate_local_media`, `import_local_media_files`, `import_and_assign_media_to_ranking_clip`, `relink_media_asset`) is the sole frontend IPC path that can authorize new local media files. `validate_local_media_paths` never mints playback grants, and `create_project_from_ranking_draft` verifies every submitted `media_sources[].file_path` against active Rust-issued `TemporaryDraft` grants before promotion.
  - **Cryptographically Unpredictable Tokens & Strict URI Validation:** 64-hex-char CSPRNG opaque grant tokens (`senzmedia://localhost/<64-hex>`), rejecting missing hosts, unexpected ports, queries, extra path segments, or wrong schemes (`400 Bad Request`).
  - **Trusted Origin & WebView Context Enforcement:** Derives the single trusted app origin from Tauri build/runtime config (`http://localhost:1420` in dev, `tauri://localhost` in production; never wildcard `*`), rejects non-`"main"` webviews and unexpected `Origin` headers with `403 Forbidden` (without `Access-Control-Allow-Origin`), emits exact-origin `Access-Control-Allow-Origin`, `Vary: Origin`, and `Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges` for trusted requests/errors, and deliberately permits absent `Origin` headers on the main webview for native `WKWebView` / `AVFoundation` `<video>`/`<img>` loads that omit `Origin`.
  - **Strict Scope Isolation & Lifecycle Revocation:** Separates `TemporaryDraft` and `Project { project_id }`; opening/creating a project revokes prior project grants and stale `TemporaryDraft` grants (preventing resurrection on close), `issue_temporary_draft_grant` rejects issuance while a project is active under write lock, `close_project` revokes project grants immediately before closing/checkpointing SQLite, and `relink_media_asset` revokes and reissues grants explicitly without discarding errors.
  - **TOCTOU-Hardened Read-Only Access & RFC 9110 Bounded Streaming:** Single-handle canonicalization + read-only open with macOS `O_NOFOLLOW | O_NONBLOCK` + `fstat` (`is_file()`, size, `mtime`, Unix `dev`/`ino`/`ctime`) during grant issuance, pre-read, and post-read; post-read grant re-verification blocking concurrent revocation bypass; `GET`/`HEAD` only (`405`), strict `MediaFormat` MIME allowlist, `HEAD` without `Range` always `200 OK` with full `Content-Length`, images up to `32 MiB` (`200 OK`), bounded `206 Partial Content` (`<= 2 MiB`) for case-insensitive `bytes=` `Range` requests, and `413 Payload Too Large` (`Accept-Ranges: bytes`, never unsolicited `206`) for oversized non-Range `GET` requests.
- **No `eval` / Unsafe HTML Injection:**
  - Never render user-supplied text (filenames, ranking titles, project names) via `dangerouslySetInnerHTML`.
  - Keep Content Security Policy (CSP) strict in `tauri.conf.json` (`default-src 'self'; img-src 'self' senzmedia: data: blob:; media-src 'self' senzmedia: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'`, no remote `script-src`).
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

## 4. Untrusted URL Import & SSRF Security Controls (Planned Milestone 2)

Every user-supplied URL must be treated as **untrusted input** and handled exclusively by Rust's `MediaImportService` / `MediaDownloadManager`:

- **Scheme Enforcement:** Require `https://` by default; reject `file://`, `ftp://`, `data:`, `javascript:`, `gopher:`, and plain `http://` URLs. Never allow URL import to read local files.
- **SSRF & DNS Rebinding Protection:**
  - Configure `reqwest` with `default-features = false` (`rustls` + `stream` only) so implicit system-proxy auto-routing cannot bypass SSRF host/IP checks.
  - Resolve DNS before establishing a TCP/TLS connection and block all loopback (`127.0.0.0/8`, `::1`), RFC1918 private (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local / metadata (`169.254.0.0/16`, `fe80::/10`), multicast, and unique-local IPv6 (`fc00::/7`) addresses.
  - Pin the HTTP client connection to the validated resolved IP address so DNS rebinding cannot redirect the connection to a private host after validation.
- **Redirect Validation:** Enforce a strict maximum redirect limit (e.g., `5` hops) and re-run full HTTPS scheme + DNS/IP SSRF validation on every redirect location.
- **Timeouts & File-Size Limits:**
  - Enforce strict connect timeout (e.g., `10s`), idle/read stall timeout, and total download timeout.
  - Enforce a maximum file-size limit (e.g., `500 MB` default configurable ceiling) via both `Content-Length` pre-check and live streamed byte counting—aborting immediately if exceeded.
- **MIME & Actual File Signature Verification:**
  - Validate HTTP `Content-Type` against an explicit media allowlist (rejecting `text/html`, executables, archives, scripts).
  - Inspect leading magic bytes / container headers (`ftyp`, `EBML`, `RIFF`, `PNG`, `JPEG`, `ID3`, etc.) **and** validate streams via local `ffprobe` before accepting the file.
- **Filename Sanitization & Safe Storage Paths:**
  - Never derive filesystem paths from untrusted remote `Content-Disposition` headers or URL path segments (`../`, null bytes, control chars).
  - Stream into a controlled temporary file (`<ProjectDir>/assets/imported/<job_uuid>.part`) and atomically rename to `<ProjectDir>/assets/imported/<asset_uuid>.<validated_ext>` only after signature + `ffprobe` validation passes. Sanitize display names for UI display only.
- **Cancellation & Error Cleanup:** Cancel active HTTP streams via `CancellationToken` on user cancel or app shutdown, always deleting incomplete `.part` files and mapping network/HTTP/validation errors cleanly to `AppError`.
- **Rights, Anti-Circumvention & Credential Hygiene:**
  - Never circumvent DRM, paywalls, authentication gates, or platform rate limits.
  - Never read browser profiles, session cookies, or system credentials.
  - Never invoke `yt-dlp` or arbitrary shell commands during URL importing.

---

## 5. Source Media & Database Safety

- **External Source Media Is Read-Only:** SenZ Studio must **never** modify, rename, or delete a user's original imported external video, image, or audio files.
- **Project-Owned URL Downloads:** Media acquired via URL import lives exclusively under `<ProjectDir>/assets/imported/` (`storage_mode = 'url_downloaded'`) and is removed cleanly only when the user removes that asset or deletes the project.
- **Parameterized SQL Only:** All SQLite queries in `rusqlite` must use bound parameters (`params![]` or named params). Dynamic string-formatted SQL is forbidden.
- **Safe Directory & Cache Deletion:** Project deletion and cache cleanup must validate canonical paths against the registered `<ProjectDir>` and `~/Library/Caches/com.senzstudio.app/projects/<project_id>/` UUID root—never constructing `remove_dir_all` targets from unvalidated strings.

---

## 6. Privacy & Network Policy

- **Zero Background or Mandatory Network Traffic:** Core editing, local-file import, previewing, and exporting make zero outbound HTTP requests. Outbound network calls occur **only** when the user explicitly initiates a validated URL import.
- **No Hidden Telemetry:** Crash logs and diagnostic logs remain strictly local under `~/Library/Logs/com.senzstudio.app/`.
- **Logging Hygiene:** Never log full unrelated filesystem contents, private tokens, or query-string credentials; sanitize logged URLs (strip query/fragment secrets) and log only project IDs, error codes, and technical metadata.

---

## 7. macOS Distribution & Signing Notes (Future Packaging)

- Before any external distribution or bundling of FFmpeg/FFprobe binaries, complete the licensing review in `docs/TECH_STACK.md` §4.2.
- Production `.app` / `.dmg` builds must sign the main binary and any packaged binaries with Hardened Runtime enabled and minimal entitlements.
- Avoid requesting broad macOS TCC permissions (Full Disk Access, Screen Recording, Accessibility); rely on user-initiated `NSOpenPanel` / `NSSavePanel` via `tauri-plugin-dialog` and drag-and-drop grants.
