# End-to-End Workflows (`tests/e2e/workflows/`)

**Status:** Structure Prepared — Automated E2E Runner Deferred

## Why Playwright Is Not Forced onto macOS Tauri Yet

SenZ Studio runs on **Tauri 2 using macOS WKWebView**. Unlike Chromium/Electron:
- macOS WKWebView does not expose Chrome DevTools Protocol (CDP) for direct Playwright attachment.
- `tauri-driver` WebDriver support is available on Linux/Windows, not natively on macOS WKWebView.

Rather than forcing a brittle or unsupported Tauri E2E harness today, frontend interaction flows are currently tested reliably via **Vitest + React Testing Library (`jsdom`)** under `tests/unit/frontend/`, complemented by structured macOS desktop manual test scripts in `tests/manual/`.

## Planned E2E Integration Path

Once Milestone 1 Step 3+ introduces typed IPC wrappers (`src/lib/ipc/`), **Playwright** can be added cleanly as a `devDependency` to verify full UI workflows against the Vite dev server (`http://localhost:1420`) with deterministic mocked IPC handlers:

1. `home-navigation.spec.ts` — Sidebar collapse, category filters, Home <-> Video Ranking <-> Coming Soon transitions.
2. `video-ranking-flow.spec.ts` — Title/settings editing, clip reordering, trimming, and preview state updates.
3. `media-import-flow.spec.ts` — Dual URL + Local import UI states, progress, cancellation, and error recovery.

Full native macOS desktop smoke runs remain verified via `pnpm tauri dev` and `tests/manual/`.
