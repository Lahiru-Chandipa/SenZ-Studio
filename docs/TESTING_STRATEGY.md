# Testing Strategy — SenZ Studio

**Objective:** Guarantee timeline math precision, SQLite persistence integrity, reliable FFprobe/FFmpeg execution, and regression-free UI editing workflows.

---

## 1. Testing Pyramid & Ownership

| Layer | Tools | Scope & Speed |
| :--- | :--- | :--- |
| **Pure Domain Unit Tests (TS & Rust)** | `vitest`, `cargo test` | Timecode math, frame snapping, timeline trim/split/overlap validation, composition evaluation at time `t`, FFmpeg filtergraph string generation. Fast (<1s). |
| **Persistence & Migration Tests (Rust)** | `cargo test` + in-memory / temp-dir SQLite | Running all migrations from scratch, foreign-key cascades, transaction rollback, repository CRUD. |
| **Media & Render Integration Tests (Rust)** | `cargo test` + tiny synthetic fixtures (`ffmpeg -f lavfi`) | Probing real media with `ffprobe`, generating thumbnails/waveforms, executing short 1–2s `ffmpeg` test exports and verifying output streams with `ffprobe`. |
| **Frontend Component & Store Tests (TS)** | `vitest` + `@testing-library/react` | Zustand store actions + Undo/Redo stack, Zod schema validation, Inspector & Ranking builder state transitions. |
| **Desktop E2E Smoke Verification** | Tauri dev build + manual / scripted checklists | Full 9-step v1 workflow on macOS (import -> arrange -> rank -> export -> play output). |

---

## 2. Critical Invariants Every Test Suite Must Protect

### 2.1 Timeline & Timebase Invariants
- `start_us >= 0`, `duration_us > 0`, `source_in_us >= 0`, `source_out_us >= source_in_us`.
- Splitting a clip at `split_us` preserves exact total duration (`left.duration_us + right.duration_us == original.duration_us`) with zero 1-microsecond gaps or overlaps.
- Frame snapping is idempotent: `snapToFrame(snapToFrame(t, fps), fps) === snapToFrame(t, fps)`.
- Undo followed by Redo restores bit-for-bit identical timeline state.

### 2.2 SQLite Integrity
- Migrations apply cleanly on a fresh database (`0001_init.sql` -> latest).
- Deleting a `project` cascades to `tracks`, `timeline_items`, `transitions`, `media_assets`, and `export_jobs`.
- Attempting to delete a `media_asset` still referenced by a `timeline_item` returns a structured `AppError` rather than leaving dangling references.

### 2.3 FFmpeg / FFprobe Pipeline Tests
- **No Large Committed Video Blobs:** Tests generate tiny synthetic media (e.g., 1-second 320x240 `color` + `sine` audio via `ffmpeg -f lavfi`) in a temporary directory during test execution when `ffmpeg` is available.
- **RenderPlan Golden Tests:** Rust tests assert the deterministic `RenderPlan` / FFmpeg argument array produced for multi-track timelines (video + ranking overlay + audio BGM/SFX + crossfade) without needing to spawn FFmpeg on every unit test.
- **Filename Edge-Case Tests:** Verify probing and exporting paths containing spaces, apostrophes, Unicode characters, and parentheses.

---

## 3. Verification Gates Before Completion

A task is **not complete** until all applicable checks pass after the final edit:
1. `pnpm typecheck` passes with 0 errors.
2. `pnpm test` passes with 0 skipped/failing assertions in modified modules.
3. `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings` pass with 0 warnings.
4. `cargo test` passes with 0 failures.
5. For UI/UX or export changes, launch `pnpm tauri dev` and verify the visual behavior and exported `.mp4` output directly.
