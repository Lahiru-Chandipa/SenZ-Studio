# Design System — SenZ Studio

**Visual Direction:** Precision Dark NLE (inspired by Final Cut Pro, DaVinci Resolve, and native macOS dark Pro Apps)  
**Priority:** High-contrast canvas framing, low eye-strain neutral surfaces, scannable track color coding, and tabular precision for timecodes.

---

## 1. Color Palette & Semantic Tokens

All UI surfaces use layered cool-neutral dark grays so user video frames remain color-accurate and visually prominent. Never use pure `#000000` for UI panels—reserve pure black for the video canvas letterbox/matte.

### 1.1 Surface Hierarchy
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas-matte` | `#090A0D` | Preview viewport background & letterbox surround |
| `--bg-app` | `#111317` | Main window shell, timeline track well |
| `--bg-panel` | `#171A20` | Media Bin, Inspector, Timeline header panels |
| `--bg-elevated` | `#1F232B` | Cards, clip bodies, dropdowns, modals |
| `--bg-hover` | `#272C36` | Hover state for interactive list rows & buttons |
| `--bg-active` | `#303642` | Pressed / selected subtle surface |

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
| `--accent-primary` | `#3B82F6` | Primary CTAs (Export, Create Project), active selection border |
| `--accent-primary-hover` | `#2563EB` | Hover state for primary actions |
| `--playhead-color` | `#EF4444` | Playhead needle & scrubber head (unmistakable across all tracks) |
| `--track-video` | `#2563EB` / `#1D4ED8` | Video & Image clips on Video tracks |
| `--track-ranking` | `#F59E0B` / `#D97706` | Ranking badges & text overlay items on Overlay tracks |
| `--track-audio` | `#10B981` / `#059669` | Audio clips, BGM, and SFX waveforms on Audio tracks |
| `--status-success` | `#22C55E` | Export complete, media ready |
| `--status-warning` | `#F59E0B` | Proxy generating, frame drop/unlinked warning |
| `--status-danger` | `#EF4444` | Missing media file, delete confirmation, export error |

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
