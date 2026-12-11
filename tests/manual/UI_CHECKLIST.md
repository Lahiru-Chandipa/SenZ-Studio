# Manual UI & Accessibility Checklist — SenZ Studio

**Scope:** macOS Desktop Shell, Navigation, Home Creative Tools Dashboard, and Coming Soon Views  
**How to Run:** Launch `pnpm tauri dev` and verify inside the native macOS desktop window (`1200×760` default, also test resizing down to `900×600` minimum).

---

## 1. Application Launch & Window Chrome
- [ ] Native macOS window opens cleanly with title `SenZ Studio` and dark background (`#111317` / `#080B14`) with no bright white flash.
- [ ] Window resizes smoothly down to `900×600` without horizontal overflow or clipped sidebar items.
- [ ] Zero uncaught JavaScript errors or Rust backend panics in terminal output.

## 2. Persistent Left Sidebar
- [ ] Brand mark (`SenZ Studio`) and collapse button (`PanelLeft`) are aligned at top of sidebar.
- [ ] Primary links (`Home`, `Library`), `All Tools` (`Video Ranking`, `Auto Clipping`, `Full Video Editor`, `AI Video Generator`, `Image Tools`, `Voiceover Tools`, `Split Screen`), and `Others` (`Settings`, `Help`) render in order from `src/app/navigation.ts`.
- [ ] `Video Ranking` is visually highlighted as the active available creative tool.
- [ ] Clicking the sidebar collapse toggle shrinks the rail cleanly (`216px` ↔ `64px`) with icon tooltips/accessible labels intact.
- [ ] Active navigation state (`aria-current="page"`) updates immediately on every click.

## 3. Home — Creative Tools Dashboard
- [ ] `Creative Tools` heading and subtle dark atmospheric backdrop render cleanly offline (zero external network requests).
- [ ] Category filter pills (`All`, `Video`, `Images`, `Other`) switch active state (solid royal-blue active pill) and filter cards accurately.
- [ ] 3-column grid adapts cleanly (`1` / `2` / `3` columns) with crisp offline CSS/SVG artwork and two-tone uppercase titles (`VIDEO RANKING`, `AUTO CLIPPING`, etc.).
- [ ] Clicking `VIDEO RANKING` opens the Video Ranking workspace.
- [ ] Clicking any unfinished tool card opens its dedicated Coming Soon page inside the app shell.

## 4. Coming Soon Pages
- [ ] Clicking `Library`, `Auto Clipping`, `Full Video Editor`, `AI Video Generator`, `Image Tools`, `Voiceover Tools`, `Split Screen`, `Settings`, or `Help` shows the tool's name, `"Under Development"` / `"Coming Soon"` status, planned description, and **Back to Home** button.
- [ ] Clicking **Back to Home** returns cleanly to `Creative Tools`.
- [ ] Sidebar navigation remains fully functional while on any Coming Soon page.

## 5. Keyboard & Accessibility
- [ ] `Tab` / `Shift+Tab` moves focus across sidebar items, category tabs, and tool cards with clear visible blue focus rings (`--border-focus`).
- [ ] `Enter` / `Space` activates focused navigation buttons and category tabs.
- [ ] All timecodes and numeric counters use monospace `tabular-nums` alignment without jitter.
