# Database Design — SenZ Studio

**Engine:** Embedded SQLite 3 (WAL mode enabled)  
**Location:** `~/Library/Application Support/com.senzstudio.app/senz_studio.db`  
**Core Rule:** SQLite stores project metadata, timeline structure, and asset references. **Never store video, audio, or image file binaries in SQLite.**

---

## 1. Design Principles

1. **Foreign Keys & Integrity:** `PRAGMA foreign_keys = ON;` must be executed on every SQLite connection open.
2. **Write-Ahead Logging (WAL):** `PRAGMA journal_mode = WAL;` and `PRAGMA synchronous = NORMAL;` enable concurrent reads during background thumbnail/export status updates without UI stalls.
3. **Integer Microseconds (`INTEGER` / `i64`):** All timeline positions, durations, trim offsets, and transition durations are stored in microseconds (`us`, `1_000_000 = 1s`).
4. **Hybrid Relational + Versioned JSON:** Structural relationships are normalized columns with indexes; extensible item/effect styling (`properties_json`, `settings_json`) uses versioned JSON validated by Zod (TS) and `serde` (Rust).
5. **Forward-Only Numbered Migrations:** Schema changes live in `src-tauri/migrations/0001_*.sql`, tracked by a `schema_migrations` table.

---

## 2. Entity-Relationship Overview

```text
projects (1) ──< (N) media_assets
   │
   ├──< (N) tracks ──< (N) timeline_items >── (0..1) media_assets
   │                          │
   │                          └──< (0..2) transitions (left/right boundary)
   │
   └──< (N) export_jobs
```

---

## 3. Core Schema Specification (Planned `0001_init.sql`)

### 3.1 `schema_migrations`
Tracks applied SQL migrations deterministically.
- `version` (`INTEGER PRIMARY KEY`)
- `name` (`TEXT NOT NULL`)
- `applied_at` (`TEXT NOT NULL` — ISO-8601 UTC)

### 3.2 `projects`
Top-level editing project record.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `name` | `TEXT` | `NOT NULL` |
| `width` | `INTEGER` | `NOT NULL` (e.g. `1080`, `1920`) |
| `height` | `INTEGER` | `NOT NULL` (e.g. `1920`, `1080`) |
| `fps_num` | `INTEGER` | `NOT NULL DEFAULT 30` |
| `fps_den` | `INTEGER` | `NOT NULL DEFAULT 1` |
| `background_color` | `TEXT` | `NOT NULL DEFAULT '#000000'` |
| `settings_json` | `TEXT` | `NOT NULL DEFAULT '{}'` (ranking defaults, snap config, schema_version) |
| `last_opened_at` | `TEXT` | `NOT NULL` (ISO-8601 UTC) |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

### 3.3 `media_assets`
Metadata and filesystem pointer for imported local files.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES projects(id) ON DELETE CASCADE` |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('video', 'image', 'audio'))` |
| `display_name` | `TEXT` | `NOT NULL` |
| `file_path` | `TEXT` | `NOT NULL` (absolute canonical local path) |
| `file_size_bytes` | `INTEGER` | `NOT NULL` |
| `content_hash` | `TEXT` | `NOT NULL` (fast partial SHA-256 for relink matching) |
| `duration_us` | `INTEGER` | `NULL` for images; `>= 0` for video/audio |
| `width` | `INTEGER` | `NULL` for audio |
| `height` | `INTEGER` | `NULL` for audio |
| `fps_num` | `INTEGER` | `NULL` for image/audio |
| `fps_den` | `INTEGER` | `NULL` for image/audio |
| `has_audio` | `INTEGER` | `NOT NULL DEFAULT 0` (`0` or `1`) |
| `codec_name` | `TEXT` | `NULL` (from FFprobe) |
| `thumbnail_path` | `TEXT` | `NULL` (relative to project cache dir) |
| `waveform_path` | `TEXT` | `NULL` (relative to project cache dir) |
| `proxy_path` | `TEXT` | `NULL` (relative to project cache dir) |
| `is_missing` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `imported_at` | `TEXT` | `NOT NULL` |

Index: `idx_media_assets_project_id ON media_assets(project_id)`.

