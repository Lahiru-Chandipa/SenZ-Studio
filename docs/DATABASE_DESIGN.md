# Database Design — SenZ Studio

**Engine:** Embedded SQLite 3 via Rust **`rusqlite` (`bundled` feature)**  
**Topology:** Hybrid Two-Tier Storage — Global App Registry (`app.db`) + Per-Project Editing Database (`project.db`)  
**Core Rule:** SQLite stores project metadata, registry entries, timeline structure, and validated asset references. **Never store video, audio, or image file binaries in SQLite.**

---

## 1. Hybrid Database Architecture

1. **Global Application Database (`app.db`):**
   - **Path:** `~/Library/Application Support/com.senzstudio.app/app.db`
   - **Purpose:** Stores the Project Registry (known projects, directory paths, cached summary metadata for the Project Hub), Recent Projects ordering, and Application Settings (e.g., default projects root, optional local FFmpeg path override, UI preferences).
2. **Per-Project Database (`project.db`):**
   - **Path:** `<ProjectDir>/project.db` (e.g., inside the project's structured directory alongside `project.json`, `assets/`, and `backups/`).
   - **Purpose:** Stores all editing state for a single project (`project_config`, `media_assets`, `tracks`, `timeline_items`, `transitions`, `export_jobs`).
   - **Why Hybrid:** Isolates project corruption risk, keeps WAL files small, enables per-project backups (`<ProjectDir>/backups/`), and makes individual projects portable without bloating a single global database.

---

## 2. `rusqlite` (`bundled`) Integration & Non-Blocking Runtime Design

### 2.1 Why `rusqlite` (`bundled`)
- Compiles a known, pinned SQLite version directly into the Rust binary (with FTS/JSON/backup APIs), eliminating dependency on varying host macOS `libsqlite3` builds.
- Synchronous, deterministic transaction semantics align naturally with local desktop NLE command batches.

### 2.2 Non-Blocking Execution Model
- **Zero UI / Async Reactor Blocking:** Tauri command handlers and async tasks must **never** run `rusqlite` calls directly on the main UI thread or Tokio async worker threads.
- **Connection Ownership:**
  - `GlobalDb` wraps a `Mutex<rusqlite::Connection>` (or dedicated single-writer worker channel) invoked strictly inside `tokio::task::spawn_blocking`.
  - `ProjectDb` wraps the currently open project's `rusqlite::Connection`, also accessed strictly via `tokio::task::spawn_blocking` (or a dedicated per-project DB thread), serializing write transactions cleanly.

### 2.3 Connection Lifecycle & Pragmas
Every opened SQLite connection (`app.db` and `project.db`) executes on open:
```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA temp_store = MEMORY;
```
- **`GlobalDb` Lifecycle:** Opened once at application startup (`lib.rs` setup), runs `migrations/global/`, remains available until app exit, and runs `PRAGMA wal_checkpoint(TRUNCATE)` on clean shutdown.
- **`ProjectDb` Lifecycle:**
  - Opened lazily when the user opens or creates a project; runs `migrations/project/` inside a transaction (creating an automatic pre-migration backup in `<ProjectDir>/backups/` if upgrading an existing schema version).
  - Closed explicitly when switching projects, deleting a project, or exiting the app—running `PRAGMA wal_checkpoint(TRUNCATE)` before dropping the connection so `project.db` is self-contained on disk.

### 2.4 Transaction Handling
- All multi-step writes (project creation, timeline command batches, media import registration, asset relinking) use explicit `BEGIN IMMEDIATE` transactions via `conn.transaction_with_behavior(TransactionBehavior::Immediate)`.
- Uncommitted transactions roll back automatically on error/drop (`Drop` guard), preserving atomic consistency.

### 2.5 Forward-Only Migrations
- Embedded via `include_str!` from `src-tauri/migrations/global/` and `src-tauri/migrations/project/`.
- Each database maintains its own `schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`.
- Migration runner compares `MAX(version)` against embedded scripts, applies pending migrations sequentially inside `BEGIN IMMEDIATE ... COMMIT`, and never edits previously released migration files.

### 2.6 Error Mapping (`rusqlite::Error` -> `AppError`)
Rust database modules never call `.unwrap()` or `.expect()`. Errors map deterministically to structured IPC codes:
- `SQLITE_BUSY` / lock timeout -> `AppError::DbBusy` (`retryable: true`)
- `SQLITE_CONSTRAINT_FOREIGNKEY` (e.g., deleting a referenced `media_asset`) -> `AppError::AssetInUse` or `AppError::DbConstraintViolation`
- File missing / unreadable / corrupt header -> `AppError::ProjectDbNotFound` / `AppError::DbCorrupt`
- Migration mismatch (newer DB opened by older app) -> `AppError::UnsupportedSchemaVersion`

---

## 3. Global Database Schema (`app.db` — Implemented `0001_global_init.sql`)

### 3.1 `schema_migrations`
- `version` (`INTEGER PRIMARY KEY`), `name` (`TEXT NOT NULL`), `applied_at` (`TEXT NOT NULL`)

### 3.2 `project_registry`
Tracks known local projects for the Project Hub without opening every `project.db` at startup.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID matching `project_config.id`) |
| `name` | `TEXT` | `NOT NULL` |
| `project_dir` | `TEXT` | `NOT NULL UNIQUE` (canonical absolute path to `<ProjectDir>`) |
| `width` | `INTEGER` | `NOT NULL` |
| `height` | `INTEGER` | `NOT NULL` |
| `fps_num` | `INTEGER` | `NOT NULL` |
| `fps_den` | `INTEGER` | `NOT NULL` |
| `duration_us` | `INTEGER` | `NOT NULL DEFAULT 0` (cached summary for Hub card) |
| `preview_thumb_path` | `TEXT` | `NULL` (optional cached Hub thumbnail) |
| `last_opened_at` | `TEXT` | `NOT NULL` (ISO-8601 UTC) |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

