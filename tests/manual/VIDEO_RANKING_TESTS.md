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

## Part D: Milestone 4, Stage 3 — Main Ranking Preview Verification (Active Now — Awaiting Manual macOS Sign-Off)

Verify these end-to-end scenarios inside `pnpm tauri dev` (real macOS WKWebView):

1. **Empty & Temporary Draft Preview:**
   - [ ] Open **Video Ranking** with no active project and no media: confirm right-side Preview shows `Preview Empty`, `9:16 · 1080 × 1920 · 30 fps`, disabled transport (`0:00 / 0:00`), and live typing in **Video Ranking Title** appears safely on the stage.
   - [ ] Import 2 local videos in Unsaved Draft mode and confirm Main Preview plays sequentially before saving as a project, then promotes cleanly after **Save as Draft**.
2. **Sequential Multi-Clip Playback & Exact Trim Boundaries:**
   - [ ] Assign 3+ real clips (mix `MP4`/`MOV` and a still image `.png`/`.jpg`) with non-zero `Start at` and `End at` values (including a 1+ GB video).
   - [ ] Click **Play** in the right-side Main Preview panel: verify clips play sequentially in order, cut cleanly at each clip's `End at` without audio bleed, still images hold for `3.0s` (or custom trim), and playback stops cleanly at the final assembled duration.
   - [ ] Click **Play** again from the end and verify clean restart from `0:00`.
3. **Same-Asset Consecutive Slots & Smooth Video-to-Video Cuts:**
   - [ ] Assign the same video to `Video Rank 1` (`1.0s–3.0s`) and `Video Rank 2` (`6.0s–9.0s`) with different volumes and typography styles.
   - [ ] Confirm smooth transition from Rank 1 to Rank 2 without reload stall, applying Rank 2's trim, volume, and single-line `#2 - Rank clip 02` active clip label while all assigned ranking numbers remain unchanged.
   - [ ] Play 5 distinct assigned video clips sequentially and confirm zero `"Loading preview..."` flash or premature buffering spinner on fast local SSD cuts.
4. **Ranking Identity, Generated Labels, Drag-and-Drop & Persisted Random Shuffle:**
   - [ ] Confirm **Playback Order** lists 5 clips with circular playback positions `1..5` and generated labels `#1 - Rank clip 01` .. `#5 - Rank clip 05` (with zero up/down row buttons).
   - [ ] Drag a row to a new position with pointer drag-and-drop and also test keyboard `ArrowUp` / `ArrowDown` on a focused row; confirm circular playback positions recalculate `1..5` while `#N - Rank clip NN` labels and permanent `rank_number` never change, and Main Preview plays in the exact reordered sequence.
   - [ ] Click **Shuffle** multiple times; confirm visibly distinct random orders each click, immediate update in both **Playback Order** and Main Preview, persistent ranking numbers `1..5` on the video frame with ZERO active-rank highlighting, and active clip label swapping `#N - Rank clip NN` on every segment transition.
   - [ ] Save, close, and reopen the project; confirm shuffled playback order, permanent ranks, and all style settings restore identically.
