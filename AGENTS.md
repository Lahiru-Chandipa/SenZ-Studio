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
| [docs/ROADMAP.md](docs/ROADMAP.md) | Milestone 0 through Milestone 6 (v1) and post-v1 extensions |
| [.agent/rules/project-rules.md](.agent/rules/project-rules.md) | Always-on Antigravity enforcement rules |

---

## 4. Current Project State

- **Active Milestone:** Milestone 1 (Steps 1–4: App Shell, Testing Infrastructure, Hybrid SQLite Foundation, Typed IPC Contracts & Project Hub Integration) complete; **Milestone 2** (Dual Media Import — Provider-Based URL + Local Files, Local FFprobe & Caching) next.
- **Codebase Status:** Tauri 2 + React + Vite + TypeScript (`strict`) + Tailwind CSS v4 + `lucide-react` + `zod` + `zustand` desktop shell, Project Hub (`Library` route + Video Ranking `Recently Created` drawer & `Save as Draft` persistence), typed IPC client (`src/lib/{ipc,schemas}/`, `src/stores/projectStore.ts`), Rust project service & thin Tauri commands (`src-tauri/src/{services,commands}/`), non-blocking `rusqlite` (`bundled`, `backup`) hybrid SQLite persistence (`src-tauri/migrations/`, `src-tauri/src/{error.rs, domain/, db/}`), and unified `tests/` suite are implemented and tested. Linter (`pnpm lint`), media import (`media::import`), timeline editing, and FFmpeg modules have **not** been added yet.
