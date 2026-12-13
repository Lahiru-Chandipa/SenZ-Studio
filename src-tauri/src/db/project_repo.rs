use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::project::{
    ImportJob, MediaAsset, ProjectConfig, RankingClip, RankingConfig, TimelineItem, Track,
};
use crate::domain::time::RationalFps;
use crate::error::{AppError, AppResult};

fn int_to_bool(val: i64) -> bool {
    val != 0
}

fn bool_to_int(val: bool) -> i64 {
    i64::from(val)
}

/// Inserts or updates the project configuration row in `project.db`.
pub fn upsert_project_config(conn: &Connection, cfg: &ProjectConfig) -> AppResult<()> {
    conn.execute(
        "INSERT INTO project_config (
            id, name, width, height, fps_num, fps_den,
            background_color, settings_json, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            width = excluded.width,
            height = excluded.height,
            fps_num = excluded.fps_num,
            fps_den = excluded.fps_den,
            background_color = excluded.background_color,
            settings_json = excluded.settings_json,
            updated_at = excluded.updated_at;",
        params![
            cfg.id,
            cfg.name,
            cfg.width,
            cfg.height,
            cfg.fps.num,
            cfg.fps.den,
            cfg.background_color,
            cfg.settings_json,
            cfg.created_at,
            cfg.updated_at,
        ],
    )?;
    Ok(())
}