5. **Canvas Aspect Ratio, Video Height, `object-contain`, Rich-Text Header Bar, Active Clip Label Formatting, Uncapped Sizing & Zero-Lag Live Editing:**
   - [ ] Clear **Video height** (`100` → type `80`, `65`, `100`) without mid-keystroke snapping; verify symmetrical top/bottom spacing at `80%`, full canvas height at `100%`, and bottom transport bar overlaid cleanly without shrinking canvas height.
   - [ ] In **Video Ranking Title**, type `"Ranking funny"`, press **Enter** to create a genuine second line `"baby moments"`, select individual words (`"funny"` → red, `"baby"` → yellow, `"Ranking"` / `"moments"` → white), toggle Bold/Italic and Font Family, insert an emoji at the caret, test Undo/Redo (`Cmd+Z` / `Cmd+Shift+Z` and toolbar buttons), and verify **Main Preview** matches the exact multi-line breaks, per-word colors, typography, alignment, and smooth antialiased stroke.
   - [ ] Test Header Bar Layout & Style (`X`, `Y`, `Width`, `Height`, `Backdrop`, `Opacity`, `Blur`, `Radius`); confirm multi-line titles expand header height cleanly without clipping or resizing/distorting the video, and the project name NEVER appears inside the video frame.
   - [ ] In each slot's **Video Title** tab, verify the generated label (`#1 - Rank clip 01`, `#2 - Rank clip 02`, …) cannot be replaced with custom text (typing/Backspace/Enter cannot alter characters), select individual words (`"#1"`, `"Rank"`, `"clip"`) and apply different colors / font family / font size / bold / italic, verify **Main Preview** renders the exact same per-word styling only when that slot is active, then click **Reset Formatting** and verify defaults restore cleanly.
   - [ ] In each slot's **Number Appearance** tab, verify there is NO editable `Rank Label` input (read-only locked `1.`, `2.`, ... identity), legacy saved `label_override` values never replace actual numbers, and independent X/Y positioning (+ Auto Y reset), Number Size, Number Color, Bold, and smooth Number Stroke Color & Thickness persist independently per slot.
   - [ ] Push numeric controls all the way to their maxima: Header Font Size (`55px` → `96px`), Clip Label Font Size (`52px` → `120px`), and Ranking Number Size (`170%` → `200%`); verify **Main Preview** visibly continues growing at every step with zero hidden cap.
   - [ ] While **Main Preview** is actively playing video, type multi-line text in **Video Ranking Title**, recolor selected words, adjust font sizes, and format words in the **Video Title** tab; verify smooth continuous playback with ZERO decoder restart, ZERO audio stutter/pause, and ZERO `"Loading preview..."` flicker.
   - [ ] Save, close, and reopen the project; verify multi-line rich-text title runs, per-word colors, Active Clip Label word formatting, and all numeric/header settings persist identically.
   - [ ] Test `9:16`, `16:9`, and `1:1` projects (`object-contain`, never stretched/cropped) and per-clip volume (`0–100%`) / per-clip Mute / Main Preview master Mute.
6. **Assembled Scrubbing, Pause/Resume & Fullscreen:**
   - [ ] Pause mid-clip and resume (must resume in place without rewinding to `Start at`).
   - [ ] Scrub forward and backward across clip boundaries (both paused and playing) and test `Home` / `End` keys and Fullscreen toggle.
7. **Single-Owner Playback Coordination:**
   - [ ] Start Main Preview, then passively expand/select another ranking slot card → Main Preview **must keep playing**.
   - [ ] While Main Preview is playing, click **Play** on any Clip Monitor → Main Preview pauses immediately (zero overlapping audio).
   - [ ] While Clip Monitor is playing, click **Play** on Main Preview → Clip Monitor pauses immediately.
8. **Media Deletion, Replacement, Missing/Unsupported & Project Lifecycle:**
   - [ ] While Main Preview is playing Clip 1, delete Clip 2's asset (future segment) via **Project Media** → playback pauses cleanly, duration updates, original file stays intact on Mac.
   - [ ] While Main Preview is playing Clip 1, delete Clip 1's asset or click **Delete All** → playback stops cleanly, returns to `Preview Empty` when empty, original Mac files remain intact, and re-importing works immediately without reopening the project.
   - [ ] Replace an assigned slot's asset while playing → playback stops and loads the replacement cleanly.
   - [ ] Test an `MKV` (`Preview Unsupported`) or moved/missing file: shows honest fallback when alone, or skips cleanly with a non-blocking status pill when other playable clips exist.
   - [ ] Switch projects via **Recently Created** and close the active project while playing → old playback stops cleanly with zero stale audio/video leak.

