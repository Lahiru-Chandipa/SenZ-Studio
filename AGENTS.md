# AGENTS.md — SenZ Studio Engineering Guide

Welcome to **SenZ Studio**, a local-first, offline-capable macOS desktop video editor built with **Tauri 2, React, TypeScript, Tailwind CSS, Zustand, Zod, Rust, SQLite, FFmpeg, and FFprobe**.

Its primary v1 mission is a fast, complete workflow for creating **ranking-style videos**, backed by a clean modular NLE architecture that grows without rewrites.

---

## 1. Non-Negotiable Constraints

1. **Offline & Local-First:** No SaaS, no mandatory cloud services, no external DB servers (PostgreSQL/Docker).
2. **Media Stays on Disk:** SQLite (`~/Library/Application Support/com.senzstudio.app/senz_studio.db`) stores metadata and timeline structure only. Source video/image/audio files stay in user folders; derived thumbnails, waveforms, and proxies live in `~/Library/Caches/com.senzstudio.app/`.
3. **Integer Microsecond Timebase:** All timeline times (`start_us`, `duration_us`, `source_in_us`, `source_out_us`) use integer microseconds (`i64` in Rust, `number` in TS). Never use floating-point seconds in editing logic or persistence.
4. **Strict Process Boundaries:**
   - React/TS UI owns layout, Zustand stores, undo/redo command history, and interactive preview rendering.
   - Rust owns SQLite transactions/migrations, filesystem safety, FFprobe probing, cache generation, and FFmpeg export rendering.
5. **Zero Unapproved Stack Changes:** Stick to the approved stack in `docs/TECH_STACK.md`.

---

## 2. How Antigravity Must Work in This Repository

Follow the 5-phase engineering loop defined in `docs/DEVELOPMENT_WORKFLOW.md`:

1. **Inspect:** Read the relevant `docs/` files and search existing code before making changes. Never assume a schema or IPC contract—verify it in `src/lib/schemas/` and `src-tauri/src/domain/`.
2. **Plan:** For any task touching multiple layers (UI + IPC + Rust + SQLite), state the exact files, Zod/serde DTO updates, and forward-only SQL migration (`000X_*.sql`) before editing.
3. **Implement:**
   - Keep React components decoupled from raw Tauri `invoke` calls (use `src/lib/ipc/`).
   - Keep `#[tauri::command]` handlers thin; place business logic in `domain/`, `db/`, `media/`, and `render/`.
   - Never use `unwrap()`/`expect()` in Rust production code, `any` in TypeScript, or shell string interpolation for FFmpeg.
   - Follow `docs/DESIGN_SYSTEM.md` tokens and `tabular-nums` for all timecodes.
4. **Test:** Add unit/integration tests for every new invariant (timeline math, migrations, FFmpeg `RenderPlan`). Run all checks (`pnpm typecheck`, `pnpm test`, `cargo fmt --check`, `cargo clippy`, `cargo test`) after your final edit and report exact observed results.
5. **Document:** Update the corresponding `docs/*.md` file whenever you change architecture, schema, UI tokens, or complete a milestone in `docs/ROADMAP.md`.

---

## 3. Documentation Map (Read Before Coding)

| Document | Purpose |
| :--- | :--- |
| [docs/PRODUCT_REQUIREMENTS.md](docs/PRODUCT_REQUIREMENTS.md) | v1 9-step ranking-video workflow, non-functional requirements, out-of-scope rules |
| [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md) | Process boundaries, planned directory layout, data flows, key architectural decisions |
| [docs/TECH_STACK.md](docs/TECH_STACK.md) | Approved stack, anti-stack, planned crates/packages, FFmpeg sidecar strategy |
| [docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md) | SQLite WAL config, ER diagram, table schemas, `properties_json` contract |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Dark NLE color tokens, typography (`tabular-nums`), spacing, track colors |
| [docs/UI_UX_GUIDELINES.md](docs/UI_UX_GUIDELINES.md) | 4-zone NLE layout, ranking-first UX, timeline snapping, macOS shortcuts |
| [docs/CODING_STANDARDS.md](docs/CODING_STANDARDS.md) | TypeScript, React/Zustand, Rust (`AppError`), SQL, and Git commit standards |
| [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md) | 5-phase change workflow and planned repository commands |
| [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md) | Testing pyramid, timeline/DB/FFmpeg invariants, verification gates |
| [docs/SECURITY.md](docs/SECURITY.md) | Tauri 2 capabilities, subprocess escaping, read-only source media safety |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Milestone 0 through Milestone 6 (v1) and post-v1 extensions |
| [.agent/rules/project-rules.md](.agent/rules/project-rules.md) | Always-on Antigravity enforcement rules |

---

## 4. Current Project State

- **Active Milestone:** Milestone 0 (Documentation Foundation) complete.
- **Codebase Status:** Application source code (`package.json`, `src/`, `src-tauri/`) has **not** been initialized yet. Next step is Milestone 1 after user review of open architectural decisions.