Index: `idx_project_registry_last_opened ON project_registry(last_opened_at DESC)`.

### 3.3 `app_settings`
Key-value settings table for application-level preferences.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `key` | `TEXT` | `PRIMARY KEY` (e.g. `'default_projects_root'`, `'ffmpeg_path_override'`) |
| `value_json` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

---

## 4. Per-Project Database Schema (`project.db` — Implemented `0001_project_init.sql` + `0002_media_content_hash_index.sql`)

```text
project_config (1 row) ──< (0..1) ranking_configs ──< (0..N) ranking_clips >── (0..1) media_assets
import_jobs (0..N) ──> (0..1) media_assets
media_assets (1) ──< (0..N) timeline_items >── (1) tracks
                                   │
                                   └──< (0..2) transitions
export_jobs (standalone audit log per project)
```

### 4.1 `schema_migrations`
- `version` (`INTEGER PRIMARY KEY`), `name` (`TEXT NOT NULL`), `applied_at` (`TEXT NOT NULL`)

### 4.2 `project_config`
Single-row configuration table (`id` matches `project_registry.id` in `app.db`).

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `name` | `TEXT` | `NOT NULL` |
| `width` | `INTEGER` | `NOT NULL` (e.g. `1080`, `1920`) |
| `height` | `INTEGER` | `NOT NULL` (e.g. `1920`, `1080`) |
| `fps_num` | `INTEGER` | `NOT NULL DEFAULT 30` |
| `fps_den` | `INTEGER` | `NOT NULL DEFAULT 1` |
| `background_color` | `TEXT` | `NOT NULL DEFAULT '#000000'` |
| `settings_json` | `TEXT` | `NOT NULL DEFAULT '{}'` (ranking defaults, snap config, `schemaVersion`) |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

### 4.3 `media_assets`
Metadata and validated filesystem pointer for imported local files and project-owned URL-acquired media.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('video', 'image', 'audio'))` |
| `display_name` | `TEXT` | `NOT NULL` (sanitized UI display name) |
| `storage_mode` | `TEXT` | `NOT NULL DEFAULT 'external' CHECK (storage_mode IN ('external', 'project_local', 'url_downloaded'))` |
| `source_type` | `TEXT` | `NOT NULL DEFAULT 'local_file' CHECK (source_type IN ('local_file', 'url'))` |
| `source_url` | `TEXT` | `NULL` (sanitized provenance URL for URL imports; never treated as imported without verified local `file_path`) |
| `source_provider` | `TEXT` | `NULL` (e.g. `'direct_media_url'`, or future authorized provider ID) |
| `file_path` | `TEXT` | `NOT NULL` (canonical absolute path if `external`, or relative to `<ProjectDir>/assets/` if `project_local`/`url_downloaded`) |
| `file_size_bytes` | `INTEGER` | `NOT NULL` |
| `content_hash` | `TEXT` | `NOT NULL` (definitive full-file streaming SHA-256 hex digest for deduplication and missing-media relink verification) |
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

Indexes: `idx_media_assets_kind ON media_assets(kind)` (`0001`) and `idx_media_assets_content_hash ON media_assets(content_hash)` (`0002`, supporting atomic full-file SHA-256 duplicate detection and SHA-256-verified external relinking).

### 4.3.1 `import_jobs`
Tracks URL and local import job lifecycle, progress persistence, failures, and retries in `project.db`.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `source_kind` | `TEXT` | `NOT NULL CHECK (source_kind IN ('local_file', 'url'))` |
| `source_input` | `TEXT` | `NOT NULL` (sanitized URL or local path) |
| `provider_id` | `TEXT` | `NULL` (`'direct_media_url'`, `'youtube'`, etc.) |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('queued', 'validating', 'downloading', 'verifying', 'probing', 'completed', 'cancelled', 'unsupported', 'auth_required', 'failed'))` |
| `bytes_downloaded` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `total_bytes` | `INTEGER` | `NULL` |
| `media_asset_id` | `TEXT` | `NULL REFERENCES media_assets(id) ON DELETE SET NULL` |
| `error_code` | `TEXT` | `NULL` (maps to `AppError` code) |
| `error_message` | `TEXT` | `NULL` |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |
| `finished_at` | `TEXT` | `NULL` |

