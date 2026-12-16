# Testing Strategy — SenZ Studio

**Objective:** Guarantee timeline math precision, hybrid SQLite persistence integrity, reliable local FFprobe/FFmpeg execution, empirically verified preview/export visual consistency, and regression-free UI editing workflows.

---

## 1. Test Directory Structure & Ownership

SenZ Studio uses a single unified `tests/` hierarchy at the repository root wired directly into **Vitest** (`vitest.config.ts`) for frontend tests and **Cargo `[[test]]` targets** (`src-tauri/Cargo.toml`) for Rust backend unit and integration tests—avoiding duplicate test directories:

```text
tests/
├── unit/
│   ├── frontend/                # Vitest + React Testing Library (jsdom) unit & UI tests
│   └── backend/                 # Cargo [[test]] "backend_unit" (Rust unit & isolation tests)
├── integration/
│   ├── database/                # Cargo [[test]] "database_integration" (hybrid SQLite harness)
│   ├── media-import/            # Cargo [[test]] "media_import_integration" (fixtures + URL import)
│   └── rendering/               # Cargo [[test]] "rendering_integration" (FFmpeg RenderPlan harness)
├── e2e/
│   └── workflows/               # Planned E2E specs (Playwright deferred; see e2e/workflows/README.md)
├── fixtures/
│   ├── images/                  # Tiny deterministic PNG fixture (sample-1x1.png)
│   ├── audio/                   # Tiny deterministic PCM WAV fixture (sample-silence.wav)
│   └── videos/                  # Ephemeral synthetic lavfi video generation policy
└── manual/
    ├── UI_CHECKLIST.md          # Native macOS desktop UI & accessibility verification
    ├── VIDEO_RANKING_TESTS.md   # Video Ranking workspace & future editing test plan
    └── MEDIA_IMPORT_TESTS.md    # 10-case authorized HTTPS URL + local import test matrix
```

### Testing Pyramid & Technologies

