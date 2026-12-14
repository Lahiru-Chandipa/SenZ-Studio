# AGENTS.md — SenZ Studio Engineering Guide

Welcome to **SenZ Studio**, a local-first, offline-capable macOS desktop video editor built with **Tauri 2, React, TypeScript, Tailwind CSS, Zustand, Zod, Rust, SQLite (`rusqlite` bundled), FFmpeg, and FFprobe**.

Its primary v1 mission is a fast, complete workflow for creating **ranking-style videos**, backed by a clean modular NLE architecture that grows without rewrites.

---

## 1. Non-Negotiable Constraints

1. **Offline Core & Local-First:** Core editing, local-file import, previewing, and exporting run completely offline with zero SaaS, no mandatory cloud backend, and no PostgreSQL/Docker. Optional user-initiated **Import from URL** uses a modular, provider-based Rust pipeline (`DirectMediaUrlAdapter` + future authorized adapters only—never circumventing DRM/auth/paywalls, never scraping browser cookies, and never adding `yt-dlp`). Target platform is macOS (**macOS 13+** provisional pending compatibility verification).
2. **Hybrid Storage & External Media:**
   - Global app registry and settings live in `~/Library/Application Support/com.senzstudio.app/app.db`.
   - Each project lives in a structured `<ProjectDir>` with its own `project.db`, `project.json`, `assets/` (including `assets/imported/` for safely downloaded URL media), and `backups/`.
   - Large user-owned external source media files stay in user folders and are referenced by validated path + content hash—never stored as BLOBs in SQLite and never duplicated unnecessarily.
   - Regenerable thumbnails, waveforms, and proxies live in `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`.
3. **Integer Microsecond Timebase:** All timeline times (`start_us`, `duration_us`, `source_in_us`, `source_out_us`, transition durations) use integer microseconds (`i64` in Rust, `number` in TS) paired with rational FPS (`fps_num`, `fps_den`). Never use floating-point seconds in editing logic or persistence.
4. **Non-Blocking `rusqlite` (`bundled`) Discipline:** Run all SQLite operations off the UI/async reactor thread (`tokio::task::spawn_blocking` or dedicated DB worker), use `BEGIN IMMEDIATE` for writes, enable `PRAGMA foreign_keys = ON` + `WAL`, run `wal_checkpoint(TRUNCATE)` on project close, and map errors to `AppError`.
5. **Shared Composition & Overlay Consistency:** Preview and export must read from the same canonical composition and overlay visual definitions (evaluating an SVG-based overlay pipeline rasterized into transparent frames for FFmpeg). Never claim pixel parity without empirical visual tests.
6. **Distribution-Independent Local FFmpeg:** Use locally installed `ffmpeg` and `ffprobe` during development behind a Rust `BinaryResolver`/`RenderEngine` abstraction. Do not bundle FFmpeg binaries until the pre-packaging licensing review is complete.
7. **Strict Process Boundaries & Approved Stack:**
   - React/TS UI owns layout, Zustand stores, undo/redo command history, and interactive preview rendering.
   - Rust owns SQLite transactions/migrations, filesystem safety, FFprobe probing, cache generation, SVG rasterization, and FFmpeg export rendering.
   - Stick to the approved stack in `docs/TECH_STACK.md`.

---

## 2. How Antigravity Must Work in This Repository

Follow the 5-phase engineering loop defined in `docs/DEVELOPMENT_WORKFLOW.md`:

