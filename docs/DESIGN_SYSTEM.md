# Design System — SenZ Studio

**Visual Direction:** Precision Dark NLE (inspired by Final Cut Pro, DaVinci Resolve, and native macOS dark Pro Apps)  
**Priority:** High-contrast canvas framing, low eye-strain neutral surfaces, scannable track color coding, and tabular precision for timecodes.

---

## 1. Color Palette & Semantic Tokens

All UI surfaces use layered cool-neutral dark grays so user video frames remain color-accurate and visually prominent. Never use pure `#000000` for UI panels—reserve pure black for the video canvas letterbox/matte.

### 1.1 Surface Hierarchy
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas-matte` | `#090A0D` | Deep video matte / letterbox surround |
| `--bg-app` | `#080B14` | Main application midnight canvas |
| `--bg-sidebar` | `#0D111D` | Persistent left navigation sidebar & right preview rail |
| `--bg-panel` | `#131826` | Editor section cards (`Video Ranking Title`, `General Setting`, clip cards) & artwork frames |
| `--bg-elevated` | `#192033` | Elevated chips, sliders track background, icon badges |
| `--bg-input` | `#0B0E18` | Recessed inputs, toolbar pill groups, timeline & slider wells |
| `--bg-preview-frame` | `#2C2D31` | Tall rounded `9:16` Preview stage frame |
| `--bg-hover` | `#1D253A` | Hover state for interactive nav rows & controls |
| `--bg-active` | `#202A42` | Active sidebar navigation bar |

### 1.2 Borders & Dividers
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--border-subtle` | `rgba(255, 255, 255, 0.07)` | Panel splitters, ruler ticks, track dividers |
| `--border-strong` | `rgba(255, 255, 255, 0.14)` | Inputs, modal edges, clip outlines |
| `--border-focus` | `#3B82F6` | Keyboard focus ring (`2px` outer glow/outline) |

### 1.3 Text Hierarchy
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--text-primary` | `#F3F4F6` | Headings, active labels, primary values |
| `--text-secondary` | `#9CA3AF` | Inspector field labels, secondary metadata |
| `--text-muted` | `#6B7280` | Disabled labels, timeline subtle ruler markers |

### 1.4 Accents & Track Semantics
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--accent-primary` | `#3B5BFF` | Primary CTAs (`Save as Draft`, `Generate Video Ranking`), active category pill, toggles, active tabs |
| `--accent-primary-hover` | `#4D6BFF` | Hover state for primary actions |
| `--accent-primary-bright` | `#5B82FF` | Two-tone tool card accent headings, sliders, dashed `+ Add More Video` label |
| `--accent-primary-subtle` / `-border` | `rgba(59,91,255,0.16)` / `0.42` | Active badges, subtle highlights, artwork connectors |
| `--accent-gradient` | `linear-gradient(90deg, #3355FF, #5273FF)` | Brand mark & primary export action (`Generate Video Ranking`) |
| `--playhead-color` / `--trim-end-color` | `#EF4444` | Playhead needle & clip right-end trim marker |
| `--trim-start-color` | `#FACC15` | Clip left-start (`IN`) trim marker on clip timeline |
| `--track-video` | `#3B5BFF` | Video & Image clips on Video tracks |
| `--track-ranking` | `#F59E0B` (`-subtle` / `-border` at `0.15` / `0.36`) | Ranking numbers & overlay items |
| `--track-audio` | `#10B981` (`-subtle` at `0.12`) | Audio clips, BGM, and SFX waveforms |
| `--tool-violet` / `--tool-cyan` / `--tool-rose` | `#8B5CF6` / `#06B6D4` / `#F43F5E` | Local SVG/CSS creative-tool card artwork accents (`-subtle` at `0.20–0.22`) |
| `--status-success` | `#22C55E` (`-subtle` / `-border` at `0.12` / `0.32`) | Playback order confirmation bar, start-at indicator, export complete |
| `--status-warning` | `#F59E0B` | Proxy generating, unlinked warning |
| `--status-danger` | `#EF4444` | End-at indicator, missing media file, delete confirmation |

---

## 2. Typography

- **UI Sans:** `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif`
- **Monospace / Timecodes:** `"SF Mono", ui-monospace, Menlo, monospace`
- **Mandatory `tabular-nums`:** All timecodes (`00:01:14:12`), durations (`3.20s`), percentages, pixel coordinates, and dB readouts **must** use `font-variant-numeric: tabular-nums` so numbers never jitter during playback or scrubbing.

### Type Scale (Desktop Dense UI)
| Role | Size / Line Height | Weight |
| :--- | :--- | :--- |
| **Window / Modal Title** | `15px / 20px` | `600` |
| **Panel Header** | `12px / 16px` (uppercase tracking `0.04em`) | `600` |
| **Body / Control Label** | `12px / 16px` | `500` |
| **Dense Inspector Value / Badge** | `11px / 14px` | `500` |
| **Timeline Ruler / Timecode** | `11px / 14px` (mono, tabular) | `500` |

---

## 3. Spacing, Radii & Layout Metrics

- **4px Base Grid:** `4px`, `8px`, `12px`, `16px`, `24px`.
- **Compact Desktop Controls:**
  - Toolbar height: `40px`
  - Input / Button height: `28px` (standard), `24px` (compact inspector), `32px` (modal primary CTA)
  - Track row heights: `56px` (Video), `40px` (Overlay/Ranking), `48px` (Audio)
  - Track header column width: `168px`
- **Border Radii:**
  - Timeline clips & inputs: `4px`
  - Buttons & dropdown items: `6px`
  - Modals & floating popovers: `10px`

---

## 4. Iconography & Visual Affordances

- **Icon Set:** `lucide-react` (`14px`–`16px` in toolbars/inspectors, `1.5px` stroke).
- **Trim Handles:** `6px` wide interactive edge zones on selected/hovered clips with a subtle vertical grip bar (`rgba(255,255,255,0.45)`), cursor `ew-resize`.
- **Snapping Guides:** `1px` bright yellow/cyan vertical snap line spanning all tracks when dragging aligns with playhead or adjacent clip edges.
- **Waveforms:** Rendered cleanly inside audio clip bodies (`#34D399` at `65%` opacity) scaled dynamically by clip volume.

---

## 5. Tailwind Integration Rule

Design tokens must be defined once in `src/styles/tokens.css` as CSS custom properties and mapped into Tailwind theme utilities so components never hardcode arbitrary hex colors like `#1e1e1e`.
