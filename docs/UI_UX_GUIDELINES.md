# UI & UX Guidelines — SenZ Studio

**Goal:** Deliver a fast, uncluttered macOS desktop editing experience tailored to ranking-video creation without sacrificing power for future general editing.

---

## 1. Workspace Architecture

### 1.1 Implemented Desktop Application Shell & Project Hub (Milestone 1, Steps 2–4)
SenZ Studio uses a collapsible persistent left navigation sidebar (`216px` expanded / `64px` collapsed) paired with a main content viewport, driven by a single data-driven navigation registry (`src/app/navigation.ts`) so tool order, labels, and categories can be rearranged without rewriting UI components:

- **Sidebar Navigation Sections (Data-Driven):**
  - **Primary:** `Home`, `Library` *(active Project Hub backed by hybrid SQLite IPC)*
  - **All Tools:** `Video Ranking` *(first available creative workspace)*, `Auto Clipping`, `Full Video Editor`, `AI Video Generator`, `Image Tools`, `Voiceover Tools`, `Split Screen`
  - **Others:** `Settings`, `Help`
- **Home Dashboard (`home`):**
  - Clean `Creative Tools` heading over a subtle dark orbital radial backdrop.
  - Rounded pill category filter bar (`All`, `Video`, `Images`, `Other`) with royal-blue active selection pill.
  - Three-column unboxed card grid featuring wide `16:8.6` rounded offline CSS/SVG artwork previews, uppercase two-tone titles (`VIDEO RANKING`, `AUTO CLIPPING`, etc.), and concise descriptions underneath.
- **Library / Project Hub (`library`):**
  - Displays recently created and opened local projects from `app.db` (`list_projects`), inline **New Project** creation (`9:16` / `16:9` / `1:1` presets, `30`/`60 fps`, optional safe folder slug), loading/empty/error/retry/success banners, and **Open Project** / **Resume in Editor** / **Close** actions.
- **Dedicated Coming Soon View:**
  - Clicking any unfinished sidebar item or tool card navigates inside the shell to a dedicated Coming Soon screen showing the tool's name, `"Under Development"` / `"Coming Soon"` status, planned local-first scope, and a **Back to Home** action—preserving sidebar navigation without dead buttons or error screens.
- **Video Ranking Continuous Editor Workspace (`video-ranking`):**
  - Top bar shows active project badge + close button and an active **Recently Created** pill toggling an inline project switcher/creator drawer.
  - **Video Ranking Title**, **General Setting** (video height, background hex, caption toggle), **Playback Order** (`Custom Playback Order`, `Manual` / `Shuffle`), and **Save as Draft** persist directly to `<ProjectDir>/project.db` via typed IPC (`save_project_draft`). When a project is open, an always-visible **Project Media** panel at the top of the editor column displays persisted assets (with **Import Media**, restored files on reopen, and SHA-256-verified **Relink** for missing external files); **Browse Files** inside `ClipImportSection` persists directly to the active project via `useProjectStore.importLocalMedia` (or renders an amber temporary-selection notice when no project is open). Transient success notices in `FeedbackBanner` auto-dismiss after 4.5s (pausing on hover/focus), while error alerts remain visible until manually dismissed. URL downloading (Stage 4), ranking slot DB binding (Stage 6), `+ Add More Video`, and `Generate Video Ranking` remain clearly gated to their respective stages/milestones.
  ```text
  +---------------+-----------------------------------------------+--------------------+
  | Left Sidebar  | Header: Video Ranking      [Recently Created] | ?     Preview      |
  | (216px / 64px)+-----------------------------------------------+--------------------+
  |               | Continuous Scrollable Editor Column:          | Tall 9:16 Rounded  |
  | Home          | - Video Ranking Title + Toolbar + Title Stroke| Preview Stage      |
  | Library       | - General Setting (Height, Bg, Caption toggle)| (Empty State +     |
  |               | - Playback Order (Custom Order, Manual/Shuffle|  9:16 Spec +       |
  | All Tools     |   Sync All, Status Bar, Ordered Clip Rows)    |  Embedded Bottom   |
  | > Video Rank  | - Collapsible Video Rank N Cards:             |  Transport Bar &   |
  | ...           |   Dual Import (Video Link URL + Source Badge  |  Scrubber Track)   |
  |               |   + Progress/Cancel/Policy Notice | OR |      |                    |
  | Others        |   Upload Local Video/Image), Clip Monitor,    |                    |
  | Settings      |   Start/End + Volume, Tick Trimming Timeline, |                    |
  | Help          |   SFX Chip, 6 Underline Tabs (Video Title,    |                    |
  |               |   Number Appearance, Size & Position,         |                    |
  |               |   Voiceover, Animation & Transition, SFX)     |                    |
  |               | - Full-width Dashed [+ Add More Video]        |                    |
  |               | - [Save as Draft]     [Generate Video Ranking]|                    |
  +---------------+-----------------------------------------------+--------------------+
  ```