| Layer | Tools | Scope & Speed |
| :--- | :--- | :--- |
| **Frontend Unit & Component Tests (`tests/unit/frontend/`)** | `vitest`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, `@vitest/coverage-v8` | Navigation registry, URL classification & capability matrix, Zod + typed IPC contract & error normalization tests (`projectIpc`, `rankingIpc`, `playbackIpc`), Milestone 4 Stage 2 pure integer-microsecond trim parsing & End-at duration hardening (`trimTimeValidation`), full-duration timeline scaling, trim-clamped seeking, pointer-drag/keyboard scrubbing & live trim enforcement (`timelineTrimSeeking`), single-click slot-switch playback, `canplay`/`HAVE_FUTURE_DATA` readiness gating, request invalidation & `AbortError` handling (`singleClickSlotPlayback`), strict `0–100%` clip volume & synchronized mute/unmute persistence (`volumeAndMuteControls`), Project Media individual Delete & Delete All with `ConfirmDialog` & draft/project grant revocation (`projectMediaDeletion`), Milestone 4 Stage 3 Main Ranking Preview pure sequence engine (`rankingPreviewSequence`), shared composition layout & Video Height numeric input (`rankingCompositionAndHeight`), single-decoder player & stage canvas (`rankingPreviewPlayer`), integrated `VideoRankingPage` workspace mutual exclusion / lifecycle tests (`mainRankingPreviewWorkspace`), Phase 2D-2–2D-5B-R visual/rich-text/background/editor suites (`phase2d2PreviewCorrections`, `phase2d3VisualRepair`, `phase2d4RichTextAndPerformance`, `phase2d5DataModelAndComposition`, `phase2d5bPreviewRendering`, `phase2d5bRepair`), Main/Clip Settings & Main Title Advanced Editor suites (`mainVideoSettingsRefactor`, `clipSettingsRefactor`, `mainRankingTitleAdvancedEditor`), Stage 1 Performance Foundation render-count & validated-properties caching regression tests (`stage1PerformanceFoundation`), Zustand stores (`useProjectStore`, `useDraftRankingStore`, `usePlaybackStore`), `LibraryPage` Project Hub flows, local media persistence / duplicate reuse / temporary draft / Relink flows, `FeedbackBanner` auto-dismiss tests, Milestone 3 Video Ranking slot UI & project-less draft workflows (`rankingSlotsWorkflow`, `projectlessDraftWorkflow`), Milestone 4 Stage 2 `ClipMonitorPlayer` tests (`clipMonitorPlayer`), and shell/dashboard/Coming Soon UI. Fast (~3.4s, 31 files / 169 tests). |
| **Backend Unit Tests (`tests/unit/backend/` + Rust `#[cfg(test)]`)** | Built-in `cargo test` (`--test backend_unit`) | Crate invariants, isolated temp-directory guards, rational FPS & microsecond timebase validators, `RankingClipProperties` validation bounds, `AppError` IPC payload serialization, project name & folder slug safety validators, local media signature & FFprobe parser invariants, full streaming SHA-256 unit tests, HTTP byte-range parser bounds (`206`/`400`/`416`), strict `MediaFormat` MIME & WKWebView native-preview allowlists, and default macOS `app.db` path checks. |
| **Hybrid Persistence & Migration Integration (`tests/integration/database/`)** | `cargo test --test database_integration` + isolated temp dirs | Hybrid `app.db` & `<ProjectDir>/project.db` layout, migrations (`0001`–`0003`), `BEGIN IMMEDIATE` rollback, WAL checkpoint on close, online backup/restore, `ON DELETE RESTRICT` asset checks, `ProjectService` create/list/open/close/draft-persistence, and `RankingService` idempotent default slot seeding, shared-asset multi-slot independent editing, reordering, safe deletion, reopen restoration, and strict project isolation. |
| **Media Import Integration (`tests/integration/media-import/`)** | `cargo test --test media_import_integration` + `tests/fixtures/` + local mock HTTP server (Milestone 2 deferred) | Milestone 2 local import Stages 1–3 + Milestone 3 ranking/draft flows + Milestone 4, Stage 1 (hardened) active: local signature validation, real local `BinaryResolver` & `ffprobe` probing, full streaming SHA-256 persistence & duplicate detection, `import_jobs` audit tracking, legacy v1 -> v3 migration upgrade, direct in-slot import & deduplication, missing external media detection + SHA-256-verified relinking, atomic `create_project_from_ranking_draft` persistence & rollback, and `senzmedia://` playback transport security/streaming integration tests (large `HEAD` `200`, large image `200`, oversized non-Range `413` with zero unsolicited `206`, case-insensitive `bytes=` `206` ranges, `400`/`403`/`404`/`405`/`416`, exact-origin CORS vs. unexpected origin & non-main webview `403`, Finder-only draft promotion checks, project transition non-resurrection, relink failure/revocation, symlink/FIFO non-blocking & same-length in-place mutation `404 FILE_REPLACED`, `MKV` unsupported-preview fallback, and concurrent requests vs. revocation). Deferred Milestone 2 authorized direct HTTPS URL bounds planned. Never hits live internet servers in CI/unit runs. |
| **Rendering Integration (`tests/integration/rendering/`)** | `cargo test --test rendering_integration` + ephemeral `ffmpeg -f lavfi` fixtures | Isolated render temp dirs, SVG rasterization parity checks, `RenderPlan` argument vectors, short synthetic `.mp4` exports. |
| **End-to-End & Desktop Smoke (`tests/e2e/workflows/`, `tests/manual/`)** | `pnpm tauri dev` + structured manual checklists (`tests/manual/`) | Full macOS native desktop workflows. Playwright is intentionally deferred because macOS WKWebView does not expose CDP / `tauri-driver` natively; Vite-mode Playwright with mocked IPC is documented in `tests/e2e/workflows/README.md` for future milestones. |

### Test Isolation & Network Separation Rules
- Tests must **never** modify real user media, read personal directories, or touch real `~/Library/Application Support/com.senzstudio.app/`.
- Every file-writing test runs inside an isolated RAII `std::env::temp_dir()` folder that removes all temporary files on `Drop`.
- Standard test runs (`pnpm test`, `pnpm test:frontend`, `pnpm test:rust`) must remain **100% offline** with zero external internet dependencies. Any future live-network checks must be explicitly separated as manual or opt-in tests.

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

