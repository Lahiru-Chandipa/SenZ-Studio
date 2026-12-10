# UI & UX Guidelines — SenZ Studio

**Goal:** Deliver a fast, uncluttered macOS desktop editing experience tailored to ranking-video creation without sacrificing power for future general editing.

---

## 1. Workspace Architecture

### 1.1 Two Primary Views
1. **Project Hub (Launch View):**
   - Clean grid/list of recent local projects showing thumbnail preview, aspect ratio badge (`9:16`, `16:9`, `1:1`), duration, and last modified timestamp.
   - Prominent **New Project** action with aspect-ratio & FPS preset cards.
2. **Editor Workspace (4-Zone NLE Layout):**
   ```text
   +-----------------------------------------------------------------------+
   | Top Bar: Back to Hub | Project Name | Aspect Badge | Undo/Redo | Export|
   +-------------------+-------------------------------+-------------------+
   |                   |                               |                   |
   |  Left Dock:       |  Center Top:                  |  Right Dock:      |
   |  Media Bin &      |  Preview Canvas &             |  Context-         |
   |  Ranking Tools    |  Transport Controls           |  Sensitive        |
   |  (Tabbed)         |                               |  Inspector        |
   |                   |                               |                   |
   +-------------------+-------------------------------+-------------------+
   | Bottom Pane (Full Width):                                             |
   | Timeline Toolbar (Split, Snap, Zoom, + Add Rank)                      |
   | Multi-Track Timeline (Tracks: Overlay/Rank | Video | Audio/BGM/SFX)   |
   +-----------------------------------------------------------------------+
   ```
   - All four panes use resizable split handles (`min-width`/`min-height` guards) so creators working on `9:16` vertical videos can allocate generous height to the preview canvas while keeping the timeline wide.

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
