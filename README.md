# SenZ Studio

**SenZ Studio** is a professional, local-first, offline-capable macOS desktop video editor purpose-built for creating **ranking-style videos**, designed on a modular NLE architecture that scales into a general-purpose desktop video editor.

> **Project Status:** **Milestone 0 — Documentation Foundation & Architecture Baseline Complete.**  
> Application scaffolding and source code implementation have not yet started; see [docs/ROADMAP.md](docs/ROADMAP.md) for the implementation plan.

---

## Core v1 Workflow

1. **Create a Project** — Configure canvas preset (`9:16`, `16:9`, `1:1`) and frame rate (`30` / `60 fps`) inside a structured local project directory.
2. **Import Local Media** — Drag-and-drop or browse local video, image, and audio files probed via local FFprobe (external files stay on disk, referenced by validated paths with missing-media relinking).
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
├── docs/                       # Complete architecture, design, DB & roadmap specs
├── assets/                     # Static app assets (icons, fonts, bundled presets)
└── scripts/                    # Developer & build helper scripts
```

*(Frontend `src/` and Tauri backend `src-tauri/` will be scaffolded in **Milestone 1**.)*

---

## Documentation Index

- **Product & Scope:** [Product Requirements](docs/PRODUCT_REQUIREMENTS.md) · [Roadmap](docs/ROADMAP.md)
- **Architecture & Data:** [System Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Tech Stack](docs/TECH_STACK.md) · [Database Design](docs/DATABASE_DESIGN.md) · [Security](docs/SECURITY.md)
- **Design & UX:** [Design System](docs/DESIGN_SYSTEM.md) · [UI/UX Guidelines](docs/UI_UX_GUIDELINES.md)
- **Engineering Process:** [Coding Standards](docs/CODING_STANDARDS.md) · [Development Workflow](docs/DEVELOPMENT_WORKFLOW.md) · [Testing Strategy](docs/TESTING_STRATEGY.md)
