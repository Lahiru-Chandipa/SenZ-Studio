-- SenZ Studio Per-Project Database — Initial Schema (v1)
-- Location: <ProjectDir>/project.db
-- Core invariant: Large media binaries are NEVER stored as BLOBs in SQLite.

CREATE TABLE IF NOT EXISTS project_config (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    width INTEGER NOT NULL CHECK (width > 0),
    height INTEGER NOT NULL CHECK (height > 0),
    fps_num INTEGER NOT NULL DEFAULT 30 CHECK (fps_num > 0),
    fps_den INTEGER NOT NULL DEFAULT 1 CHECK (fps_den > 0),
    background_color TEXT NOT NULL DEFAULT '#000000',
    settings_json TEXT NOT NULL DEFAULT '{"schemaVersion":1}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('video', 'image', 'audio')),
    display_name TEXT NOT NULL,
    storage_mode TEXT NOT NULL DEFAULT 'external'
        CHECK (storage_mode IN ('external', 'project_local', 'url_downloaded')),
    source_type TEXT NOT NULL DEFAULT 'local_file'
        CHECK (source_type IN ('local_file', 'url')),
    source_url TEXT NULL,
    source_provider TEXT NULL,
    file_path TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes >= 0),
    content_hash TEXT NOT NULL,
    duration_us INTEGER NULL CHECK (duration_us IS NULL OR duration_us >= 0),
    width INTEGER NULL CHECK (width IS NULL OR width > 0),
    height INTEGER NULL CHECK (height IS NULL OR height > 0),
    fps_num INTEGER NULL CHECK (fps_num IS NULL OR fps_num > 0),
    fps_den INTEGER NULL CHECK (fps_den IS NULL OR fps_den > 0),
    has_audio INTEGER NOT NULL DEFAULT 0 CHECK (has_audio IN (0, 1)),
    codec_name TEXT NULL,
    thumbnail_path TEXT NULL,
    waveform_path TEXT NULL,
    proxy_path TEXT NULL,
    is_missing INTEGER NOT NULL DEFAULT 0 CHECK (is_missing IN (0, 1)),
    imported_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_assets_kind
    ON media_assets(kind);

CREATE TABLE IF NOT EXISTS import_jobs (
    id TEXT PRIMARY KEY,
    source_kind TEXT NOT NULL CHECK (source_kind IN ('local_file', 'url')),
    source_input TEXT NOT NULL,
    provider_id TEXT NULL,
    status TEXT NOT NULL CHECK (status IN (
        'queued',
        'validating',
        'downloading',
        'verifying',
        'probing',
        'completed',
        'cancelled',
        'unsupported',
        'auth_required',
        'failed'
    )),
    bytes_downloaded INTEGER NOT NULL DEFAULT 0 CHECK (bytes_downloaded >= 0),
    total_bytes INTEGER NULL CHECK (total_bytes IS NULL OR total_bytes >= 0),
    media_asset_id TEXT NULL REFERENCES media_assets(id) ON DELETE SET NULL,
    error_code TEXT NULL,
    error_message TEXT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    finished_at TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_status_updated
    ON import_jobs(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS ranking_configs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL UNIQUE REFERENCES project_config(id) ON DELETE CASCADE,
    title_text TEXT NOT NULL DEFAULT '',
    title_style_json TEXT NOT NULL DEFAULT '{"schemaVersion":1}',
    video_height_percent INTEGER NOT NULL DEFAULT 80
        CHECK (video_height_percent >= 10 AND video_height_percent <= 100),
    background_color TEXT NOT NULL DEFAULT '#2B2A2A',
    enable_caption INTEGER NOT NULL DEFAULT 0 CHECK (enable_caption IN (0, 1)),
    custom_playback_order INTEGER NOT NULL DEFAULT 0 CHECK (custom_playback_order IN (0, 1)),
    playback_mode TEXT NOT NULL DEFAULT 'manual'
        CHECK (playback_mode IN ('manual', 'shuffle')),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ranking_clips (
    id TEXT PRIMARY KEY,
    ranking_config_id TEXT NOT NULL REFERENCES ranking_configs(id) ON DELETE CASCADE,
    rank_number INTEGER NOT NULL CHECK (rank_number >= 1),
    playback_order INTEGER NOT NULL CHECK (playback_order >= 0),
    media_asset_id TEXT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
    start_us INTEGER NOT NULL DEFAULT 0 CHECK (start_us >= 0),
    end_us INTEGER NOT NULL DEFAULT 0 CHECK (end_us >= start_us),
    volume REAL NOT NULL DEFAULT 1.0 CHECK (volume >= 0.0 AND volume <= 2.0),
    title_text TEXT NOT NULL DEFAULT '',
    properties_json TEXT NOT NULL DEFAULT '{"schemaVersion":1}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ranking_clips_playback_order
    ON ranking_clips(ranking_config_id, playback_order ASC);

CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('video', 'overlay', 'audio')),
    name TEXT NOT NULL,
    order_index INTEGER NOT NULL,
    is_muted INTEGER NOT NULL DEFAULT 0 CHECK (is_muted IN (0, 1)),
    is_solo INTEGER NOT NULL DEFAULT 0 CHECK (is_solo IN (0, 1)),
    is_locked INTEGER NOT NULL DEFAULT 0 CHECK (is_locked IN (0, 1)),
    is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1)),
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tracks_order
    ON tracks(order_index);

CREATE TABLE IF NOT EXISTS timeline_items (
    id TEXT PRIMARY KEY,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    media_asset_id TEXT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
    item_kind TEXT NOT NULL CHECK (item_kind IN (
        'video_clip',
        'image_clip',
        'audio_clip',
        'ranking_overlay',
        'text_overlay'
    )),
    label TEXT NOT NULL DEFAULT '',
    start_us INTEGER NOT NULL CHECK (start_us >= 0),
    duration_us INTEGER NOT NULL CHECK (duration_us > 0),
    source_in_us INTEGER NOT NULL DEFAULT 0 CHECK (source_in_us >= 0),
    source_out_us INTEGER NOT NULL DEFAULT 0 CHECK (source_out_us >= 0),
    volume REAL NOT NULL DEFAULT 1.0 CHECK (volume >= 0.0 AND volume <= 2.0),
    fade_in_us INTEGER NOT NULL DEFAULT 0 CHECK (fade_in_us >= 0),
    fade_out_us INTEGER NOT NULL DEFAULT 0 CHECK (fade_out_us >= 0),
    is_muted INTEGER NOT NULL DEFAULT 0 CHECK (is_muted IN (0, 1)),
    properties_json TEXT NOT NULL DEFAULT '{"schemaVersion":1}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_timeline_items_track_start
    ON timeline_items(track_id, start_us);

CREATE TABLE IF NOT EXISTS transitions (
    id TEXT PRIMARY KEY,
    track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    from_item_id TEXT NULL REFERENCES timeline_items(id) ON DELETE CASCADE,
    to_item_id TEXT NULL REFERENCES timeline_items(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN (
        'crossfade',
        'slide_left',
        'slide_right',
        'wipe',
        'dip_black'
    )),
    duration_us INTEGER NOT NULL CHECK (duration_us > 0),
    properties_json TEXT NOT NULL DEFAULT '{"schemaVersion":1}'
);

CREATE TABLE IF NOT EXISTS export_jobs (
    id TEXT PRIMARY KEY,
    output_path TEXT NOT NULL,
    preset_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN (
        'queued',
        'running',
        'completed',
        'cancelled',
        'failed'
    )),
    error_message TEXT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT NULL
);