/// Reads the single `project_config` row from `project.db`.
pub fn get_project_config(conn: &Connection) -> AppResult<Option<ProjectConfig>> {
    let cfg = conn
        .query_row(
            "SELECT id, name, width, height, fps_num, fps_den,
                    background_color, settings_json, created_at, updated_at
             FROM project_config LIMIT 1;",
            [],
            |row| {
                Ok(ProjectConfig {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    width: row.get(2)?,
                    height: row.get(3)?,
                    fps: RationalFps {
                        num: row.get(4)?,
                        den: row.get(5)?,
                    },
                    background_color: row.get(6)?,
                    settings_json: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            },
        )
        .optional()?;
    Ok(cfg)
}

/// Inserts or updates the Video Ranking configuration row (`ranking_configs`).
pub fn upsert_ranking_config(conn: &Connection, cfg: &RankingConfig) -> AppResult<()> {
    conn.execute(
        "INSERT INTO ranking_configs (
            id, project_id, title_text, title_style_json, video_height_percent,
            background_color, enable_caption, custom_playback_order, playback_mode, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT(id) DO UPDATE SET
            title_text = excluded.title_text,
            title_style_json = excluded.title_style_json,
            video_height_percent = excluded.video_height_percent,
            background_color = excluded.background_color,
            enable_caption = excluded.enable_caption,
            custom_playback_order = excluded.custom_playback_order,
            playback_mode = excluded.playback_mode,
            updated_at = excluded.updated_at;",
        params![
            cfg.id,
            cfg.project_id,
            cfg.title_text,
            cfg.title_style_json,
            cfg.video_height_percent,
            cfg.background_color,
            bool_to_int(cfg.enable_caption),
            bool_to_int(cfg.custom_playback_order),
            cfg.playback_mode,
            cfg.updated_at,
        ],
    )?;
    Ok(())
}

/// Loads the project's Video Ranking configuration.
pub fn get_ranking_config(conn: &Connection, project_id: &str) -> AppResult<Option<RankingConfig>> {
    let cfg = conn
        .query_row(
            "SELECT id, project_id, title_text, title_style_json, video_height_percent,
                    background_color, enable_caption, custom_playback_order, playback_mode, updated_at
             FROM ranking_configs WHERE project_id = ?1;",
            params![project_id],
            |row| {
                Ok(RankingConfig {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    title_text: row.get(2)?,
                    title_style_json: row.get(3)?,
                    video_height_percent: row.get(4)?,
                    background_color: row.get(5)?,
                    enable_caption: int_to_bool(row.get(6)?),
                    custom_playback_order: int_to_bool(row.get(7)?),
                    playback_mode: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            },
        )
        .optional()?;
    Ok(cfg)
}

fn map_ranking_clip_row(row: &Row<'_>) -> rusqlite::Result<RankingClip> {
    Ok(RankingClip {
        id: row.get(0)?,
        ranking_config_id: row.get(1)?,
        rank_number: row.get(2)?,
        playback_order: row.get(3)?,
        media_asset_id: row.get(4)?,
        start_us: row.get(5)?,
        end_us: row.get(6)?,
        // Clamp legacy persisted volumes > 1.0 safely down to 1.0 (0%–100% strict range).
        volume: row.get::<_, f64>(7)?.clamp(0.0, 1.0),
        title_text: row.get(8)?,
        properties_json: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

/// Inserts or updates a Video Ranking clip record.
pub fn upsert_ranking_clip(conn: &Connection, clip: &RankingClip) -> AppResult<()> {
    conn.execute(
        "INSERT INTO ranking_clips (
            id, ranking_config_id, rank_number, playback_order, media_asset_id,
            start_us, end_us, volume, title_text, properties_json, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT(id) DO UPDATE SET
            rank_number = excluded.rank_number,
            playback_order = excluded.playback_order,
            media_asset_id = excluded.media_asset_id,
            start_us = excluded.start_us,
            end_us = excluded.end_us,
            volume = excluded.volume,
            title_text = excluded.title_text,
            properties_json = excluded.properties_json,
            updated_at = excluded.updated_at;",
        params![
            clip.id,
            clip.ranking_config_id,
            clip.rank_number,
            clip.playback_order,
            clip.media_asset_id,
            clip.start_us,
            clip.end_us,
            clip.volume,
            clip.title_text,
            clip.properties_json,
            clip.created_at,
            clip.updated_at,
        ],
    )?;
    Ok(())
}

/// Lists all ranking clips for a ranking config ordered by `playback_order ASC`.
pub fn list_ranking_clips(
    conn: &Connection,
    ranking_config_id: &str,
) -> AppResult<Vec<RankingClip>> {
    let mut stmt = conn.prepare(
        "SELECT id, ranking_config_id, rank_number, playback_order, media_asset_id,
                start_us, end_us, volume, title_text, properties_json, created_at, updated_at
         FROM ranking_clips
         WHERE ranking_config_id = ?1
         ORDER BY playback_order ASC;",
    )?;
    let rows = stmt.query_map(params![ranking_config_id], map_ranking_clip_row)?;
    let mut clips = Vec::new();
    for row in rows {
        clips.push(row?);
    }
    Ok(clips)
}

/// Lists all ranking clips for a ranking config ordered by `rank_number ASC, playback_order ASC`.
pub fn list_ranking_clips_by_rank(
    conn: &Connection,
    ranking_config_id: &str,
) -> AppResult<Vec<RankingClip>> {
    let mut stmt = conn.prepare(
        "SELECT id, ranking_config_id, rank_number, playback_order, media_asset_id,
                start_us, end_us, volume, title_text, properties_json, created_at, updated_at
         FROM ranking_clips
         WHERE ranking_config_id = ?1
         ORDER BY rank_number ASC, playback_order ASC;",
    )?;
    let rows = stmt.query_map(params![ranking_config_id], map_ranking_clip_row)?;
    let mut clips = Vec::new();
    for row in rows {
        clips.push(row?);
    }
    Ok(clips)
}

/// Fetches a single ranking clip slot by ID.
pub fn get_ranking_clip(conn: &Connection, clip_id: &str) -> AppResult<Option<RankingClip>> {
    let clip = conn
        .query_row(
            "SELECT id, ranking_config_id, rank_number, playback_order, media_asset_id,
                    start_us, end_us, volume, title_text, properties_json, created_at, updated_at
             FROM ranking_clips WHERE id = ?1;",
            params![clip_id],
            map_ranking_clip_row,
        )
        .optional()?;
    Ok(clip)
}

/// Counts existing ranking clip slots belonging to `ranking_config_id`.
pub fn count_ranking_clips(conn: &Connection, ranking_config_id: &str) -> AppResult<i64> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM ranking_clips WHERE ranking_config_id = ?1;",
        params![ranking_config_id],
        |row| row.get(0),
    )?;
    Ok(count)
}

/// Updates playback ordering (and optionally renumbers `rank_number = 1..=N`) for a batch
/// of ranking clip IDs inside an active transaction.
pub fn update_ranking_clip_order(
    conn: &Connection,
    ordered_clip_ids: &[String],
    update_rank_numbers: bool,
) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    for (index, clip_id) in ordered_clip_ids.iter().enumerate() {
        let order_i64 = i64::try_from(index)
            .map_err(|_| AppError::Validation("Clip order index overflow".to_string()))?;
        let affected = if update_rank_numbers {
            let rank_i64 = order_i64 + 1;
            conn.execute(
                "UPDATE ranking_clips
                 SET rank_number = ?2, playback_order = ?3, updated_at = ?4
                 WHERE id = ?1;",
                params![clip_id, rank_i64, order_i64, now],
            )?
        } else {
            conn.execute(
                "UPDATE ranking_clips SET playback_order = ?2, updated_at = ?3 WHERE id = ?1;",
                params![clip_id, order_i64, now],
            )?
        };
        if affected == 0 {
            return Err(AppError::NotFound(format!(
                "Ranking clip '{clip_id}' not found"
            )));
        }
    }
    Ok(())
}

/// Updates playback ordering for a batch of ranking clip IDs (must run inside a transaction).
pub fn reorder_ranking_clips(conn: &Connection, ordered_clip_ids: &[String]) -> AppResult<()> {
    update_ranking_clip_order(conn, ordered_clip_ids, false)
}

/// Renumbers `rank_number = 1..=N` for the given clip IDs without modifying `playback_order`.
pub fn update_ranking_clip_ranks(conn: &Connection, ordered_clip_ids: &[String]) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    for (index, clip_id) in ordered_clip_ids.iter().enumerate() {
        let rank_num = i64::try_from(index + 1)
            .map_err(|_| AppError::Validation("Rank index overflow".to_string()))?;
        let affected = conn.execute(
            "UPDATE ranking_clips SET rank_number = ?2, updated_at = ?3 WHERE id = ?1;",
            params![clip_id, rank_num, now],
        )?;
        if affected == 0 {
            return Err(AppError::NotFound(format!(
                "Ranking clip '{clip_id}' not found"
            )));
        }
    }
    Ok(())
}

/// Deletes a ranking clip by ID.
pub fn delete_ranking_clip(conn: &Connection, clip_id: &str) -> AppResult<bool> {
    let affected = conn.execute("DELETE FROM ranking_clips WHERE id = ?1;", params![clip_id])?;
    Ok(affected > 0)
}

fn map_media_asset_row(row: &Row<'_>) -> rusqlite::Result<MediaAsset> {
    Ok(MediaAsset {
        id: row.get(0)?,
        kind: row.get(1)?,
        display_name: row.get(2)?,
        storage_mode: row.get(3)?,
        source_type: row.get(4)?,
        source_url: row.get(5)?,
        source_provider: row.get(6)?,
        file_path: row.get(7)?,
        file_size_bytes: row.get(8)?,
        content_hash: row.get(9)?,
        duration_us: row.get(10)?,
        width: row.get(11)?,
        height: row.get(12)?,
        fps_num: row.get(13)?,
        fps_den: row.get(14)?,
        has_audio: int_to_bool(row.get(15)?),
        codec_name: row.get(16)?,
        thumbnail_path: row.get(17)?,
        waveform_path: row.get(18)?,
        proxy_path: row.get(19)?,
        is_missing: int_to_bool(row.get(20)?),
        imported_at: row.get(21)?,
    })
}

/// Inserts or updates a media asset reference in `media_assets`.
pub fn upsert_media_asset(conn: &Connection, asset: &MediaAsset) -> AppResult<()> {
    conn.execute(
        "INSERT INTO media_assets (
            id, kind, display_name, storage_mode, source_type, source_url, source_provider,
            file_path, file_size_bytes, content_hash, duration_us, width, height, fps_num, fps_den,
            has_audio, codec_name, thumbnail_path, waveform_path, proxy_path, is_missing, imported_at
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11,
            ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22
        )
        ON CONFLICT(id) DO UPDATE SET
            display_name = excluded.display_name,
            storage_mode = excluded.storage_mode,
            file_path = excluded.file_path,
            file_size_bytes = excluded.file_size_bytes,
            content_hash = excluded.content_hash,
            duration_us = excluded.duration_us,
            width = excluded.width,
            height = excluded.height,
            fps_num = excluded.fps_num,
            fps_den = excluded.fps_den,
            has_audio = excluded.has_audio,
            codec_name = excluded.codec_name,
            thumbnail_path = excluded.thumbnail_path,
            waveform_path = excluded.waveform_path,
            proxy_path = excluded.proxy_path,
            is_missing = excluded.is_missing;",
        params![
            asset.id,
            asset.kind,
            asset.display_name,
            asset.storage_mode,
            asset.source_type,
            asset.source_url,
            asset.source_provider,
            asset.file_path,
            asset.file_size_bytes,
            asset.content_hash,
            asset.duration_us,
            asset.width,
            asset.height,
            asset.fps_num,
            asset.fps_den,
            bool_to_int(asset.has_audio),
            asset.codec_name,
            asset.thumbnail_path,
            asset.waveform_path,
            asset.proxy_path,
            bool_to_int(asset.is_missing),
            asset.imported_at,
        ],
    )?;
    Ok(())
}

/// Lists all media assets registered in `project.db`.
pub fn list_media_assets(conn: &Connection) -> AppResult<Vec<MediaAsset>> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, display_name, storage_mode, source_type, source_url, source_provider,
                file_path, file_size_bytes, content_hash, duration_us, width, height, fps_num, fps_den,
                has_audio, codec_name, thumbnail_path, waveform_path, proxy_path, is_missing, imported_at
         FROM media_assets ORDER BY imported_at DESC;",
    )?;
    let rows = stmt.query_map([], map_media_asset_row)?;
    let mut assets = Vec::new();
    for row in rows {
        assets.push(row?);
    }
    Ok(assets)
}