### 3.4 `tracks`
Ordered timeline lanes.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES projects(id) ON DELETE CASCADE` |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('video', 'overlay', 'audio'))` |
| `name` | `TEXT` | `NOT NULL` (e.g. `"Video 1"`, `"Ranks & Text"`, `"BGM"`) |
| `order_index` | `INTEGER` | `NOT NULL` (stacking/display order) |
| `is_muted` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_solo` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_locked` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_hidden` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `created_at` | `TEXT` | `NOT NULL` |

Index: `idx_tracks_project_order ON tracks(project_id, order_index)`.

### 3.5 `timeline_items`
All placed clips, ranking cards, and text overlays on tracks.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES projects(id) ON DELETE CASCADE` |
| `track_id` | `TEXT` | `NOT NULL REFERENCES tracks(id) ON DELETE CASCADE` |
| `media_asset_id` | `TEXT` | `NULL REFERENCES media_assets(id) ON DELETE RESTRICT` |
| `item_kind` | `TEXT` | `NOT NULL CHECK (item_kind IN ('video_clip', 'image_clip', 'audio_clip', 'ranking_overlay', 'text_overlay'))` |
| `label` | `TEXT` | `NOT NULL DEFAULT ''` |
| `start_us` | `INTEGER` | `NOT NULL CHECK (start_us >= 0)` (position on timeline) |
| `duration_us` | `INTEGER` | `NOT NULL CHECK (duration_us > 0)` |
| `source_in_us` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (source_in_us >= 0)` |
| `source_out_us` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (source_out_us >= 0)` |
| `volume` | `REAL` | `NOT NULL DEFAULT 1.0` (`0.0` to `2.0`) |
| `fade_in_us` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `fade_out_us` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_muted` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `properties_json` | `TEXT` | `NOT NULL DEFAULT '{}'` |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

Indexes:
- `idx_timeline_items_project ON timeline_items(project_id)`
- `idx_timeline_items_track_start ON timeline_items(track_id, start_us)`

#### `properties_json` Contract (Schema Versioned)
Every `properties_json` object carries `"schemaVersion": 1` plus type-specific fields:
- **Visual clips (`video_clip`, `image_clip`):** `transform` (`x`, `y`, `scale`, `fitMode: 'cover' | 'contain' | 'fill'`, `opacity`), `enterAnimation`, `exitAnimation`.
- **Ranking overlays (`ranking_overlay`):** `rankNumber` / `rankLabel`, `title`, `subtitle`, `presetId`, `style` (font, size, color, badgeColor, radius, shadow), `position`, `enterAnimation`, `exitAnimation`.
- **Text overlays (`text_overlay`):** `text`, `style`, `position`, `enterAnimation`, `exitAnimation`.

### 3.6 `transitions`
Transitions bound to a clip edge or clip boundary.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES projects(id) ON DELETE CASCADE` |
| `track_id` | `TEXT` | `NOT NULL REFERENCES tracks(id) ON DELETE CASCADE` |
| `from_item_id` | `TEXT` | `NULL REFERENCES timeline_items(id) ON DELETE CASCADE` |
| `to_item_id` | `TEXT` | `NULL REFERENCES timeline_items(id) ON DELETE CASCADE` |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('crossfade', 'slide_left', 'slide_right', 'wipe', 'dip_black'))` |
| `duration_us` | `INTEGER` | `NOT NULL CHECK (duration_us > 0)` |
| `properties_json` | `TEXT` | `NOT NULL DEFAULT '{}'` |

### 3.7 `export_jobs`
Local export audit trail and last-used preset recall.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES projects(id) ON DELETE CASCADE` |
| `output_path` | `TEXT` | `NOT NULL` |
| `preset_id` | `TEXT` | `NOT NULL` |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'cancelled', 'failed'))` |
| `error_message` | `TEXT` | `NULL` |
| `started_at` | `TEXT` | `NOT NULL` |
| `finished_at` | `TEXT` | `NULL` |

---

## 4. Deletion & Cache Consistency Rules

- **Removing a Media Asset (`media_assets`):** Prevented (`ON DELETE RESTRICT`) while referenced by active `timeline_items`; UI offers "Remove from Timeline & Delete Asset" or blocks with an explicit prompt.
- **Deleting a Project:** Cascades in SQLite (`projects` -> `tracks`, `media_assets`, `timeline_items`, `transitions`, `export_jobs`) and triggers Rust cleanup of `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`—never touching original user source files.
- **Undo/Redo Persistence:** Undo/Redo operates on timeline commands in memory and commits resulting `timeline_items` / `transitions` state atomically to SQLite inside a single `BEGIN IMMEDIATE ... COMMIT` transaction.