1. **Inspect:** Read the relevant `docs/` files and search existing code before making changes. Never assume a schema or IPC contract—verify it in `src/lib/schemas/` and `src-tauri/src/domain/`.
2. **Plan:** For any task touching multiple layers (UI + IPC + Rust + SQLite), state the exact files, Zod/serde DTO updates, and forward-only SQL migration (`migrations/global/000X_*.sql` or `migrations/project/000X_*.sql`) before editing.
3. **Implement:**
   - Keep React components decoupled from raw Tauri `invoke` calls (use `src/lib/ipc/`).
   - Keep `#[tauri::command]` handlers thin; place business logic in `domain/`, `db/`, `media/`, and `render/`.
   - Never use `unwrap()`/`expect()` in Rust production code, `any` in TypeScript, or shell string interpolation (`sh -c`) for FFmpeg.
   - Follow `docs/DESIGN_SYSTEM.md` tokens and `tabular-nums` for all timecodes.
4. **Test:** Add unit/integration tests for every new invariant (timeline math, hybrid DB migrations/backups, SVG overlay parity, FFmpeg `RenderPlan`). Run all checks (`pnpm typecheck`, `pnpm test`, `cargo fmt --check`, `cargo clippy`, `cargo test`) after your final edit and report exact observed results.
5. **Document:** Update the corresponding `docs/*.md` file whenever you change architecture, schema, UI tokens, or complete a milestone in `docs/ROADMAP.md`.

---

## 3. Documentation Map (Read Before Coding)