/// Fetches a single media asset by ID.
pub fn get_media_asset(conn: &Connection, asset_id: &str) -> AppResult<Option<MediaAsset>> {
    let asset = conn
        .query_row(
            "SELECT id, kind, display_name, storage_mode, source_type, source_url, source_provider,
                    file_path, file_size_bytes, content_hash, duration_us, width, height, fps_num, fps_den,
                    has_audio, codec_name, thumbnail_path, waveform_path, proxy_path, is_missing, imported_at
             FROM media_assets WHERE id = ?1;",
            params![asset_id],
            map_media_asset_row,
        )
        .optional()?;
    Ok(asset)
}

/// Looks up an existing media asset by its definitive full-file SHA-256 `content_hash`.
pub fn get_media_asset_by_hash(
    conn: &Connection,
    content_hash: &str,
) -> AppResult<Option<MediaAsset>> {
    let asset = conn
        .query_row(
            "SELECT id, kind, display_name, storage_mode, source_type, source_url, source_provider,
                    file_path, file_size_bytes, content_hash, duration_us, width, height, fps_num, fps_den,
                    has_audio, codec_name, thumbnail_path, waveform_path, proxy_path, is_missing, imported_at
             FROM media_assets WHERE content_hash = ?1 LIMIT 1;",
            params![content_hash],
            map_media_asset_row,
        )
        .optional()?;
    Ok(asset)
}

