# Manual Video Ranking Workspace Test Plan — SenZ Studio

**Scope:** Video Ranking Continuous Editor Layout (Active Now) & Future Interactive Editing Checkpoints (Milestones 2–6)

---

## Part A: Current Implementation Verification (Milestone 1, Step 2)

Verify these items directly inside `pnpm tauri dev` on the `Video Ranking` route:

### 1. Continuous Three-Pane Layout
- [ ] Persistent left sidebar stays fixed while the central editor column scrolls independently.
- [ ] Fixed right-side `Preview` panel remains visible while scrolling through all central editor sections.
- [ ] Top bar displays `Video Ranking` on the left and disabled `Recently Created` pill on the right.

### 2. Central Editor Sections (Continuous Scroll)
- [ ] **Video Ranking Title:** Shows `Drag Title` toggle, formatting toolbar pills (`Archivo Black | 28px`, `B | I`, alignment, color/highlight/emoji, undo/redo), `Enter ranking title...` placeholder, and `Title Stroke` color swatch + slider.
- [ ] **General Setting:** Shows `Video height` (`80 %`), `Background` (`#2B2A2A` swatch), and `Enable Caption` toggle.
- [ ] **Playback Order:** Toggling `Custom Playback Order` cleanly expands/collapses `Manual` / `Shuffle`, `Sync All`, emerald status bar, and ordered clip rows.
- [ ] **Ranking Clips (`Video Rank 1` & `Video Rank 2`):**
  - [ ] Clicking the card chevron expands and collapses each clip card cleanly.
  - [ ] Header icons (`Trash`, `Up`, `Down`) are clearly disabled.
  - [ ] Dual import section displays `Video Link (Import from URL)` -> `OR` -> `Upload Local Video / Image` (see `MEDIA_IMPORT_TESTS.md`).
  - [ ] Centered `16:10` clip monitor shows honest empty state (`No clip loaded`), not a fake playing video.
  - [ ] `Start at 0.0s`, `End at 0.0s`, `Volume` slider, tick-marked trimming timeline (`0.0s`–`7.0s`, yellow `IN` + red end markers), and `No SFX attached` chip align cleanly.
  - [ ] All 6 underline tabs (`Video Title`, `Number Appearance`, `Size & Position`, `Voiceover`, `Animation & Transition`, `Sound Effect`) switch cleanly, with `Size & Position` defaulting to the 4-column `Top / Right / Left / Bottom` `Video Position` slider cards.
- [ ] **Bottom Actions:** Full-width dashed `+ Add More Video`, left `Save as Draft`, and right `Generate Video Ranking` buttons are visible and honestly disabled.

### 3. Right-Side Live Preview Panel
- [ ] Displays centered `Preview` header and tall rounded `9:16` dark preview stage.
- [ ] Shows honest `Preview Empty` state (`9:16 · 1080 × 1920 · 30 fps`) with disabled embedded bottom transport bar (`0:00 / 0:00`).

---

## Part B: Planned Interactive Checkpoints (Not Implemented Yet — Do Not Mark Passing Until Built)

- [ ] **Milestone 1 Step 3+:** `Save as Draft` persists to `<ProjectDir>/project.db` and `Recently Created` loads from `app.db`.
- [ ] **Milestone 2:** Importing clips via URL or local files populates clip monitor, duration, resolution, and `End at`.
- [ ] **Milestone 3–4:** Timeline trim handles (`i64` microseconds), playback order changes, and synchronized live Preview playback.
- [ ] **Milestone 5:** Shared SVG ranking badge & title overlays with empirical preview-vs-rasterized parity verification.
- [ ] **Milestone 6:** `Generate Video Ranking` exports local `.mp4` via local FFmpeg with progress, cancellation, and Reveal in Finder.