9. **Stage 2D-5B-R Manual macOS WKWebView Verification Checklist (Blurred Background, Transitions & Editable Clip Labels):**
   - [ ] **1. Empty-canvas slots:** Open a project/draft with 4 unassigned slots → confirm `1., 2., 3., 4.`, ranking header, and canvas background are visible with a non-blocking import hint.
   - [ ] **2. Solid → Blurred while paused:** Assign a landscape (`16:9`) or `80%`-height video to Rank 1, stay paused, and click **General Setting → Canvas Background → Blurred** → confirm the active video's blurred backdrop fills the canvas behind the sharp `object-contain` foreground immediately (without needing to press Play).
   - [ ] **3. Blur intensity & modes:** Drag **Blur Intensity** (`0–100%`) and test presets (`25%`, `50%`, `75%`, `100%`), then switch **Solid** (with color swatches/picker), **Original**, and **Reset** → confirm live updates with zero flicker.
   - [ ] **4. Video → Video transition:** Assign two distinct videos to Rank 1 and Rank 2, enable **Blurred**, play sequentially → confirm blurred background smoothly updates from Video 1 to Video 2 with zero frozen/stale frames and zero doubled audio.
   - [ ] **5. Video → Image → Video transition:** Insert a still image (`.png`/`.jpg`) as Rank 2 between two videos → confirm blurred image backdrop renders on Rank 2 and video mirroring resumes cleanly on Rank 3.
   - [ ] **6. Same-asset consecutive transition:** Assign the same video to Rank 1 (`0s–3s`) and Rank 2 (`6s–9s`) → confirm blurred background updates cleanly to the `6s` frame at the cut.
   - [ ] **7. Scrubbing & Pause/Resume:** Scrub while paused and while playing in Blurred mode → confirm blurred background stays frame-synchronized on every seek and pauses cleanly.
   - [ ] **8. Per-clip Background override:** Open Rank 2's **Background** tab, turn OFF **Inherit Global**, pick a distinct mode/blur/color, verify Rank 2 uses its override while Rank 1 keeps Global, then click **Reset to Global**.
   - [ ] **9. Editable multi-line Clip Label:** Open Rank 1's **Video Title** tab → confirm default text is `Rank clip 01` (never `#1 - Rank clip 01`). Type multi-line text using **Enter**, format individual words with different colors/Bold/Italic/Font Family/Font Size, test alignment (`Left`/`Center`/`Right`), insert an Emoji, and test **Undo/Redo**.
   - [ ] **10. Reset Formatting vs. Reset Label:** Click **Reset Formatting** → confirm edited multi-line text is preserved while styles reset. Click **Reset Label** → confirm label restores to `Rank clip 01`.
   - [ ] **11. Live editing during playback:** While Main Preview is playing, type and recolor words in Clip Label → confirm live preview updates instantaneously with zero decoder restart, zero audio stutter, and zero `"Loading preview..."` flash.
   - [ ] **12. Ranking Number independence:** Edit, hide (**Show** toggle OFF), or clear Clip Labels and click **Shuffle** → confirm Ranking Numbers `1., 2., 3., 4.` remain intact, independent, and unaffected.
   - [ ] **13. Persistence across close/reopen:** Click **Save as Draft**, close the project, and reopen it → confirm Canvas Background mode/blur/color, per-clip background overrides, and multi-line rich-text Clip Labels restore identically.
   - [ ] **14. Aspect ratios & single-owner playback:** Verify Blurred mode & Clip Labels across `9:16`, `16:9`, and `1:1` projects and confirm Clip Monitor ↔ Main Preview mutual exclusion still pauses the other surface immediately.

---

## Part E: Planned Future Checkpoints (Not Implemented Yet — Do Not Mark Passing Until Built)

- [ ] **Milestone 2, Deferred:** Direct HTTPS URL importing with streaming download progress, cancellation, and SSRF verification.
- [ ] **Milestone 5:** Multi-track timeline editing, Web Audio mixing, animations/transitions, and shared SVG overlay rasterization parity verification.
- [ ] **Milestone 6:** `Generate Video Ranking` exports local `.mp4` via local FFmpeg with progress, cancellation, and Reveal in Finder.