/// Updates only the `is_missing` flag for a media asset.
pub fn set_media_asset_missing(
    conn: &Connection,
    asset_id: &str,
    is_missing: bool,
) -> AppResult<bool> {
    let affected = conn.execute(
        "UPDATE media_assets SET is_missing = ?2 WHERE id = ?1;",
        params![asset_id, bool_to_int(is_missing)],
    )?;
    Ok(affected > 0)
}

/// Updates a relinked media asset's canonical file path, display name, and clears `is_missing`.
pub fn relink_media_asset_path(
    conn: &Connection,
    asset_id: &str,
    new_file_path: &str,
    new_display_name: &str,
) -> AppResult<bool> {
    let affected = conn.execute(
        "UPDATE media_assets
         SET file_path = ?2, display_name = ?3, is_missing = 0
         WHERE id = ?1;",
        params![asset_id, new_file_path, new_display_name],
    )?;
    Ok(affected > 0)
}

/// Attempts to delete a media asset, mapping FK restriction to `AppError::AssetInUse`.
pub fn delete_media_asset(conn: &Connection, asset_id: &str) -> AppResult<bool> {
    match conn.execute("DELETE FROM media_assets WHERE id = ?1;", params![asset_id]) {
        Ok(affected) => Ok(affected > 0),
        Err(rusqlite::Error::SqliteFailure(sqlite_err, _))
            if sqlite_err.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            Err(AppError::AssetInUse(format!(
                "Media asset '{asset_id}' is referenced by timeline or ranking clips"
            )))
        }
        Err(other) => Err(AppError::from(other)),
    }
}

