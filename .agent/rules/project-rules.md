---
trigger: always_on
description: Core architectural, stack, security, timebase, and workflow rules for SenZ Studio.
---

# SenZ Studio — Mandatory Project Rules

## 1. Product & Operating Constraints
- **Local-First macOS Desktop App:** All core workflows must run offline on macOS with zero cloud backend, no SaaS auth, no PostgreSQL, and no Docker requirement.
- **Locked Tech Stack:** Tauri 2, React, Vite, TypeScript (`strict`), Tailwind CSS, Zustand, Zod, SQLite, Rust, FFmpeg/FFprobe sidecars, `pnpm`, Git. Do not substitute core frameworks without explicit user approval.
- **Filesystem-First Media:** Large media files (video, image, audio) stay on the user's filesystem. Never store media file binaries as BLOBs inside SQLite, and never modify or delete original user media files.

## 2. Architecture & Boundary Discipline
- **Canonical Time Unit:** Represent all timeline timestamps, durations, trim offsets (`source_in_us`, `source_out_us`), and transitions in **integer microseconds (`i64` / `number`)**. Never use floating-point seconds in persisted state or timeline math.
- **Typed IPC Boundary:** Frontend components must call `src/lib/ipc/` wrappers—never raw `@tauri-apps/api/core` `invoke`. Validate IPC payloads and versioned `properties_json` with Zod on TypeScript and `serde` in Rust.
- **Thin Rust Commands:** `#[tauri::command]` handlers validate inputs, delegate to domain/db/media/render modules, and return `Result<T, AppError>`. Never put raw SQL or FFmpeg command assembly inside command handlers.
- **SQLite Hygiene:** Enable `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`. Use forward-only numbered migrations in `src-tauri/migrations/`. All SQL queries must be parameterized.

## 3. Security & Subprocess Safety
- Invoke `ffmpeg` and `ffprobe` exclusively from Rust using explicit argument arrays (`Command::args([...])`). Never invoke shell strings (`sh -c`).
- Never use `unwrap()` or `expect()` in production Rust paths; propagate errors cleanly via `AppError`.
- Never use `any` in TypeScript or `dangerouslySetInnerHTML` in React.

## 4. Design System Discipline
- Follow `docs/DESIGN_SYSTEM.md`: dark neutral editor surfaces (`#111317`, `#171A20`, `#1F232B`), `#090A0D` preview matte, `#EF4444` playhead, and `font-variant-numeric: tabular-nums` on all timecodes and numeric readouts.
- Use CSS tokens in `src/styles/tokens.css` rather than arbitrary hardcoded colors.

## 5. Required Change Workflow
For every code change:
1. **Inspect** relevant `docs/` specs and existing module boundaries first.
2. **Plan** schema, IPC, and test impact before editing.
3. **Implement** modularly within the active milestone scope.
4. **Test** with `pnpm typecheck`, `pnpm test`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` (when applicable).
5. **Document** any updated contracts, tokens, or milestone progress in `docs/`.