| Document | Purpose |
| :--- | :--- |
| [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | v1 9-step ranking-video workflow, non-functional requirements, out-of-scope rules |
| [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) | Process boundaries, hybrid storage lifecycle, shared composition/SVG pipeline, layout |
| [docs/TECH_STACK.md](docs/TECH_STACK.md) | Approved stack, `rusqlite` bundled, local FFmpeg dev policy, licensing review gate |
| [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | `app.db` & `project.db` schemas, `rusqlite` lifecycle/tx/errors, WAL & backups |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Dark NLE color tokens, typography (`tabular-nums`), spacing, track colors |
| [docs/UI_UX_GUIDELINES.md](docs/UI_UX_GUIDELINES.md) | 4-zone NLE layout, ranking-first UX, timeline snapping, macOS shortcuts |
| [docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md) | TypeScript, React/Zustand, Rust (`AppError`, blocking DB), SQL, Git standards |
| [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) | 5-phase change workflow and planned repository commands |
| [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md) | Testing pyramid, timeline/hybrid-DB/SVG-parity/FFmpeg invariants, verification gates |
| [docs/SECURITY.md](docs/SECURITY.md) | Tauri 2 capabilities, local FFmpeg execution safety, read-only source media safety |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Canonical 7-milestone roadmap (Milestone 1 Foundation through Milestone 7 Polishing & Release) |
| [.agent/rules/project-rules.md](.agent/rules/project-rules.md) | Always-on Antigravity enforcement rules |

---

## 4. Current Project State

- **Completed Milestones:**
  - **Milestone 1 — Foundation:** Complete (Tauri 2 shell, navigation, unified `tests/` suite, hybrid `app.db`/`project.db` via `rusqlite`, typed IPC, Project Hub).
  - **Milestone 2 — Media Import:** Local import Stages 1–3 complete (Finder selection, `BinaryResolver`/`ffprobe` probing, full streaming SHA-256 deduplication, SQLite persistence & relinking); optional direct HTTPS downloader deferred.
  - **Milestone 3 — Ranking Slots & Draft Workflow:** Complete (`project.db` schema v3, `RankingService`, collapsible `ProjectMediaStrip`, in-slot `ProjectMediaPicker` & `Browse Files`, independent per-slot settings, project-less `draftRankingStore`, atomic `create_project_from_ranking_draft`).
- **Active Milestone — Milestone 4: Video Preview & Playback:**
  - **Stage 1 (Complete & Security-Hardened):** Custom opaque-token `senzmedia://localhost/<grant_id>` async Tauri protocol (`src-tauri/src/media/playback.rs`).
  - **Stage 2 (Complete & Manually Verified on macOS):** Clip Monitor Controls (`ClipMonitorPlayer`, `useMediaPlaybackSource`, `usePlaybackStore`), verified live in macOS WKWebView (`MP4`, `MOV`, pause, seeking, trim boundaries, volume, slot switching, and 1.15 GB streaming).
  - **Stage 2 Bug-Fix Pass Progress:**
    - **Part 1 — Complete and manually verified (hardened):** Exact integer-microsecond decimal parsing, authoritative `max` attributes on Start/End inputs, live validation + input revert on overflow (never retaining or persisting values > source duration), draft-store duration guards, and clamping of legacy invalid saved values (`src/lib/time/trimTime.ts`, `RankingClipCard.tsx`, `draftRankingStore.ts`, `tests/unit/frontend/trimTimeValidation.test.tsx`).
    - **Part 2 — Complete and manually verified on macOS:** Full-duration timeline scaling (`0..sourceDurationUs`), strict `[trimStartUs, trimEndUs]` seek clamping across Clip Monitor & trimming timeline, pointer-drag & keyboard timeline scrubbing with listener cleanup, and live trim-boundary enforcement during active playback (`tests/unit/frontend/timelineTrimSeeking.test.tsx`; all 9 manual macOS verification tests passed).
    - **Part 3 — Complete and manually verified on macOS:** Single-click playback after switching ranking slots via single global monotonic `pendingPlayRequest` in `playbackStore.ts`, playable-data readiness gating (`canplay` / `readyState >= HTMLMediaElement.HAVE_FUTURE_DATA` for video/audio, `onLoad` for images — never `loadedmetadata` alone), exact trim-start application, request-identity cancellation across slot switches / asset replacement / source change / Pause / error / unmount, and silent `AbortError` handling (`tests/unit/frontend/singleClickSlotPlayback.test.tsx`).
    - **Stage 2 Remaining Fixes — Complete and manually verified on macOS:** Strict `0–100%` clip volume across UI/Zod/stores/Rust (with legacy `> 1.0` DB clamp-on-read, keeping future `voiceover_volume`/`sfx_gain` unchanged) + dedicated synchronized Mute/Unmute button beside the Volume slider preserving pre-mute volume across mute/unmute and project reopen (`tests/unit/frontend/volumeAndMuteControls.test.tsx`); Project Media individual Delete and Delete All with accessible `ConfirmDialog`, affected-slot disclosure & atomic unassignment, playback-grant revocation preserving `active_project_id`, temporary-draft support, and zero external disk file deletion (`tests/unit/frontend/projectMediaDeletion.test.tsx`, `tests/integration/media-import/media_import_integration.rs`). *(Project Media Rename remains pending future approval.)*
  - **Stage 3 (Phases 2A–2D-4, Stages 2D-5A, 2D-5B & 2D-5B-R Complete & Automated-Tested — Awaiting Manual macOS Verification):** Main Ranking Preview integrated into the Video Ranking workspace (`src/lib/composition/{rankingComposition.ts,rankingPreviewSequence.ts,richText.ts}`, `src/components/ui/{NumericStepper.tsx,RichTextDisplay.tsx,RichTextOverlayEditor.tsx}`, `src/features/video-ranking/{BlurredCanvasBackground.tsx,mediaPlaybackHelpers.ts,useRankingPreviewPlayer.ts,RankingPreviewStage.tsx,RankingPreviewPanel.tsx,VideoRankingPage.tsx,GeneralSettingsSection.tsx,PlaybackOrderSection.tsx,RankingTitleSection.tsx,RankingClipConfigTabs.tsx,RankingClipCard.tsx}`, `src/stores/{playbackStore.ts,projectStore.ts,draftRankingStore.ts}`, `src-tauri/src/{domain/ranking.rs,services/project_service.rs,services/ranking_service.rs,db/project_db.rs}`). Delivers full assembled sequential playback over existing `senzmedia://` grants with persistent single-`<video>` decoder reuse, synchronous descriptor cache reads, sequence-wide metadata-only pre-resolution, 300ms debounced buffering, and primitive-keyed playback decoupling; single-decoder Canvas Background effects (`Blurred` / `Solid` / `Original`, calibrated Gaussian blur sigma, `object-cover` fill, WKWebView `preload="auto"` Frame 0 decoding in Blurred mode, transient `pause`/`emptied` transition recovery & `segmentTransitionNonce` same-asset redraws) controllable globally in `GeneralSettingsSection.tsx` and optionally overridden per clip in `RankingClipConfigTabs.tsx` (`Background` tab); independent Ranking-Number Panel showing all configured slots `1..N` even when unassigned with global inheritance and per-clip typography/panel overrides; full editable multi-line per-word rich-text **Clip Label** editor in `RankingClipConfigTabs.tsx` (`Video Title` tab, defaulting to `Rank clip NN` with alignment, emoji, Undo/Redo, Reset Label, Reset Formatting, live in-memory preview sync via `patchRankingSlotLocal`, and 350ms debounced SQLite commits) + multi-line rich-text **Video Ranking Title** (`RichTextDocument` v1, zero HTML storage / zero `dangerouslySetInnerHTML`); uncapped preview scaling (`96px`/`120px`/`200%`); crisp native CSS text stroke (`-webkit-text-stroke` + `paint-order: stroke fill`); `object-contain` scaling across `9:16`/`16:9`/`1:1`; single-owner mutual exclusion (`activePlaybackSurface`) with Clip Monitor; and safe lifecycle invalidation (`tests/unit/frontend/{rankingPreviewSequence.test.ts,rankingCompositionAndHeight.test.tsx,rankingPreviewPlayer.test.tsx,mainRankingPreviewWorkspace.test.tsx,phase2d2PreviewCorrections.test.tsx,phase2d3VisualRepair.test.tsx,phase2d4RichTextAndPerformance.test.tsx,phase2d5DataModelAndComposition.test.ts,phase2d5bPreviewRendering.test.tsx,phase2d5bRepair.test.tsx}`). *(Stage 2D-5C drag/resize pending future approval.)*
  - **Stage 4 (Upcoming):** Cross-workflow playback synchronization, verification, and manual macOS QA sign-off.
- **Upcoming Milestones:** **Milestone 5 — Video Composition** (multi-track timeline, shared composition core, audio mixing, SVG overlay parity), **Milestone 6 — Video Rendering & Export** (local FFmpeg export pipeline & licensing gate), and **Milestone 7 — Polishing & Release** (packaging, hardware encoding, signing/notarization, templates).
- **Codebase Status:** Tauri 2 + React + Vite + TypeScript (`strict`) + Tailwind CSS v4 + `lucide-react` + `zod` + `zustand` desktop shell, Project Hub, Video Ranking workspace (active project & project-less temporary draft with atomic `create_project_from_ranking_draft`, interactive selected-slot `ClipMonitorPlayer` and assembled sequential `RankingPreviewPanel` wired to `senzmedia://`), typed IPC client (`src/lib/{ipc,schemas}/{time,project,media,ranking,playback}.ts`, `src/lib/time/trimTime.ts`, `src/lib/composition/rankingPreviewSequence.ts`, `src/stores/{projectStore.ts,draftRankingStore.ts,playbackStore.ts}`), Rust project & ranking services (`src-tauri/src/services/{project_service.rs,ranking_service.rs}`), local media import/probe/hash/persistence/playback (`src-tauri/src/media/{format.rs,local_import.rs,binary_resolver.rs,ffprobe.rs,hash.rs,persistence.rs,playback.rs}`), thin commands (`src-tauri/src/commands/{project.rs,media.rs,ranking.rs}`), hybrid `rusqlite` persistence (`project.db` schema v3), and unified `tests/` suite are implemented and tested. Project Media Rename, optional direct HTTPS downloading (M2 deferred), Video Composition (M5), Video Rendering & Export (M6), and Polishing & Release (M7) have **not** been implemented yet.
