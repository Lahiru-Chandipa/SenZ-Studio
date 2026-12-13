use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::db::{ProjectDb, project_repo};
use crate::domain::project::{ImportJob, MediaAsset, RankingClip};
use crate::error::{AppError, AppResult};

use super::ffprobe::MediaMetadataService;
use super::format::{MediaKind, sanitize_display_name};
use super::hash::compute_file_sha256;
use super::local_import::{
    LocalImportPolicy, RejectedLocalMedia, ValidatedLocalMedia, probe_local_media_file,
};

/// Result for a single persisted media asset (new or deduplicated by full SHA-256).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportedMediaItem {
    pub asset: MediaAsset,
    pub deduplicated: bool,
    pub import_job_id: String,
}

/// Outcome of importing one or more local files into the active project database.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalMediaImportOutcome {
    pub cancelled: bool,
    pub imported: Vec<ImportedMediaItem>,
    pub rejected: Vec<RejectedLocalMedia>,
}

/// Validates (Stage 1), probes with `ffprobe` (Stage 2), computes definitive full-file
/// streaming SHA-256 (64 KiB chunks off the UI thread), deduplicates by content hash,
/// and atomically persists `media_assets` + `import_jobs` into `<ProjectDir>/project.db`.
///
/// Original user source files stay untouched in place (`storage_mode = 'external'`).
pub async fn import_local_media_paths_to_project(
    project_db: &ProjectDb,
    paths: Vec<PathBuf>,
    allowed_kinds: Option<Vec<MediaKind>>,
    policy: LocalImportPolicy,
    metadata_service: &MediaMetadataService,
    cancel: Option<CancellationToken>,
) -> AppResult<LocalMediaImportOutcome> {
    let mut imported = Vec::with_capacity(paths.len());
    let mut rejected = Vec::new();

    for path in paths {
        let job_id = Uuid::new_v4().to_string();
        let created_at = Utc::now().to_rfc3339();
        let fallback_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(sanitize_display_name)
            .unwrap_or_else(|| "selected-file".to_string());
        let source_input = path.to_string_lossy().into_owned();

        if cancel.as_ref().is_some_and(CancellationToken::is_cancelled) {
            record_terminal_import_job(
                project_db,
                &job_id,
                &source_input,
                "cancelled",
                "IMPORT_CANCELLED",
                "Import was cancelled.",
                &created_at,
            )
            .await;
            return Err(AppError::ImportCancelled(
                "Local media import was cancelled.".to_string(),
            ));
        }

        // 1. Validate file signature (Stage 1) and probe authoritative metadata (Stage 2).
        let validated = match probe_local_media_file(path.clone(), policy, metadata_service).await {
            Ok(item) => item,
            Err(AppError::BinaryNotFound(msg)) => {
                record_terminal_import_job(
                    project_db,
                    &job_id,
                    &source_input,
                    "failed",
                    "BINARY_NOT_FOUND",
                    &msg,
                    &created_at,
                )
                .await;
                return Err(AppError::BinaryNotFound(msg));
            }
            Err(err) => {
                record_terminal_import_job(
                    project_db,
                    &job_id,
                    &source_input,
                    "failed",
                    err.code(),
                    &err.to_string(),
                    &created_at,
                )
                .await;
                rejected.push(RejectedLocalMedia {
                    display_name: fallback_name,
                    code: err.code().to_string(),
                    message: err.to_string(),
                });
                continue;
            }
        };

        // 2. Enforce optional allowed media kind filter (e.g., video/image/audio).
        if let Some(ref allowed) = allowed_kinds
            && !allowed.contains(&validated.kind)
        {
            let msg = format!(
                "Media type '{}' is not allowed for this selection.",
                validated.kind.as_str()
            );
            record_terminal_import_job(
                project_db,
                &job_id,
                &validated.canonical_path,
                "failed",
                "UNSUPPORTED_MEDIA_FORMAT",
                &msg,
                &created_at,
            )
            .await;
            rejected.push(RejectedLocalMedia {
                display_name: validated.display_name,
                code: "UNSUPPORTED_MEDIA_FORMAT".to_string(),
                message: msg,
            });
            continue;
        }

        // 3. Compute definitive full-file streaming SHA-256 (64 KiB chunks, spawn_blocking).
        let content_hash =
            match compute_file_sha256(PathBuf::from(&validated.canonical_path), cancel.clone())
                .await
            {
                Ok(hash) => hash,
                Err(AppError::ImportCancelled(msg)) => {
                    record_terminal_import_job(
                        project_db,
                        &job_id,
                        &validated.canonical_path,
                        "cancelled",
                        "IMPORT_CANCELLED",
                        &msg,
                        &created_at,
                    )
                    .await;
                    return Err(AppError::ImportCancelled(msg));
                }
                Err(err) => {
                    record_terminal_import_job(
                        project_db,
                        &job_id,
                        &validated.canonical_path,
                        "failed",
                        err.code(),
                        &err.to_string(),
                        &created_at,
                    )
                    .await;
                    rejected.push(RejectedLocalMedia {
                        display_name: validated.display_name,
                        code: err.code().to_string(),
                        message: err.to_string(),
                    });
                    continue;
                }
            };

        // 4. Build MediaAsset + completed ImportJob and commit atomically (with hash deduplication).
        let finished_at = Utc::now().to_rfc3339();
        let asset = build_external_media_asset(&validated, content_hash, &finished_at)?;
        let completed_job = ImportJob {
            id: job_id.clone(),
            source_kind: "local_file".to_string(),
            source_input: validated.canonical_path.clone(),
            provider_id: None,
            status: "completed".to_string(),
            bytes_downloaded: validated.file_size_bytes,
            total_bytes: Some(validated.file_size_bytes),
            media_asset_id: Some(asset.id.clone()),
            error_code: None,
            error_message: None,
            created_at,
            updated_at: finished_at.clone(),
            finished_at: Some(finished_at),
        };

        let (persisted_asset, deduplicated) = project_db
            .commit_imported_media_asset(asset, completed_job)
            .await?;

        imported.push(ImportedMediaItem {
            asset: persisted_asset,
            deduplicated,
            import_job_id: job_id,
        });
    }

    Ok(LocalMediaImportOutcome {
        cancelled: false,
        imported,
        rejected,
    })
}

