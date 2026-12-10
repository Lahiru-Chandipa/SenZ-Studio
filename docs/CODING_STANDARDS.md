# Coding Standards — SenZ Studio

**Languages:** TypeScript (React frontend), Rust (Tauri 2 backend), SQL (SQLite migrations)  
**Guiding Principle:** Predictable, strongly typed, modular code that treats timeline timing, database durability, and media processing as safety-critical domains.

---

## 1. General Engineering Standards

1. **Modularity Over Monoliths:** Organize frontend code by feature (`src/features/<domain>`) and backend code by layer/domain (`commands/`, `db/`, `media/`, `render/`, `domain/`). Keep files focused (~300 lines soft cap; split when responsibilities diverge).
2. **No Silent Failures:** Errors must be typed, contextualized, logged, and surfaced cleanly to the user. Never swallow exceptions with empty `catch {}` blocks.
3. **Single Source of Truth for Time:** Never represent timeline time in floating-point seconds inside persisted state or editing logic. Always use integer microseconds (`number` safe up to ~285 years in JS `MAX_SAFE_INTEGER`, `i64` in Rust) with suffixes `_us` (e.g., `start_us`, `duration_us`, `source_in_us`).
4. **Shared Visual Composition Contracts:** Never duplicate layout, transform, or ranking-badge styling defaults independently in preview React components and Rust export compilers; both must derive from the shared composition schema (`properties_json` / `Composition` DTOs).
5. **No Cross-Layer Leakage:**
   - React components must not call `@tauri-apps/api/core` (`invoke`) directly; use `src/lib/ipc/` client functions.
   - Tauri `#[tauri::command]` functions must stay thin: validate input, call domain/service functions, map errors, return DTOs. No raw SQL or FFmpeg CLI construction inside command handlers.

---

## 2. TypeScript & React Standards

### 2.1 TypeScript
- `tsconfig.json` enforces `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `exactOptionalPropertyTypes: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, and `noFallthroughCasesInSwitch: true`.
- Styling uses Tailwind CSS v4 (`@tailwindcss/vite`) with design tokens declared in `src/styles/tokens.css`.
- **No `any`:** Use `unknown` + Zod narrowing for external/IPC data.
- **Explicit Domain Types:** Branded or semantically named types for time (`type Microseconds = number`) and IDs (`type ProjectId = string`) to prevent mixing units.
- **Zod at Boundaries:** Every IPC response and persisted JSON payload (`properties_json`, `settings_json`) must have a Zod schema in `src/lib/schemas/`.

### 2.2 React & State (Zustand)
- Functional components and custom hooks only.
- **Performance Discipline for Timeline & Preview:**
  - Never subscribe a parent container to high-frequency `playheadUs` state if only the playhead indicator and preview canvas need 60fps updates. Use granular Zustand selectors (`usePlaybackStore((s) => s.playheadUs)`) or `subscribe`/refs for `requestAnimationFrame` loops.
  - Memoize expensive derived timeline layout geometry (`useMemo`) keyed on track/item version, not playhead movement.
- **Reversible Mutations:** All user-initiated timeline/inspector changes must go through the Command dispatcher so Undo/Redo remains consistent.
- **Naming:**
  - Components: `PascalCase.tsx` (`TimelineTrack.tsx`)
  - Hooks: `useCamelCase.ts` (`useTimelineSnap.ts`)
  - Stores: `camelCaseStore.ts` (`timelineStore.ts`)
  - Utilities/Schemas: `camelCase.ts`

---

## 3. Rust Standards (Tauri 2 Backend)

### 3.1 Safety & Correctness
- **Zero `.unwrap()` / `.expect()` in production paths:** Always propagate errors with `?` into `AppError` (using `thiserror`). Panicking in a Tauri command degrades UX and can crash worker threads.
- **Structured `AppError`:**
  Every command returns `Result<T, AppError>`, serialized to JSON as:
  ```json
  {
    "code": "MEDIA_PROBE_FAILED",
    "message": "Unable to read metadata from clip.mov",
    "details": "...",
    "retryable": false
  }
  ```
- **Checked Arithmetic:** Use `checked_add`, `checked_sub`, or `.saturating_sub(0)` for microsecond calculations to avoid integer overflow or negative timestamps.

### 3.2 `rusqlite` & Non-Blocking Concurrency
- **Never block the UI or Tokio async runtime:** Execute all `GlobalDb` and `ProjectDb` `rusqlite` queries/transactions inside `tokio::task::spawn_blocking` (or dedicated DB worker threads).
- **Explicit Write Transactions:** Wrap multi-step writes in `TransactionBehavior::Immediate` (`BEGIN IMMEDIATE`) so locks fail deterministically or complete atomically.
- **Clean Lifecycle:** Run `PRAGMA wal_checkpoint(TRUNCATE)` when closing a `ProjectDb` before dropping the connection.
- **Error Mapping:** Map `rusqlite::Error` variants explicitly to semantic `AppError` codes (`DbBusy`, `AssetInUse`, `DbConstraintViolation`, `DbCorrupt`, `UnsupportedSchemaVersion`).

### 3.3 Subprocess & Process Hygiene
- Resolve local `ffmpeg`/`ffprobe` binaries via the `BinaryResolver` abstraction and pass child process arguments strictly via `Command::args([...])` (never `/bin/sh -c`).
- Clean up temporary render/frame files and terminate active FFmpeg child processes on cancellation or shutdown.

### 3.4 Formatting & Linting
- `cargo fmt --check` must pass with zero diffs.
- `cargo clippy --all-targets -- -D warnings` must pass with zero warnings.

---

## 4. SQL & SQLite Standards

- Table and column names use `snake_case`.
- Primary keys are UUID strings (`id TEXT PRIMARY KEY`).
- Timestamps use ISO-8601 UTC text (`created_at`, `updated_at`) for audit columns and integer microseconds (`*_us`) for media/timeline durations.
- Keep migrations strictly separated into `src-tauri/migrations/global/` (`app.db`) and `src-tauri/migrations/project/` (`project.db`); never modify shipped migration files.
- All queries use parameterized bindings (`params![]`); string concatenation in SQL is prohibited.

---

## 5. Git & Commit Conventions

- Use **Conventional Commits**:
  - `feat(timeline): support splitting clip at playhead`
  - `fix(media): handle missing audio stream in ffprobe parser`
  - `docs(architecture): update hybrid storage and svg overlay baseline`
  - `chore(ci): add clippy and tsc checks`
- Keep PRs/commits focused on one logical change; avoid mixing refactoring with feature behavior changes.