Index: `idx_import_jobs_status_updated ON import_jobs(status, updated_at DESC)`.

### 4.3.2 `ranking_configs`
Project-level Video Ranking workspace configuration (`Video Ranking Title`, `General Setting`, and `Playback Order`).

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `project_id` | `TEXT` | `NOT NULL UNIQUE REFERENCES project_config(id) ON DELETE CASCADE` |
| `title_text` | `TEXT` | `NOT NULL DEFAULT ''` |
| `title_style_json` | `TEXT` | `NOT NULL DEFAULT '{"schemaVersion":1}'` (font, size, bold/italic, align, color, stroke, drag title) |
| `video_height_percent` | `INTEGER` | `NOT NULL DEFAULT 80 CHECK (video_height_percent >= 10 AND video_height_percent <= 100)` |
| `background_color` | `TEXT` | `NOT NULL DEFAULT '#2B2A2A'` |
| `enable_caption` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (enable_caption IN (0, 1))` |
| `custom_playback_order` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (custom_playback_order IN (0, 1))` |
| `playback_mode` | `TEXT` | `NOT NULL DEFAULT 'manual' CHECK (playback_mode IN ('manual', 'shuffle'))` |
| `updated_at` | `TEXT` | `NOT NULL` |

### 4.3.3 `ranking_clips`
Ordered Video Ranking clip cards linked to external or URL-acquired `media_assets`.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `ranking_config_id` | `TEXT` | `NOT NULL REFERENCES ranking_configs(id) ON DELETE CASCADE` |
| `rank_number` | `INTEGER` | `NOT NULL CHECK (rank_number >= 1)` |
| `playback_order` | `INTEGER` | `NOT NULL CHECK (playback_order >= 0)` |
| `media_asset_id` | `TEXT` | `NULL REFERENCES media_assets(id) ON DELETE RESTRICT` |
| `start_us` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (start_us >= 0)` |
| `end_us` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (end_us >= start_us)` |
| `volume` | `REAL` | `NOT NULL DEFAULT 1.0 CHECK (volume >= 0.0 AND volume <= 2.0)` |
| `title_text` | `TEXT` | `NOT NULL DEFAULT ''` |
| `properties_json` | `TEXT` | `NOT NULL DEFAULT '{"schemaVersion":1}'` (`schemaVersion: 1` JSON validated by `domain/ranking.rs` & `schemas/ranking.ts`: `position`, `number_appearance`, `title_style`, `animation_transition`, `voiceover_volume`, `sfx_gain`) |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

Indexes:
- `idx_ranking_clips_playback_order ON ranking_clips(ranking_config_id, playback_order ASC)` (`0001`).
- `idx_ranking_clips_media_asset ON ranking_clips(media_asset_id)` (`0003`, supports fast shared-asset reference lookups and safe relink/missing-media status resolution).
- `idx_ranking_clips_rank_number ON ranking_clips(ranking_config_id, rank_number ASC)` (`0003`, supports ordered slot listing and rank compaction).

Multiple `ranking_clips` rows may reference the same `media_asset_id` simultaneously while maintaining completely independent `start_us`, `end_us`, `volume`, `title_text`, and `properties_json`. Clearing a slot (`media_asset_id = NULL`) or deleting a slot never deletes the underlying `media_assets` record.