/// Checks on-disk existence of all registered `media_assets` in `project.db` off the UI thread,
/// updating `is_missing` only for assets whose availability changed, and returns the fresh list.
pub async fn verify_and_list_project_media(project_db: &ProjectDb) -> AppResult<Vec<MediaAsset>> {
    let mut assets = project_db.list_media_assets().await?;
    if assets.is_empty() {
        return Ok(assets);
    }

    let project_dir = project_db.project_dir().to_path_buf();
    let checks: Vec<(String, String, String, bool)> = assets
        .iter()
        .map(|a| {
            (
                a.id.clone(),
                a.storage_mode.clone(),
                a.file_path.clone(),
                a.is_missing,
            )
        })
        .collect();

    let status_updates = tokio::task::spawn_blocking(move || {
        let mut changed = Vec::new();
        for (id, storage_mode, file_path, was_missing) in checks {
            let resolved = resolve_asset_disk_path(&project_dir, &storage_mode, &file_path);
            let now_missing = !resolved.is_file();
            if now_missing != was_missing {
                changed.push((id, now_missing));
            }
        }
        changed
    })
    .await
    .map_err(AppError::from)?;

    if !status_updates.is_empty() {
        project_db
            .batch_set_media_missing(status_updates.clone())
            .await?;
        for (id, now_missing) in status_updates {
            if let Some(asset) = assets.iter_mut().find(|a| a.id == id) {
                asset.is_missing = now_missing;
            }
        }
    }

    Ok(assets)
}

/// Safely relinks a missing or moved external media asset by validating the candidate file
/// (signature + `ffprobe`) and verifying its definitive full-file SHA-256 matches the
/// stored `content_hash` before updating `project.db`.
pub async fn relink_external_media_asset(
    project_db: &ProjectDb,
    asset_id: &str,
    candidate_path: PathBuf,
    policy: LocalImportPolicy,
    metadata_service: &MediaMetadataService,
    cancel: Option<CancellationToken>,
) -> AppResult<MediaAsset> {
    let existing = project_db
        .get_media_asset(asset_id.to_string())
        .await?
        .ok_or_else(|| AppError::NotFound(format!("Media asset '{asset_id}' was not found.")))?;

    if existing.storage_mode != "external" {
        return Err(AppError::Validation(format!(
            "Media asset '{}' is project-managed ({}) and cannot be relinked as external media.",
            existing.display_name, existing.storage_mode
        )));
    }

    let validated = probe_local_media_file(candidate_path, policy, metadata_service).await?;
    if validated.kind.as_str() != existing.kind {
        return Err(AppError::ContentHashMismatch(format!(
            "Selected file is {} but original asset '{}' is {}.",
            validated.kind.as_str(),
            existing.display_name,
            existing.kind
        )));
    }

    let candidate_hash =
        compute_file_sha256(PathBuf::from(&validated.canonical_path), cancel).await?;
    if candidate_hash != existing.content_hash {
        return Err(AppError::ContentHashMismatch(format!(
            "Selected file '{}' does not match the original SHA-256 content hash for '{}'.",
            validated.display_name, existing.display_name
        )));
    }

    project_db
        .relink_media_asset(
            existing.id,
            validated.canonical_path,
            validated.display_name,
        )
        .await
}

