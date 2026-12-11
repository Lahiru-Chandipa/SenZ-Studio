-- SenZ Studio Per-Project Database — Media Content Hash Index (v2)
-- Supports fast definitive full-file SHA-256 duplicate detection and relinking.

CREATE INDEX IF NOT EXISTS idx_media_assets_content_hash
    ON media_assets(content_hash);
