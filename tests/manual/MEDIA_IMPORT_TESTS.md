# Media Import Test Specification (URL + Local Files) — SenZ Studio

**Status:**
- **Current (Milestone 2, Stages 1–3):** Pure client-side URL classification (`mediaImportTypes.ts`), native macOS local file picker + magic-byte validation (`media/format.rs`, `media/local_import.rs`), distribution-independent `BinaryResolver` + non-blocking local `ffprobe` extraction (`media/binary_resolver.rs`, `media/ffprobe.rs`), AND definitive full-file streaming SHA-256 + `project.db` persistence/deduplication/missing-media detection/relinking (`media/hash.rs`, `media/persistence.rs`, `ProjectMediaStrip.tsx`) are implemented and tested.
- **Upcoming (Milestone 2, Stages 4–6):** Direct HTTPS `MediaDownloadManager` with SSRF IP pinning & cancellation (Stage 4), full URL progress/cancel UI integration (Stage 5), and Video Ranking slot DB persistence (`ranking_clips`, Stage 6).

> **Network Test Separation Rule:** Standard unit and CI integration tests (`pnpm test`, `cargo test`) **must never** hit live external internet servers. Backend download tests in Milestone 2 must run against an ephemeral local mock HTTP test server (`127.0.0.1` explicitly allowed only inside an injectable test-only resolver harness, never weakening production SSRF guards). Live-internet manual smoke checks below are explicitly isolated to manual QA only.

---

## 1. Authorized HTTPS Direct-Media URL Import Test Matrix (Milestone 2 Acceptance Cases)

| ID | Category | Test Scenario / Input | Expected Behavior & Assertions | Automated / Manual Layer |
| :--- | :--- | :--- | :--- | :--- |
| **URL-01** | **Valid direct-media URLs** | Accessible `https://.../sample.mp4` (or `.mov`, `.webm`, `.png`, `.mp3`) where user holds rights. | `DirectMediaUrlAdapter` recognizes URL; streams to `<ProjectDir>/assets/imported/<job_id>.part`; verifies MIME + magic bytes + `ffprobe`; atomically renames to `<asset_id>.<ext>`; creates `media_assets` (`storage_mode = 'url_downloaded'`, `source_type = 'url'`); transitions `import_jobs.status` to `completed`. | Rust integration (mock HTTPS server) + Manual |
| **URL-02** | **Invalid & malformed URLs** | Empty string, whitespace, `not-a-url`, missing scheme `example.com/a.mp4`, invalid host `https://` | Rejected before any network I/O; UI displays clear syntax validation message; no `import_jobs` download started; no `.part` files created. | Frontend unit *(active)* + Rust unit |
| **URL-03** | **Unsupported media formats** | Valid HTTPS URL returning `text/html` (HTML page disguised as `.mp4`), `application/octet-stream` binary/executable, or corrupt/truncated file failing magic-byte / `ffprobe` inspection. | Rejected at `Content-Type` allowlist, magic-byte check, or `ffprobe` probe; `.part` file deleted immediately; `import_jobs.status = 'failed'` with structured `AppError::UnsupportedMediaFormat`; asset is **not** inserted into `media_assets`. | Rust integration (mock server) |
| **URL-04** | **Unreachable servers** | DNS NXDOMAIN, TCP connection refused, TLS handshake failure, or connect timeout (`> 10s`). | Fails cleanly within timeout budget; maps to retryable `AppError::NetworkUnreachable` / `AppError::DownloadTimeout`; `import_jobs.status = 'failed'`; UI surfaces clear error + Retry option; UI thread stays responsive. | Rust integration (mock server) |
| **URL-05** | **Download interruption** | Mid-stream TCP reset/EOF, stall timeout, or user clicking **Cancel** (`CancellationToken`) at 40% progress. | Active HTTP stream aborts immediately; partial `<job_id>.part` deleted from `<ProjectDir>/assets/imported/`; `import_jobs.status` set to `'cancelled'` (user cancel) or `'failed'` (drop); zero orphan temp files or dangling `media_assets` rows. | Rust integration (mock server) + Manual |
| **URL-06** | **Redirect handling & unsafe destinations** | (a) Valid HTTPS redirect chain (1–3 hops to public HTTPS media); (b) Redirect loop / `> 5` hops; (c) Redirect downgrading `https://` -> `http://` or `file://`; (d) Initial URL or redirect target resolving to `127.0.0.1`, `::1`, `localhost`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, or DNS-rebinding sequence. | (a) Allowed after re-validating every hop; (b–d) Blocked immediately with `AppError::UnsafeUrlBlocked`; zero bytes written to disk; IP-pinning prevents DNS rebinding between check and TCP connect. | Frontend unit *(active for literals)* + Rust SSRF unit/integration |
| **URL-07** | **File-size limits** | (a) Response declares `Content-Length` exceeding configured max (default `500 MB`); (b) Chunked response omits `Content-Length` and streams past limit. | (a) Rejected before downloading body; (b) Aborted immediately when streamed byte counter crosses limit; `.part` deleted; `AppError::FileTooLarge` surfaced cleanly to UI. | Rust integration (mock server) |
| **URL-08** | **Duplicate imports** | Importing the same accessible direct URL (or identical file `content_hash`) twice into the same project. | Deterministic handling per project policy: either reuses existing `media_assets` record (returning existing asset without duplicating disk storage) or creates a clean distinct copy only if explicitly requested—never corrupting `file_path` or overwriting an in-use asset. | Rust integration (`ProjectDb`) |
| **URL-09** | **Insufficient disk space** | Destination volume lacks free space for `Content-Length` or fails mid-write with `ENOSPC`. | Pre-flight space check (when `Content-Length` known) or write error catches `ENOSPC` cleanly; deletes `.part` file; records `import_jobs.status = 'failed'` with `AppError::InsufficientDiskSpace`; `project.db` remains intact (WAL unaffected). | Rust integration (simulated disk-full error) |
| **URL-10** | **Successful project registration** | Completed direct-URL import end-to-end inside an open project. | File saved at `<ProjectDir>/assets/imported/<asset_uuid>.<ext>` (never using unsanitized remote `Content-Disposition` filename); `media_assets` committed inside `BEGIN IMMEDIATE` transaction with `storage_mode = 'url_downloaded'`, `source_type = 'url'`, sanitized `source_url`, `source_provider = 'direct_media_url'`, `content_hash`, and `ffprobe` dimensions/duration/FPS; thumbnails/waveforms generated into project cache; asset survives project close + reopen; deleting asset removes its project-owned file. | Rust integration (`ProjectDb` + local `ffprobe`) |

---

## 2. Platform Policy & Rights-Compliance Verification

- [ ] Pasting a `youtube.com`, `youtu.be`, `tiktok.com`, or `instagram.com` URL shows the recognized source badge, an honest `"not supported"` / authorization-required explanation, and a tip to use **Local File Import**.
- [ ] `Import` never fakes a download, never spawns `yt-dlp`, never reads browser cookies/profiles, and never circumvents DRM/paywalls/logins.
- [ ] Pasting any URL **never** marks a clip as imported until backend validation + download + `ffprobe` succeeds.

---

## 3. Local-File Import Verification (Milestone 2)

- [ ] Selecting local `.mp4`, `.mov`, `.png`, `.jpg`, `.mp3`, `.wav` files registers `storage_mode = 'external'` in `project.db` without copying large source media into `<ProjectDir>` or SQLite.
- [ ] Original user media files remain read-only and are never modified or deleted when removing an asset or deleting a project.
- [ ] Moving an external source file marks `is_missing = 1` on reopen without deleting timeline clips, and relinking restores it cleanly.
