-- SenZ Studio Per-Project Database — Ranking Clip Lookup Indexes (v3)
-- Supports fast asset-usage lookups (media_asset_id) and rank-ordered slot queries.

CREATE INDEX IF NOT EXISTS idx_ranking_clips_media_asset
    ON ranking_clips(media_asset_id);

CREATE INDEX IF NOT EXISTS idx_ranking_clips_rank_number
    ON ranking_clips(ranking_config_id, rank_number ASC);