/// Counts `timeline_items` rows referencing a specific `media_asset_id`.
pub fn count_timeline_items_for_asset(conn: &Connection, asset_id: &str) -> AppResult<i64> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM timeline_items WHERE media_asset_id = ?1;",
        params![asset_id],
        |row| row.get(0),
    )?;
    Ok(count)
}

/// Counts all `timeline_items` rows referencing any `media_asset_id`.
pub fn count_all_timeline_items_with_media(conn: &Connection) -> AppResult<i64> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM timeline_items WHERE media_asset_id IS NOT NULL;",
        [],
        |row| row.get(0),
    )?;
    Ok(count)
}

/// Lists `ranking_clips` IDs referencing a specific `media_asset_id` ordered by `rank_number ASC`.
pub fn list_ranking_clip_ids_for_asset(
    conn: &Connection,
    asset_id: &str,
) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT id FROM ranking_clips WHERE media_asset_id = ?1 ORDER BY rank_number ASC;",
    )?;
    let rows = stmt.query_map(params![asset_id], |row| row.get::<_, String>(0))?;
    let mut ids = Vec::new();
    for row in rows {
        ids.push(row?);
    }
    Ok(ids)
}

/// Lists all `ranking_clips` IDs that currently have an assigned `media_asset_id`.
pub fn list_assigned_ranking_clip_ids(conn: &Connection) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT id FROM ranking_clips WHERE media_asset_id IS NOT NULL ORDER BY rank_number ASC;",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
    let mut ids = Vec::new();
    for row in rows {
        ids.push(row?);
    }
    Ok(ids)
}

/// Unassigns all `ranking_clips` referencing `asset_id`, resetting their trim bounds to `0..0`.
pub fn unassign_ranking_clips_for_asset(
    conn: &Connection,
    asset_id: &str,
    updated_at: &str,
) -> AppResult<usize> {
    let affected = conn.execute(
        "UPDATE ranking_clips
         SET media_asset_id = NULL, start_us = 0, end_us = 0, updated_at = ?2
         WHERE media_asset_id = ?1;",
        params![asset_id, updated_at],
    )?;
    Ok(affected)
}

/// Unassigns all `ranking_clips` with assigned media, resetting their trim bounds to `0..0`.
pub fn unassign_all_ranking_clips(conn: &Connection, updated_at: &str) -> AppResult<usize> {
    let affected = conn.execute(
        "UPDATE ranking_clips
         SET media_asset_id = NULL, start_us = 0, end_us = 0, updated_at = ?1
         WHERE media_asset_id IS NOT NULL;",
        params![updated_at],
    )?;
    Ok(affected)
}

/// Deletes all `media_assets` metadata rows from `project.db`, mapping FK restriction to `AssetInUse`.
/// Never deletes external user media files on disk.
pub fn delete_all_media_assets(conn: &Connection) -> AppResult<usize> {
    match conn.execute("DELETE FROM media_assets;", []) {
        Ok(affected) => Ok(affected),
        Err(rusqlite::Error::SqliteFailure(sqlite_err, _))
            if sqlite_err.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            Err(AppError::AssetInUse(
                "One or more media assets are still referenced by timeline or ranking clips"
                    .to_string(),
            ))
        }
        Err(other) => Err(AppError::from(other)),
    }
}