### 1.2 Planned Full Timeline Editor Expansion (Future Milestones)
As SenZ Studio expands into **Full Video Editor** and deeper multi-track timeline workflows, the workspace extends naturally into a resizable 4-zone NLE layout (Left Media Bin & Ranking Tools | Center Preview Canvas | Right Context-Sensitive Inspector | Bottom Full-Width Multi-Track Timeline).

---

## 2. Ranking-First Ergonomics (Differentiator UX)

Creating a Top-10 video must feel **3x faster** than a traditional NLE:
- **Quick Rank Builder:** From the Left Dock (`Ranking` tab) or Timeline (`+ Add Rank`), creators can insert a pre-styled ranking overlay (`#10` -> `#1` or `#1` -> `#10` auto-numbering) directly at the playhead or bound to a selected clip's duration.
- **Live Rank List View (Optional Helper):** Ability to view placed ranking items in rank order (`#10` down to `#1`) and jump the playhead directly to any rank entry on click.
- **Direct Canvas Interaction:** Clicking a ranking badge or text overlay in the Preview Canvas selects it on the timeline and displays subtle bounding handles for drag positioning.

---

## 3. Timeline Interaction Rules

- **Non-Blocking Scrubbing:** Clicking or dragging anywhere in the timeline ruler immediately moves the playhead and updates the preview frame.
- **Magnetic Snapping (Toggleable, Default ON):** Clip edges snap to the playhead, timeline `00:00`, and adjacent clip starts/ends within an `8px` screen-space threshold (adjusted for zoom level).
- **Visual Trim Feedback:** Trimming a clip edge shows a floating micro-tooltip with delta (`-0.42s`) and new duration (`4.18s`) in tabular monospace.
- **Safe Overlap Rules:**
  - Video tracks prevent accidental silent overlaps (auto-snap or block invalid drop, unless applying a transition).
  - Audio and Overlay tracks allow stacking/multiple tracks so BGM + SFX + multiple badges can overlap freely.
- **Missing Media State:** If an imported file was moved on disk, its clip remains editable in place with a clear diagonal warning stripe and a one-click **Relink File** action—never silently dropped.

---

## 4. Inspector & Empty States

- **Context-Sensitive Inspector:**
  - *No selection:* Shows Project Canvas summary (resolution, FPS, duration).
  - *Video/Image clip selected:* Trim times, Transform (Fit/Cover/Scale/Position/Opacity), Enter/Exit Animation, Audio Mute/Volume.
  - *Ranking/Text overlay selected:* Rank number/label, Title/Subtitle, Preset selector, Typography & Badge Style, Position, Enter/Exit Animation.
  - *Audio clip selected:* Volume slider (`0%–200%`), Fade In, Fade Out, Mute.
  - *Transition selected:* Kind (`Crossfade`, `Slide`, `Wipe`, `Dip to Black`) and Duration slider.
- **Actionable Empty States:**
  - Empty Media Bin: Clear drag-and-drop zone + "Import Media" button listing supported formats.
  - Empty Timeline: Subtle prompt ("Drag clips here or click + Add Rank to start building").

---

## 5. Standard macOS Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause preview |
| `Left` / `Right` | Step 1 frame backward / forward |
| `Shift + Left` / `Right` | Jump 1 second backward / forward |
| `Cmd + Z` | Undo |
| `Cmd + Shift + Z` | Redo |
| `Cmd + B` or `S` | Split selected clip(s) at playhead |
| `Backspace` / `Delete` | Delete selected clip(s) or transition |
| `Cmd + I` | Import media files |
| `Cmd + E` | Open Export dialog |
| `Cmd + =` / `Cmd + -` | Zoom timeline in / out |
| `N` | Toggle magnetic snapping |

---

## 6. Feedback & Long-Running Jobs

- **Background Tasks (Probing, Proxies):** Show a non-intrusive status indicator in the Media Bin / status bar; never lock the editor with a modal spinner during imports.
- **Export Progress:** Modal or slide-over sheet displaying real-time percentage, elapsed/estimated remaining time, current frame, and a **Cancel** button. On completion, surface **Reveal in Finder** and **Play Export** buttons.
- **Confirm Destructive Actions:** Deleting a project or removing a media asset currently used on the timeline requires explicit confirmation.