### 2.4 Provider-Based URL Import & Security Invariants (Deferred Milestone 2 — Direct HTTPS URL Import)
- **Provider Capability Matrix Tests:** Verify `ProviderRegistry` recognizes direct HTTPS media URLs vs. restricted platforms (`youtube`, `tiktok`, `instagram`) vs. unknown URLs without performing network calls, returning explicit `unsupported` / `auth_required` results where downloading is not authorized.
- **SSRF & Untrusted URL Defense Tests:** Assert blocking of `http://`, `file://`, `data:`, `javascript:`, loopback (`127.0.0.1`, `::1`, `localhost`), RFC1918 private IPs (`10.*`, `172.16-31.*`, `192.168.*`), link-local/metadata (`169.254.169.254`), and private redirect hops.
- **Download Bounds & Signature Tests:** Using local mock HTTP test fixtures (never hitting live external internet URLs in unit tests), verify timeout handling, maximum file-size enforcement, MIME + magic-byte rejection of disguised non-media payloads (e.g., HTML served as `.mp4`), safe filename sanitization, cancellation cleanup (deleting `.part` files), and `import_jobs` state transitions in `project.db`.

### 2.5 Local FFmpeg / FFprobe Pipeline Tests
- **No Large Committed Video Blobs:** Tests generate tiny synthetic media (e.g., 1-second 320x240 `color` + `sine` audio via `ffmpeg -f lavfi`) in a temporary directory when local `ffmpeg` is available.
- **RenderPlan Golden Tests:** Rust tests assert the deterministic `RenderPlan` and argument vector produced for multi-track timelines without needing to spawn `ffmpeg` on every unit test.
- **Binary Resolver & Edge-Case Tests:** Verify clear `AppError` reporting if local `ffmpeg`/`ffprobe` is unavailable, and test probing/exporting paths with spaces, apostrophes, Unicode characters, and parentheses.

---

## 3. Executable Test Commands & Verification Gates

### Configured Commands (Verified Active)
| Scope | Command |
| :--- | :--- |
| Complete automated test suite | `pnpm test` (`pnpm test:frontend && pnpm test:rust`) |
| Frontend unit & component tests | `pnpm test:frontend` (`vitest run`) |
| Frontend watch mode | `pnpm test:frontend:watch` (`vitest`) |
| Frontend test coverage (v8) | `pnpm test:frontend:coverage` (`vitest run --coverage`) |
| Rust backend unit tests | `pnpm test:backend` (`cargo test --manifest-path src-tauri/Cargo.toml --lib --bins --test backend_unit`) |
| Rust integration test harnesses | `pnpm test:integration` (`cargo test --manifest-path src-tauri/Cargo.toml --test database_integration --test media_import_integration --test rendering_integration`) |
| Full Rust test suite | `pnpm test:rust` (`cargo test --manifest-path src-tauri/Cargo.toml`) |

### Verification Gates Before Completion
1. `pnpm typecheck` passes with 0 errors (checks `src/`, `tests/unit/frontend/`, and `vitest.config.ts`).
2. `pnpm build` completes cleanly.
3. `pnpm test:frontend` passes with 0 failing tests.
4. `cargo fmt --manifest-path src-tauri/Cargo.toml --check` passes with 0 diffs.
5. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` passes with 0 warnings.
6. `pnpm test:rust` passes with 0 failing tests (any pending-milestone `#[ignore]` integration stubs are reported transparently).
7. For UI/UX changes, verify against `tests/manual/UI_CHECKLIST.md` and `tests/manual/VIDEO_RANKING_TESTS.md` in `pnpm tauri dev`.

### Planned Additional Gates (Upcoming Milestones)
- `pnpm lint` once frontend linter is configured.
- Enabling the remaining ignored Rust integration assertions in `media_import_integration` (Milestone 2) and `rendering_integration` (Milestone 6) as those subsystems land (`database_integration` is now actively passing with 0 ignored tests).
- Optional Vite-mode Playwright E2E suite once typed IPC mocks are established.
