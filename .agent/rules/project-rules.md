---
trigger: always_on
description: Core architectural, stack, hybrid storage, composition consistency, security, and workflow rules for SenZ Studio.
---

# SenZ Studio — Mandatory Project Rules

## 1. Product & Operating Constraints
- **Local-First macOS Desktop App:** All core workflows must run offline on macOS (**macOS 13+** provisional target pending compatibility confirmation) with zero cloud backend, no SaaS auth, no PostgreSQL, and no Docker requirement.
- **Locked Tech Stack:** Tauri 2, React, Vite, TypeScript (`strict`), Tailwind CSS, Zustand, Zod, SQLite via `rusqlite` (`bundled`), Rust, local FFmpeg/FFprobe in dev, `pnpm`, Git. Do not substitute core frameworks without explicit user approval.
- **Hybrid Storage & External Media:** Use global `app.db` for registry/settings and per-project `<ProjectDir>/project.db` for project editing state. Keep large source media in external user folders referenced by validated paths—never store media binaries as BLOBs in SQLite and never duplicate large source files unnecessarily.

## 2. Architecture & Boundary Discipline
- **Canonical Time Unit:** Represent all timeline timestamps, durations, trim offsets (`source_in_us`, `source_out_us`), and transitions in **integer microseconds (`i64` / `number`)** with rational FPS (`fps_num`, `fps_den`). Never use floating-point seconds in persisted state or timeline math.
- **Shared Composition & Overlay Parity:** Preview and export must use the same underlying composition and SVG-capable visual definitions for text, ranking badges, transforms, styling, and animations. Never claim pixel parity without automated visual testing.
- **Typed IPC Boundary:** Frontend components must call `src/lib/ipc/` wrappers—never raw `@tauri-apps/api/core` `invoke`. Validate IPC payloads and versioned `properties_json` with Zod on TypeScript and `serde` in Rust.
- **Thin Rust Commands:** `#[tauri::command]` handlers validate inputs, delegate to domain/db/media/render modules, and return `Result<T, AppError>`. Never put raw SQL or FFmpeg command assembly inside command handlers.
- **Non-Blocking `rusqlite` Hygiene:** Run all `rusqlite` calls off the UI/async reactor thread (`spawn_blocking` or DB worker), enable `PRAGMA foreign_keys = ON` + `WAL`, use `BEGIN IMMEDIATE` for writes, checkpoint WAL on project close, maintain forward-only migrations in `src-tauri/migrations/global/` and `project/`, and parameterize all SQL.

## 3. Subprocess, URL Import, Licensing & Security Safety
- **Local FFmpeg in Dev / No Premature Bundling:** Resolve locally installed `ffmpeg` and `ffprobe` behind a distribution-independent Rust interface. Do not bundle FFmpeg binaries until the pre-packaging licensing review is completed.
- **Provider-Based, Rights-Respecting URL Import:** Treat all URLs as untrusted input (enforce HTTPS, redirect validation, private/loopback IP & DNS rebinding SSRF blocking, timeouts, size limits, MIME + magic-byte checks, sanitized `<ProjectDir>/assets/imported/` storage, and cancellation cleanup). Never circumvent DRM/paywalls/auth, never read browser cookies/credentials, and never add `yt-dlp` or scraping workarounds.
- Invoke `ffmpeg` and `ffprobe` exclusively from Rust using validated canonical paths and explicit argument arrays (`Command::args([...])`). Never invoke shell strings (`sh -c`).
- Never use `unwrap()` or `expect()` in production Rust paths; propagate errors cleanly via `AppError`.
- Never use `any` in TypeScript or `dangerouslySetInnerHTML` in React. Never modify or delete user original external source media files.

## 4. Design System Discipline
- Follow `docs/DESIGN_SYSTEM.md`: dark neutral editor surfaces (`#111317`, `#171A20`, `#1F232B`), `#090A0D` preview matte, `#EF4444` playhead, and `font-variant-numeric: tabular-nums` on all timecodes and numeric readouts.
- Use CSS tokens in `src/styles/tokens.css` rather than arbitrary hardcoded colors.

## 5. Required Change Workflow
For every code change:
1. **Inspect** relevant `docs/` specs and existing module boundaries first.
2. **Plan** schema, IPC, composition, and test impact before editing.
3. **Implement** modularly within the active milestone scope.
4. **Test** with `pnpm typecheck`, `pnpm test`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` (when applicable).
5. **Document** any updated contracts, tokens, or milestone progress in `docs/`.