### 4.4 `tracks`
Ordered timeline lanes.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('video', 'overlay', 'audio'))` |
| `name` | `TEXT` | `NOT NULL` (e.g. `"Video 1"`, `"Ranks & Text"`, `"BGM"`) |
| `order_index` | `INTEGER` | `NOT NULL` (stacking/display order) |
| `is_muted` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_solo` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_locked` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `is_hidden` | `INTEGER` | `NOT NULL DEFAULT 0` |
| `created_at` | `TEXT` | `NOT NULL` |

Index: `idx_tracks_order ON tracks(order_index)`.

### 4.5 `timeline_items`
All placed clips, ranking cards, and text overlays on tracks.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `track_id` | `TEXT` | `NOT NULL REFERENCES tracks(id) ON DELETE CASCADE` |
| `media_asset_id` | `TEXT` | `NULL REFERENCES media_assets(id) ON DELETE RESTRICT` |
| `item_kind` | `TEXT` | `NOT NULL CHECK (item_kind IN ('video_clip', 'image_clip', 'audio_clip', 'ranking_overlay', 'text_overlay'))` |
| `label` | `TEXT` | `NOT NULL DEFAULT ''` |
| `start_us` | `INTEGER` | `NOT NULL CHECK (start_us >= 0)` |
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

Index: `idx_timeline_items_track_start ON timeline_items(track_id, start_us)`.

#### `properties_json` Contract (Schema Versioned)
Every `properties_json` object carries `"schemaVersion": 1` plus shared composition fields consumed by both Preview and Export:
- **Visual clips (`video_clip`, `image_clip`):** `transform` (`x`, `y`, `scale`, `fitMode: 'cover' | 'contain' | 'fill'`, `opacity`), `enterAnimation`, `exitAnimation`.
- **Ranking overlays (`ranking_overlay`):** `rankNumber` / `rankLabel`, `title`, `subtitle`, `presetId`, `svgTemplateId`, `style` (fontFamily, fontSize, color, badgeColor, radius, shadow), `layoutBox` (`x`, `y`, `width`, `height`), `enterAnimation`, `exitAnimation`.
- **Text overlays (`text_overlay`):** `text`, `svgTemplateId`, `style`, `layoutBox`, `enterAnimation`, `exitAnimation`.

### 4.6 `transitions`
Transitions bound to clip edges/boundaries.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `track_id` | `TEXT` | `NOT NULL REFERENCES tracks(id) ON DELETE CASCADE` |
| `from_item_id` | `TEXT` | `NULL REFERENCES timeline_items(id) ON DELETE CASCADE` |
| `to_item_id` | `TEXT` | `NULL REFERENCES timeline_items(id) ON DELETE CASCADE` |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('crossfade', 'slide_left', 'slide_right', 'wipe', 'dip_black'))` |
| `duration_us` | `INTEGER` | `NOT NULL CHECK (duration_us > 0)` |
| `properties_json` | `TEXT` | `NOT NULL DEFAULT '{}'` |

### 4.7 `export_jobs`
Per-project local export history and preset recall.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` (UUID) |
| `output_path` | `TEXT` | `NOT NULL` |
| `preset_id` | `TEXT` | `NOT NULL` |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'cancelled', 'failed'))` |
| `error_message` | `TEXT` | `NULL` |
| `started_at` | `TEXT` | `NOT NULL` |
| `finished_at` | `TEXT` | `NULL` |

---

## 5. Deletion, Backup & Consistency Rules

- **Removing a Media Asset (`media_assets`):** Prevented (`ON DELETE RESTRICT`) while referenced by active `timeline_items`; UI prompts before cascading removal. If `storage_mode = 'url_downloaded'`, deleting the asset removes its project-owned file under `<ProjectDir>/assets/imported/`; external user files (`storage_mode = 'external'`) are **never** deleted.
- **Deleting a Project:** Removes its entry from `app.db` (`project_registry`), deletes `<ProjectDir>` (including project-owned `assets/imported/` files, while never deleting external user source files), and cleans up `~/Library/Caches/com.senzstudio.app/projects/<project_id>/`.
- **Backups:** Created inside `<ProjectDir>/backups/` using SQLite's online backup API (`rusqlite::backup::Backup`) or `VACUUM INTO` so backups are atomic and safe even under WAL mode.
- **Registry Sync:** When `project.db` updates project name, resolution, FPS, or timeline duration, `GlobalDb` updates the corresponding summary row in `app.db` (`project_registry`).
