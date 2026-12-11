# Testing Strategy — SenZ Studio

**Objective:** Guarantee timeline math precision, hybrid SQLite persistence integrity, reliable local FFprobe/FFmpeg execution, empirically verified preview/export visual consistency, and regression-free UI editing workflows.

---

## 1. Testing Pyramid & Ownership

| Layer | Tools | Scope & Speed |
| :--- | :--- | :--- |
| **Pure Domain Unit Tests (TS & Rust)** | `vitest`, `cargo test` | Timecode math, frame snapping, timeline trim/split/overlap validation, shared composition evaluation at time `t`, FFmpeg `RenderPlan` generation. Fast (<1s). |
| **Hybrid Persistence & Migration Tests (Rust)** | `cargo test` + temp-dir SQLite (`rusqlite` bundled) | Running `migrations/global/` (`app.db`) and `migrations/project/` (`project.db`), `BEGIN IMMEDIATE` rollback, WAL checkpoint on close, online backup snapshots, `ON DELETE RESTRICT` asset checks. |
| **SVG Overlay & Visual Parity Tests** | `vitest`, `cargo test` + rasterized frame pixel-diff checks | Verifying SVG template generation from shared `properties_json`, transparent RGBA/PNG rasterization, font fallback behavior, and visual similarity against WebView preview snapshots. |
| **Media & Render Integration Tests (Rust)** | `cargo test` + tiny synthetic fixtures (`ffmpeg -f lavfi`) | Local `BinaryResolver`, probing real media with local `ffprobe`, generating thumbnails/waveforms, executing short 1–2s `ffmpeg` test exports with rasterized overlay frames and verifying output streams. |
| **Frontend Component & Store Tests (TS)** | `vitest` + `@testing-library/react` | Zustand store actions + Undo/Redo stack, Zod schema validation, Inspector & Ranking builder state transitions. |
| **Desktop E2E Smoke Verification** | Tauri dev build + manual / scripted checklists | Full 9-step v1 workflow on macOS (create -> import -> arrange -> rank -> export -> play output + backup/relink checks). |

---

## 2. Critical Invariants Every Test Suite Must Protect

### 2.1 Timeline & Timebase Invariants
- `start_us >= 0`, `duration_us > 0`, `source_in_us >= 0`, `source_out_us >= source_in_us`.
- Splitting a clip at `split_us` preserves exact total duration (`left.duration_us + right.duration_us == original.duration_us`) with zero 1-microsecond gaps or overlaps.
- Frame snapping is idempotent: `snapToFrame(snapToFrame(t, fps), fps) === snapToFrame(t, fps)`.
- Undo followed by Redo restores bit-for-bit identical timeline state.

### 2.2 Hybrid SQLite Integrity (`GlobalDb` & `ProjectDb`)
- Both `migrations/global/` and `migrations/project/` apply cleanly on fresh databases (`0001_*` -> latest).
- Opening/closing/switching projects checkpoints WAL (`PRAGMA wal_checkpoint(TRUNCATE)`) cleanly without locked handles.
- Failed multi-step mutations roll back atomically inside `BEGIN IMMEDIATE` transactions.
- Online backup creates a readable, integrity-checked (`PRAGMA integrity_check`) copy inside `<ProjectDir>/backups/`.
- Deleting a `media_asset` still referenced by a `timeline_item` returns structured `AppError::AssetInUse`.
- Moving an external media file marks `is_missing = 1` on open/check without deleting timeline items, and relinking restores playback cleanly.

### 2.3 Preview / Export Consistency & SVG Parity
- **No Unverified Parity Claims:** Automated tests must compare representative ranking badges and text overlays rendered in preview against rasterized transparent export frames (testing alignment, bounding boxes, opacity, font metrics, and alpha edges) and report measurable discrepancies before Milestone 6 sign-off.
- **Shared Model Serialization:** Round-trip Zod (TS) ↔ `serde` (Rust) contract tests ensure composition DTOs and `properties_json` never diverge.

### 2.4 Provider-Based URL Import & Security Invariants (Planned Milestone 2)
- **Provider Capability Matrix Tests:** Verify `ProviderRegistry` recognizes direct HTTPS media URLs vs. restricted platforms (`youtube`, `tiktok`, `instagram`) vs. unknown URLs without performing network calls, returning explicit `unsupported` / `auth_required` results where downloading is not authorized.
- **SSRF & Untrusted URL Defense Tests:** Assert blocking of `http://`, `file://`, `data:`, `javascript:`, loopback (`127.0.0.1`, `::1`, `localhost`), RFC1918 private IPs (`10.*`, `172.16-31.*`, `192.168.*`), link-local/metadata (`169.254.169.254`), and private redirect hops.
- **Download Bounds & Signature Tests:** Using local mock HTTP test fixtures (never hitting live external internet URLs in unit tests), verify timeout handling, maximum file-size enforcement, MIME + magic-byte rejection of disguised non-media payloads (e.g., HTML served as `.mp4`), safe filename sanitization, cancellation cleanup (deleting `.part` files), and `import_jobs` state transitions in `project.db`.

### 2.5 Local FFmpeg / FFprobe Pipeline Tests
- **No Large Committed Video Blobs:** Tests generate tiny synthetic media (e.g., 1-second 320x240 `color` + `sine` audio via `ffmpeg -f lavfi`) in a temporary directory when local `ffmpeg` is available.
- **RenderPlan Golden Tests:** Rust tests assert the deterministic `RenderPlan` and argument vector produced for multi-track timelines without needing to spawn `ffmpeg` on every unit test.
- **Binary Resolver & Edge-Case Tests:** Verify clear `AppError` reporting if local `ffmpeg`/`ffprobe` is unavailable, and test probing/exporting paths with spaces, apostrophes, Unicode characters, and parentheses.

---

## 3. Verification Gates Before Completion

### Active Checks (Current Scaffold)
1. `pnpm typecheck` passes with 0 errors.
2. `pnpm build` completes cleanly.
3. `cargo fmt --manifest-path src-tauri/Cargo.toml --check` passes with 0 diffs.
4. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` passes with 0 warnings.
5. `cargo test --manifest-path src-tauri/Cargo.toml` passes with 0 failures.
6. `pnpm tauri dev` launches the native macOS desktop window cleanly.

### Planned Additional Gates (As Modules Are Added)
- `pnpm lint` and `pnpm test` (`vitest`) once linting and frontend test tooling are installed.
- SQLite migration/backup tests, SVG overlay parity checks, and local FFmpeg export verification.
