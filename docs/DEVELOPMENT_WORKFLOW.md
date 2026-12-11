# Development Workflow — SenZ Studio

**Audience:** Human Engineers & Antigravity AI Agents  
**Package Manager:** `pnpm` | **Native Build:** Cargo + Tauri 2 CLI | **VCS:** Git

---

## 1. Change Lifecycle (Inspect -> Plan -> Implement -> Test -> Document)

Every non-trivial feature, bug fix, or architectural change follows a disciplined 5-phase loop:

### Phase 1: Inspect
1. Read the relevant domain docs in `docs/` (`SYSTEM_ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `CODING_STANDARDS.md`, `DESIGN_SYSTEM.md`) before touching code.
2. Search and inspect existing TypeScript schemas, Zustand stores, Rust commands, and SQLite migrations (`migrations/global/` and `migrations/project/`) to understand current contracts.
3. Verify whether a change crosses the IPC boundary (TypeScript <-> Rust), modifies persisted SQLite schemas, or affects the shared composition/SVG overlay model.

### Phase 2: Plan
1. Define the exact scope: which files, schemas, migrations, and tests are impacted.
2. If the change alters IPC payloads, `properties_json`, or composition definitions, design the Zod schema and Rust `serde` structs together before coding.
3. If the change modifies SQLite structure, plan a forward-only numbered migration in the appropriate directory (`src-tauri/migrations/global/000X_*.sql` or `src-tauri/migrations/project/000X_*.sql`)—never edit already-shipped migration files.
4. For multi-file or architectural work, write a brief checklist/plan before editing.

### Phase 3: Implement
1. Keep changes modular and strictly scoped to the current milestone/task.
2. Maintain strict parity between:
   - `src/lib/schemas/` (Zod) and `src-tauri/src/domain/` (`serde`)
   - Shared composition/SVG overlay definitions across preview (`src/lib/composition/`) and export (`src-tauri/src/render/`)
   - UI tokens (`src/styles/tokens.css`) and `docs/DESIGN_SYSTEM.md`
3. Keep all `rusqlite` work off the UI/async reactor thread via `spawn_blocking` or dedicated DB worker threads, and invoke local `ffmpeg`/`ffprobe` solely via `Command::args([...])`.
4. Run incremental typechecks and compiler checks while working (`pnpm tsc --noEmit`, `cargo check`).

### Phase 4: Test & Verify
1. Write or update unit/integration tests alongside the implementation (see `docs/TESTING_STRATEGY.md`).
2. Run the full verification suite before concluding:
   - Frontend: typecheck + lint + Vitest unit/component tests
   - Backend: `cargo fmt --check` + `cargo clippy --all-targets -- -D warnings` + `cargo test`
   - Visual/export verification in Tauri dev build (`pnpm tauri dev`) when UI, SVG overlays, IPC, or FFmpeg behavior changes.

### Phase 5: Document
1. Update `docs/` whenever an architectural boundary, database table, IPC contract, design token, or milestone status changes.
2. Keep docstrings and inline comments focused on **why** (invariants, FFmpeg quirks, edge-case guards), not obvious syntax.
3. Record clean Conventional Commits in Git.

---

## 2. Repository Commands

> **Note:** Local `ffmpeg` and `ffprobe` must be installed on the developer machine for Milestones 2–6.

### Active Commands (Configured Now)
| Task | Command |
| :--- | :--- |
| Install JS dependencies | `pnpm install` |
| Fetch/update Rust dependencies | `cargo fetch --manifest-path src-tauri/Cargo.toml` |
| Start Vite dev server only | `pnpm dev` |
| Start Tauri + Vite desktop app | `pnpm tauri dev` |
| TypeScript strict check | `pnpm typecheck` (`tsc --noEmit`) |
| Typecheck + production Vite build | `pnpm build` |
| Complete test suite (frontend + Rust) | `pnpm test` |
| Frontend unit & component tests | `pnpm test:frontend` (`vitest run`) |
| Frontend test watch mode | `pnpm test:frontend:watch` (`vitest`) |
| Frontend coverage report | `pnpm test:frontend:coverage` (`vitest run --coverage`) |
| Rust backend unit tests | `pnpm test:backend` |
| Rust integration test harnesses | `pnpm test:integration` |
| Full Rust test suite | `pnpm test:rust` (`cargo test --manifest-path src-tauri/Cargo.toml`) |
| Rust format check | `cargo fmt --manifest-path src-tauri/Cargo.toml --check` |
| Rust lint | `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` |
| Development macOS bundle | `pnpm tauri build` |

### Planned Commands (Upcoming Milestones)
- `pnpm lint` — ESLint / Biome frontend linting (not yet configured)
- E2E automation command — Deferred until typed IPC mocking supports Vite-mode Playwright cleanly (see `tests/e2e/workflows/README.md`)

---

## 3. Branching & PR Hygiene

- `main`: Always buildable, passes `typecheck`, `vitest`, `clippy`, and `cargo test`.
- Feature branches: `feat/<milestone-or-topic>` (e.g., `feat/m1-hybrid-project-hub`, `fix/timeline-snap-edge`).
- Avoid committing temporary renders, large sample videos, `.db` files, or generated cache artifacts (enforce via `.gitignore`).
