# SenZ Studio

**SenZ Studio** is a professional, local-first, offline-capable macOS desktop video editor purpose-built for creating **ranking-style videos**, designed on a modular NLE architecture that scales into a general-purpose desktop video editor.

> **Project Status:** **Milestone 1 Complete — App Shell, Hybrid SQLite Foundation, Typed IPC & Project Hub Integration Verified.**  
> The Tauri 2 + React + Vite + TypeScript + Tailwind CSS desktop shell, unified `tests/` suite, non-blocking `rusqlite` (`bundled`) hybrid SQLite layer (`app.db` + per-project `<ProjectDir>/project.db`), typed Tauri IPC commands (`create_project`, `list_projects`, `open_project`, `close_project`, `get_project_details`, `save_project_draft`), Zod/Zustand frontend contracts, `Library` Project Hub, and Video Ranking draft persistence (`Recently Created` & `Save as Draft`) are implemented and verified. Dual media import (URL + Local), timeline editing, and FFmpeg rendering are next; see [docs/ROADMAP.md](docs/ROADMAP.md).

---

## Core v1 Workflow

1. **Create a Project** — Configure canvas preset (`9:16`, `16:9`, `1:1`) and frame rate (`30` / `60 fps`) inside a structured local project directory.
2. **Import Media (URL + Local Files)** — Import via provider-based, rights-respecting **URL Import** (accessible direct HTTPS media URLs and future authorized adapters, never using `yt-dlp` or bypassing restrictions) or via **Local File Import** probed with local FFprobe (external files remain untouched on disk with missing-media relinking).
3. **Arrange on Timeline** — Place visual clips, ranking overlays, and audio tracks on a multi-track timeline.
4. **Trim & Organize** — Edge-trim, split at playhead, snap, reorder, and adjust clip transforms with full Undo/Redo.
5. **Add Ranking Numbers & Text** — Fast auto-numbered rank badges (`#10` -> `#1` or `#1` -> `#10`), titles, and SVG-based customizable overlay styles shared between preview and export.
6. **Apply Animations & Transitions** — Entrance/exit animations for ranking items and transitions (`crossfade`, `slide`, `wipe`, `dip_black`) between clips.
7. **Add Music & Sound Effects** — Multi-track BGM and SFX with visual waveforms, gain, and fade envelopes.
8. **Preview Composition** — Synchronized real-time canvas preview (video + SVG overlays + Web Audio) driven by the canonical composition model.
9. **Export Locally** — Deterministic local `.mp4` rendering via local FFmpeg using transparent overlay frames rasterized from the shared composition model, with live progress and cancellation.

---

## Technology Stack

- **Desktop & Backend:** Tauri 2 + Rust (provisional deployment target: **macOS 13+** pending compatibility check)
- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **State & Validation:** Zustand + Zod
- **Persistence:** Hybrid embedded SQLite via **`rusqlite` (`bundled`)** — global `app.db` (registry & settings) + per-project `project.db` (editing state & backups)
- **Media Engine:** Local FFmpeg & FFprobe in development behind a distribution-independent runner (packaging/licensing review required before bundling)
- **Tooling:** `pnpm` + Git

---

## Repository Structure

```text
SenZ-Studio/
├── AGENTS.md                   # Engineering guide for AI agents & contributors
├── README.md                   # Project overview & documentation index
├── .agent/rules/               # Always-on Antigravity workspace rules
├── docs/                       # Architecture, design, DB & roadmap specs
├── assets/                     # Static app assets (icons, fonts, bundled presets)
├── scripts/                    # Developer & build helper scripts
├── index.html                  # Vite HTML entry point
├── package.json                # pnpm workspace manifest & scripts
├── tsconfig.json               # Strict TypeScript configuration (src + frontend tests)
├── vite.config.ts              # Vite + React + Tailwind v4 configuration
├── vitest.config.ts            # Vitest + jsdom + v8 coverage configuration
├── src/                        # React + TypeScript frontend
│   ├── main.tsx                # React 19 mount entry point
│   ├── app/                    # App, AppShell, collapsible Sidebar, data-driven navigation.ts
│   ├── components/ui/          # Button, Badge, Card, PageHeader, ToggleSwitch, SliderBar, FeedbackBanner
│   ├── features/               # Home Creative Tools grid, Library Project Hub, Coming Soon, Video Ranking editor
│   ├── lib/                    # Typed Tauri IPC client (ipc/) & Zod runtime schemas (schemas/)
│   ├── stores/                 # Zustand shared application stores (projectStore.ts)
│   └── styles/tokens.css       # Deep midnight creative-editor tokens & Tailwind v4 theme
├── tests/                      # Unified frontend, backend, integration, fixture & manual test suite
│   ├── unit/                   # Frontend (Vitest) & backend (Cargo) unit tests
│   ├── integration/            # Database, media-import, and rendering Cargo integration harnesses
│   ├── e2e/workflows/          # Planned E2E workflow notes (Playwright deferred on macOS WKWebView)
│   ├── fixtures/               # Tiny deterministic PNG/WAV fixtures & lavfi video recipe
│   └── manual/                 # UI, Video Ranking, and URL/Local Media Import checklists
└── src-tauri/                  # Tauri 2 + Rust native backend
    ├── Cargo.toml              # Rust crate manifest + [[test]] targets into ../tests/
    ├── tauri.conf.json         # Tauri window, bundle & CSP configuration
    ├── capabilities/           # Scoped Tauri 2 capability manifests
    ├── migrations/             # Forward-only SQLite migrations (global/ and project/)
    └── src/                    # Rust entry points, error.rs, domain/, db/, services/ & commands/
```

### Active Development & Test Commands

```bash
pnpm install                  # Install frontend dependencies
pnpm typecheck                # Run TypeScript strict typecheck (tsc --noEmit)
pnpm build                    # Typecheck + production Vite bundle
pnpm tauri dev                # Launch Vite dev server + native macOS Tauri window

pnpm test                     # Run complete test suite (frontend + Rust)
pnpm test:frontend            # Run Vitest frontend unit & component tests
pnpm test:frontend:watch      # Run Vitest in watch mode
pnpm test:frontend:coverage   # Run Vitest with v8 coverage report
pnpm test:backend             # Run Rust backend unit tests
pnpm test:integration         # Run Rust database/media-import/rendering integration suites
pnpm test:rust                # Run full Cargo test suite
```

---

## Documentation Index

- **Product & Scope:** [Product Requirements](docs/PRODUCT_REQUIREMENTS.md) · [Roadmap](docs/ROADMAP.md)
- **Architecture & Data:** [System Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Tech Stack](docs/TECH_STACK.md) · [Database Design](docs/DATABASE_DESIGN.md) · [Security](docs/SECURITY.md)
- **Design & UX:** [Design System](docs/DESIGN_SYSTEM.md) · [UI/UX Guidelines](docs/UI_UX_GUIDELINES.md)
- **Engineering Process:** [Coding Standards](docs/CODING_STANDARDS.md) · [Development Workflow](docs/DEVELOPMENT_WORKFLOW.md) · [Testing Strategy](docs/TESTING_STRATEGY.md)
