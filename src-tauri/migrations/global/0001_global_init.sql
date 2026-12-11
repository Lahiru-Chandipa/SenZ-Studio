-- SenZ Studio Global Application Database — Initial Schema (v1)
-- Location: ~/Library/Application Support/com.senzstudio.app/app.db

CREATE TABLE IF NOT EXISTS project_registry (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    project_dir TEXT NOT NULL UNIQUE,
    width INTEGER NOT NULL CHECK (width > 0),
    height INTEGER NOT NULL CHECK (height > 0),
    fps_num INTEGER NOT NULL CHECK (fps_num > 0),
    fps_den INTEGER NOT NULL CHECK (fps_den > 0),
    duration_us INTEGER NOT NULL DEFAULT 0 CHECK (duration_us >= 0),
    preview_thumb_path TEXT NULL,
    last_opened_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_project_registry_last_opened
    ON project_registry(last_opened_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
