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

## Part B: Stage 4B Interactive Ranking Slot Workflow Verification (Active Now)

Verify these end-to-end steps inside `pnpm tauri dev` with an open project:

1. **Collapsible Project Media & Import:**
   - [ ] Open or create a project (e.g. `Test 01`). Verify the compact `Project Media` bar starts collapsed (`0 Assets`) with an `Import Media` button.
   - [ ] Click `Import Media`, select a local video (e.g. `.mp4`), and verify a saved confirmation appears and `Project Media` badge updates to `1 Asset`.
   - [ ] Expand `Project Media` and confirm the video metadata summary is visible, then collapse it again.
2. **Assign Existing Media to Rank 1 & Rank 2 (Zero Finder Re-Browse):**
   - [ ] In `Video Rank 1`, click **Choose from Project Media**, select the imported video, and verify `"No clip loaded"` is replaced by the filename, probed metadata summary, and duration in the Clip Monitor and `End at`.
   - [ ] Expand `Video Rank 2`, click **Choose from Project Media**, and assign the **same** video without opening Finder.
   - [ ] Expand `Project Media` and confirm the asset shows `Used in 2 slots`.
3. **Independent Per-Slot Editing:**
   - [ ] Edit `Video Rank 1` `Start at`, `End at`, `Volume`, `Video Title`, `Number Appearance`, and `Size & Position` (`Top`).
   - [ ] Verify `Video Rank 2` retains its own independent `Start at`, `End at`, `Volume`, and tab values untouched.
4. **Replace, Remove, Add, Reorder & Delete Slots:**
   - [ ] Use **Browse Files** inside `Video Rank 1` (or **Replace**) to swap media; verify the original asset still remains in `Project Media` and `Video Rank 2` stays unchanged.
   - [ ] Click **Remove** (`×`) on `Video Rank 1`; verify Rank 1 returns to `"No clip loaded"` while the asset remains in `Project Media`.
   - [ ] Click **+ Add More Video** (`Video Rank 3` appears), reorder slots using Up/Down arrows and `Playback Order` / `Sync All`, and delete a slot (confirming the final remaining slot's Delete button is disabled and `Project Media` assets remain intact).
5. **Persistence Across Save, Close & Reopen + Missing Media:**
   - [ ] Click **Save as Draft**, close the project (`LogOut` icon), and reopen it via **Recently Created** or **Library**.
   - [ ] Confirm all slots, media assignments, playback order, and per-slot trim/volume/title/badge/position settings restore identically.
   - [ ] Move the source file on disk, reopen the project, confirm `Project Media` auto-expands with `Missing File` and the assigned slot displays `Missing File` + `Relink`, and verify relinking the moved file restores healthy status.

---

## Part C: Project-less Video Ranking Draft Workflow Verification (Active Now)

Verify these 11 end-to-end steps inside `pnpm tauri dev` starting with **no open project**:

1. [ ] Launch SenZ Studio and navigate directly to **Video Ranking** without opening or creating any project. Confirm the `Unsaved Draft` badge is visible, `Project Media (Temporary Draft)` is present, `Video Rank 1` and `Video Rank 2` are immediately usable, and `"awaiting project"` does **not** appear anywhere.
2. [ ] Enter a ranking title (e.g. `Top 3 Storm Clips`) and adjust a General Setting (e.g. `Video height` or `Background`).
3. [ ] In `Video Rank 1`, click **Browse Files** and select a local video (e.g. Video A). Confirm FFprobe metadata (filename, resolution, duration, FPS) renders inside `Video Rank 1` and `Project Media` increments to `1 Asset (Temporary Draft)`.
4. [ ] Edit `Video Rank 1` independent settings (`Start at`, `End at`, `Volume`, `Video Title`, `Size & Position`).
5. [ ] Expand `Video Rank 2`, click **Browse Files** to import a second local video (or click **Choose from Project Media** to reuse Video A without re-browsing Finder), and configure `Video Rank 2` with different settings. Confirm `Video Rank 1` settings are untouched.
6. [ ] Click **+ Add More Video** (`Video Rank 3` appears), test toggling `Custom Playback Order` and reordering rows (and deleting a slot if desired). Confirm `Playback Order` shows live clips rather than a placeholder.
7. [ ] Click **Save as Draft**. Confirm the inline **Save Draft as New Project** form opens (pre-filled with your draft title).
8. [ ] Submit the project name (e.g. `Storm Draft 01`). Confirm a success notification appears, the workspace transitions seamlessly into the active persisted project (no longer `Unsaved Draft`), and `Project Media` shows persisted assets with accurate slot usage counts.
9. [ ] Verify on disk that `<Application Support>/com.senzstudio.app/projects/<slug>/` contains `project.db`, `project.json`, `assets/`, and `backups/`. (Also test saving an empty-media draft and confirm `assets/` still exists.)
10. [ ] Close the project (`LogOut` icon). Confirm Video Ranking resets cleanly to a fresh empty temporary draft without leaking the closed project's data.
11. [ ] Reopen `Storm Draft 01` via **Recently Created** or **Library**. Confirm the ranking title, general settings, playback order, all ranking slots, media assignments, and per-slot settings are restored identically.

---

## Part D: Planned Future Checkpoints (Not Implemented Yet — Do Not Mark Passing Until Built)

- [ ] **Milestone 2, Stage 5:** Direct HTTPS URL importing with streaming download progress, cancellation, and SSRF verification.
- [ ] **Milestone 3–4:** Multi-track timeline editing and synchronized live video Preview playback.
- [ ] **Milestone 5:** Shared SVG ranking badge & title overlays with empirical preview-vs-rasterized parity verification.
- [ ] **Milestone 6:** `Generate Video Ranking` exports local `.mp4` via local FFmpeg with progress, cancellation, and Reveal in Finder.