/// Outcome of removing one or all Project Media assets from `project.db`.
/// Never modifies or deletes the user's original external media files on disk.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RemoveProjectMediaOutcome {
    pub removed_asset_ids: Vec<String>,
    pub affected_clip_ids: Vec<String>,
    pub media_assets: Vec<MediaAsset>,
    pub ranking_clips: Vec<RankingClip>,
}

/// Safely removes a single Project Media asset metadata record from `project.db` inside an
/// atomic `BEGIN IMMEDIATE` transaction.
///
/// Safety invariants:
/// - NEVER deletes or modifies the user's original external media file on disk.
/// - Preserves `timeline_items` `ON DELETE RESTRICT` integrity (`AppError::AssetInUse`).
/// - Rejects removal with `AppError::AssetInUse` if assigned to ranking slots unless
///   `unassign_ranking_slots` is explicitly `true` (after user confirmation).
/// - When `unassign_ranking_slots` is `true`, clears affected ranking slot assignments and
///   resets their trim ranges to `0..0` atomically before deleting the asset row.
pub async fn remove_project_media_asset(
    project_db: &ProjectDb,
    asset_id: &str,
    unassign_ranking_slots: bool,
) -> AppResult<RemoveProjectMediaOutcome> {
    let trimmed_id = asset_id.trim();
    if trimmed_id.is_empty() || trimmed_id.len() > 128 || trimmed_id.chars().any(char::is_control) {
        return Err(AppError::Validation(
            "asset_id must be a valid non-empty identifier.".to_string(),
        ));
    }
    let asset_id = trimmed_id.to_string();

    project_db
        .with_write_tx(move |tx| {
            let existing = project_repo::get_media_asset(tx, &asset_id)?.ok_or_else(|| {
                AppError::NotFound(format!("Media asset '{asset_id}' was not found."))
            })?;

            if project_repo::count_timeline_items_for_asset(tx, &asset_id)? > 0 {
                return Err(AppError::AssetInUse(format!(
                    "'{}' is currently referenced by timeline items and cannot be removed.",
                    existing.display_name
                )));
            }

            let affected_clip_ids = project_repo::list_ranking_clip_ids_for_asset(tx, &asset_id)?;
            if !affected_clip_ids.is_empty() && !unassign_ranking_slots {
                return Err(AppError::AssetInUse(format!(
                    "'{}' is assigned to {} ranking slot(s). Confirm removal to unassign those slots.",
                    existing.display_name,
                    affected_clip_ids.len()
                )));
            }

            if !affected_clip_ids.is_empty() {
                let now = Utc::now().to_rfc3339();
                project_repo::unassign_ranking_clips_for_asset(tx, &asset_id, &now)?;
            }

            project_repo::delete_media_asset(tx, &asset_id)?;

            let media_assets = project_repo::list_media_assets(tx)?;
            let ranking_clips = load_active_ranking_clips_tx(tx)?;

            Ok(RemoveProjectMediaOutcome {
                removed_asset_ids: vec![asset_id],
                affected_clip_ids,
                media_assets,
                ranking_clips,
            })
        })
        .await
}