/// Inserts or updates an import job record in `import_jobs`.
pub fn upsert_import_job(conn: &Connection, job: &ImportJob) -> AppResult<()> {
    conn.execute(
        "INSERT INTO import_jobs (
            id, source_kind, source_input, provider_id, status, bytes_downloaded,
            total_bytes, media_asset_id, error_code, error_message,
            created_at, updated_at, finished_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
        ON CONFLICT(id) DO UPDATE SET
            provider_id = excluded.provider_id,
            status = excluded.status,
            bytes_downloaded = excluded.bytes_downloaded,
            total_bytes = excluded.total_bytes,
            media_asset_id = excluded.media_asset_id,
            error_code = excluded.error_code,
            error_message = excluded.error_message,
            updated_at = excluded.updated_at,
            finished_at = excluded.finished_at;",
        params![
            job.id,
            job.source_kind,
            job.source_input,
            job.provider_id,
            job.status,
            job.bytes_downloaded,
            job.total_bytes,
            job.media_asset_id,
            job.error_code,
            job.error_message,
            job.created_at,
            job.updated_at,
            job.finished_at,
        ],
    )?;
    Ok(())
}

/// Lists recent import job records ordered by `updated_at DESC`.
pub fn list_import_jobs(conn: &Connection, limit: Option<usize>) -> AppResult<Vec<ImportJob>> {
    let sql = match limit {
        Some(_) => {
            "SELECT id, source_kind, source_input, provider_id, status, bytes_downloaded,
                    total_bytes, media_asset_id, error_code, error_message,
                    created_at, updated_at, finished_at
             FROM import_jobs ORDER BY updated_at DESC LIMIT ?1;"
        }
        None => {
            "SELECT id, source_kind, source_input, provider_id, status, bytes_downloaded,
                    total_bytes, media_asset_id, error_code, error_message,
                    created_at, updated_at, finished_at
             FROM import_jobs ORDER BY updated_at DESC;"
        }
    };

    let mut stmt = conn.prepare(sql)?;
    let mut jobs = Vec::new();
    let map_row = |row: &Row<'_>| -> rusqlite::Result<ImportJob> {
        Ok(ImportJob {
            id: row.get(0)?,
            source_kind: row.get(1)?,
            source_input: row.get(2)?,
            provider_id: row.get(3)?,
            status: row.get(4)?,
            bytes_downloaded: row.get(5)?,
            total_bytes: row.get(6)?,
            media_asset_id: row.get(7)?,
            error_code: row.get(8)?,
            error_message: row.get(9)?,
            created_at: row.get(10)?,
            updated_at: row.get(11)?,
            finished_at: row.get(12)?,
        })
    };

    match limit {
        Some(lim) => {
            let lim_i64 = i64::try_from(lim)
                .map_err(|_| AppError::Validation("Import job list limit overflow".to_string()))?;
            let rows = stmt.query_map(params![lim_i64], map_row)?;
            for row in rows {
                jobs.push(row?);
            }
        }
        None => {
            let rows = stmt.query_map([], map_row)?;
            for row in rows {
                jobs.push(row?);
            }
        }
    }

    Ok(jobs)
}

/// Inserts a track row in `tracks`.
pub fn insert_track(conn: &Connection, track: &Track) -> AppResult<()> {
    conn.execute(
        "INSERT INTO tracks (
            id, kind, name, order_index, is_muted, is_solo, is_locked, is_hidden, created_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9);",
        params![
            track.id,
            track.kind,
            track.name,
            track.order_index,
            bool_to_int(track.is_muted),
            bool_to_int(track.is_solo),
            bool_to_int(track.is_locked),
            bool_to_int(track.is_hidden),
            track.created_at,
        ],
    )?;
    Ok(())
}

/// Inserts a timeline item row in `timeline_items`.
pub fn insert_timeline_item(conn: &Connection, item: &TimelineItem) -> AppResult<()> {
    conn.execute(
        "INSERT INTO timeline_items (
            id, track_id, media_asset_id, item_kind, label, start_us, duration_us,
            source_in_us, source_out_us, volume, fade_in_us, fade_out_us,
            is_muted, properties_json, created_at, updated_at
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16
        );",
        params![
            item.id,
            item.track_id,
            item.media_asset_id,
            item.item_kind,
            item.label,
            item.start_us,
            item.duration_us,
            item.source_in_us,
            item.source_out_us,
            item.volume,
            item.fade_in_us,
            item.fade_out_us,
            bool_to_int(item.is_muted),
            item.properties_json,
            item.created_at,
            item.updated_at,
        ],
    )?;
    Ok(())
}