/// Safely removes all Project Media asset metadata records from `project.db` inside ONE
/// atomic `BEGIN IMMEDIATE` transaction.
///
/// Safety invariants:
/// - NEVER deletes or modifies any external user media files on disk.
/// - Preserves `timeline_items` `ON DELETE RESTRICT` integrity (`AppError::AssetInUse`).
/// - Requires `unassign_ranking_slots = true` when any ranking slot has an assigned asset.
/// - Keeps all ranking slots, ranks, playback order, titles, and appearance settings intact,
///   clearing only their media assignments and resetting trim bounds to `0..0`.
pub async fn remove_all_project_media_assets(
    project_db: &ProjectDb,
    unassign_ranking_slots: bool,
) -> AppResult<RemoveProjectMediaOutcome> {
    project_db
        .with_write_tx(move |tx| {
            let existing_assets = project_repo::list_media_assets(tx)?;
            if existing_assets.is_empty() {
                let ranking_clips = load_active_ranking_clips_tx(tx)?;
                return Ok(RemoveProjectMediaOutcome {
                    removed_asset_ids: Vec::new(),
                    affected_clip_ids: Vec::new(),
                    media_assets: Vec::new(),
                    ranking_clips,
                });
            }

            if project_repo::count_all_timeline_items_with_media(tx)? > 0 {
                return Err(AppError::AssetInUse(
                    "One or more media assets are referenced by timeline items and cannot be removed."
                        .to_string(),
                ));
            }

            let affected_clip_ids = project_repo::list_assigned_ranking_clip_ids(tx)?;
            if !affected_clip_ids.is_empty() && !unassign_ranking_slots {
                return Err(AppError::AssetInUse(format!(
                    "{} ranking slot(s) currently reference Project Media. Confirm Delete All to unassign them.",
                    affected_clip_ids.len()
                )));
            }

            if !affected_clip_ids.is_empty() {
                let now = Utc::now().to_rfc3339();
                project_repo::unassign_all_ranking_clips(tx, &now)?;
            }

            let removed_asset_ids: Vec<String> =
                existing_assets.into_iter().map(|asset| asset.id).collect();
            project_repo::delete_all_media_assets(tx)?;

            let ranking_clips = load_active_ranking_clips_tx(tx)?;

            Ok(RemoveProjectMediaOutcome {
                removed_asset_ids,
                affected_clip_ids,
                media_assets: Vec::new(),
                ranking_clips,
            })
        })
        .await
}

fn load_active_ranking_clips_tx(tx: &rusqlite::Connection) -> AppResult<Vec<RankingClip>> {
    let Some(cfg) = project_repo::get_project_config(tx)? else {
        return Ok(Vec::new());
    };
    let Some(ranking) = project_repo::get_ranking_config(tx, &cfg.id)? else {
        return Ok(Vec::new());
    };
    project_repo::list_ranking_clips_by_rank(tx, &ranking.id)
}

fn build_external_media_asset(
    validated: &ValidatedLocalMedia,
    content_hash: String,
    imported_at: &str,
) -> AppResult<MediaAsset> {
    let meta = validated.metadata.as_ref().ok_or_else(|| {
        AppError::MediaProbeFailed(format!(
            "Missing FFprobe metadata for '{}'.",
            validated.display_name
        ))
    })?;

    let codec_name = match validated.kind {
        MediaKind::Video | MediaKind::Image => meta.video_codec.clone(),
        MediaKind::Audio => meta.audio_codec.clone(),
    };

    Ok(MediaAsset {
        id: Uuid::new_v4().to_string(),
        kind: validated.kind.as_str().to_string(),
        display_name: validated.display_name.clone(),
        storage_mode: "external".to_string(),
        source_type: "local_file".to_string(),
        source_url: None,
        source_provider: None,
        file_path: validated.canonical_path.clone(),
        file_size_bytes: meta.file_size_bytes,
        content_hash,
        duration_us: meta.duration_us,
        width: meta.width,
        height: meta.height,
        fps_num: meta.fps.map(|f| f.num),
        fps_den: meta.fps.map(|f| f.den),
        has_audio: meta.has_audio,
        codec_name,
        thumbnail_path: None,
        waveform_path: None,
        proxy_path: None,
        is_missing: false,
        imported_at: imported_at.to_string(),
    })
}

fn resolve_asset_disk_path(project_dir: &Path, storage_mode: &str, file_path: &str) -> PathBuf {
    if storage_mode == "external" {
        PathBuf::from(file_path)
    } else {
        project_dir.join("assets").join(file_path)
    }
}

async fn record_terminal_import_job(
    project_db: &ProjectDb,
    job_id: &str,
    source_input: &str,
    status: &str,
    error_code: &str,
    error_message: &str,
    created_at: &str,
) {
    let finished_at = Utc::now().to_rfc3339();
    let job = ImportJob {
        id: job_id.to_string(),
        source_kind: "local_file".to_string(),
        source_input: source_input.to_string(),
        provider_id: None,
        status: status.to_string(),
        bytes_downloaded: 0,
        total_bytes: None,
        media_asset_id: None,
        error_code: Some(error_code.to_string()),
        error_message: Some(error_message.to_string()),
        created_at: created_at.to_string(),
        updated_at: finished_at.clone(),
        finished_at: Some(finished_at),
    };
    if let Err(err) = project_db.upsert_import_job(job).await {
        log::warn!("Failed recording failed import job '{job_id}': {err}");
    }
}
