use std::collections::HashSet;
use std::path::PathBuf;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::{ProjectDb, project_repo};
use crate::domain::project::RankingClip;
use crate::domain::ranking::{
    RankingClipProperties, default_ranking_clip_properties_json, validate_clip_volume,
};
use crate::domain::time::{Microseconds, validate_non_negative_us};
use crate::error::{AppError, AppResult};
use crate::media::ffprobe::MediaMetadataService;
use crate::media::format::MediaKind;
use crate::media::local_import::{LocalImportPolicy, RejectedLocalMedia};
use crate::media::persistence::{ImportedMediaItem, import_local_media_paths_to_project};

/// Default clip duration (3.0s in integer microseconds) assigned when a still image
/// (which has no intrinsic duration) is attached to a ranking slot.
pub const DEFAULT_IMAGE_SLOT_DURATION_US: Microseconds = 3_000_000;
const MAX_CLIP_TITLE_LEN: usize = 200;

/// Partial update payload for editing an individual ranking slot independently.
#[derive(Debug, Clone, Deserialize)]
pub struct UpdateRankingClipInput {
    pub clip_id: String,
    pub start_us: Option<Microseconds>,
    pub end_us: Option<Microseconds>,
    pub volume: Option<f64>,
    pub title_text: Option<String>,
    pub properties: Option<RankingClipProperties>,
}

/// Request payload for reordering ranking slots (by rank or custom playback order).
#[derive(Debug, Clone, Deserialize)]
pub struct ReorderRankingClipsInput {
    pub ordered_clip_ids: Vec<String>,
    /// When true, also renumbers `rank_number = 1..=N` to match `ordered_clip_ids`.
    #[serde(default)]
    pub update_rank_numbers: bool,
}

/// Outcome of importing a local file directly into a specific ranking slot.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportAndAssignSlotOutcome {
    pub cancelled: bool,
    pub imported: Vec<ImportedMediaItem>,
    pub rejected: Vec<RejectedLocalMedia>,
    pub updated_clip: Option<RankingClip>,
}

/// Application service owning Video Ranking slot lifecycle, media assignment,
/// independent per-slot editing validation, reordering, and safe deletion.
///
/// Operates strictly within the active project's `<ProjectDir>/project.db` inside
/// atomic `BEGIN IMMEDIATE` transactions, preserving project isolation and never
/// mutating or deleting underlying `media_assets` when slots change.
pub struct RankingService;

impl RankingService {
    /// Ensures the project's ranking config has at least 2 default slots (idempotently,
    /// without duplicating on repeated opens) and returns all slots ordered by rank.
    pub async fn ensure_and_list_slots(
        project_db: &ProjectDb,
        ranking_config_id: &str,
    ) -> AppResult<Vec<RankingClip>> {
        project_db
            .ensure_default_ranking_slots(
                ranking_config_id.to_string(),
                default_ranking_clip_properties_json(),
            )
            .await
    }

    /// Lists all persisted ranking slots for the active project ordered by `rank_number ASC`.
    pub async fn list_slots(project_db: &ProjectDb) -> AppResult<Vec<RankingClip>> {
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;
        Self::ensure_and_list_slots(project_db, &ranking_config_id).await
    }

    /// Appends a new empty ranking slot (`rank_number = max + 1`, `playback_order = count`)
    /// inside an atomic `BEGIN IMMEDIATE` transaction and returns the updated slot list.
    pub async fn add_slot(project_db: &ProjectDb) -> AppResult<Vec<RankingClip>> {
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;
        let default_props = default_ranking_clip_properties_json();

        project_db
            .with_write_tx(move |tx| {
                let existing = project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)?;
                let next_rank = existing.iter().map(|c| c.rank_number).max().unwrap_or(0) + 1;
                let next_order = existing
                    .iter()
                    .map(|c| c.playback_order)
                    .max()
                    .map_or(0, |m| m + 1);
                let now = Utc::now().to_rfc3339();

                let new_clip = RankingClip {
                    id: Uuid::new_v4().to_string(),
                    ranking_config_id: ranking_config_id.clone(),
                    rank_number: next_rank,
                    playback_order: next_order,
                    media_asset_id: None,
                    start_us: 0,
                    end_us: 0,
                    volume: 1.0,
                    title_text: String::new(),
                    properties_json: default_props,
                    created_at: now.clone(),
                    updated_at: now,
                };
                project_repo::upsert_ranking_clip(tx, &new_clip)?;
                project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)
            })
            .await
    }

    /// Assigns an existing `media_assets` record from the SAME project to `clip_id`,
    /// replaces an existing assignment, or clears it (`media_asset_id = None`) without
    /// modifying or deleting the underlying `media_assets` record or any other ranking slot.
    pub async fn assign_media_to_slot(
        project_db: &ProjectDb,
        clip_id: &str,
        media_asset_id: Option<&str>,
    ) -> AppResult<RankingClip> {
        let clip_id = validate_non_empty_id("clip_id", clip_id)?;
        let target_asset_id = match media_asset_id {
            Some(raw) => Some(validate_non_empty_id("media_asset_id", raw)?),
            None => None,
        };
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;

        project_db
            .with_write_tx(move |tx| {
                let mut clip = project_repo::get_ranking_clip(tx, &clip_id)?
                    .filter(|c| c.ranking_config_id == ranking_config_id)
                    .ok_or_else(|| {
                        AppError::NotFound(format!("Ranking slot '{clip_id}' was not found."))
                    })?;

                match target_asset_id {
                    Some(asset_id) => {
                        // Strict project isolation: asset MUST exist in this active project's DB.
                        let asset =
                            project_repo::get_media_asset(tx, &asset_id)?.ok_or_else(|| {
                                AppError::NotFound(format!(
                                    "Media asset '{asset_id}' was not found in the active project."
                                ))
                            })?;

                        let default_end_us = if asset.kind == "image" {
                            DEFAULT_IMAGE_SLOT_DURATION_US
                        } else {
                            asset.duration_us.unwrap_or(0)
                        };

                        clip.media_asset_id = Some(asset.id);
                        clip.start_us = 0;
                        clip.end_us = default_end_us;
                    }
                    None => {
                        // Unassign slot only — underlying media_assets record stays intact!
                        clip.media_asset_id = None;
                        clip.start_us = 0;
                        clip.end_us = 0;
                    }
                }

                clip.updated_at = Utc::now().to_rfc3339();
                project_repo::upsert_ranking_clip(tx, &clip)?;
                Ok(clip)
            })
            .await
    }

    /// Composes Stage 3 local media import (signature + `ffprobe` + full SHA-256 + dedupe)
    /// and immediately assigns the imported/deduplicated `media_asset_id` to `clip_id`.
    /// Never reports a successful assignment unless both DB commits succeed.
    pub async fn import_and_assign_local_media_to_slot(
        project_db: &ProjectDb,
        clip_id: &str,
        candidate_path: PathBuf,
        allowed_kinds: Option<Vec<MediaKind>>,
        policy: LocalImportPolicy,
        metadata_service: &MediaMetadataService,
    ) -> AppResult<ImportAndAssignSlotOutcome> {
        let clip_id = validate_non_empty_id("clip_id", clip_id)?;
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;

        // Fail fast before opening/probing/hashing if the target slot does not exist.
        let slot_exists = project_db
            .get_ranking_clip(clip_id.clone())
            .await?
            .is_some_and(|c| c.ranking_config_id == ranking_config_id);
        if !slot_exists {
            return Err(AppError::NotFound(format!(
                "Ranking slot '{clip_id}' was not found."
            )));
        }

        let import_outcome = import_local_media_paths_to_project(
            project_db,
            vec![candidate_path],
            allowed_kinds,
            policy,
            metadata_service,
            None,
        )
        .await?;

        let updated_clip = if let Some(first) = import_outcome.imported.first() {
            let assigned =
                Self::assign_media_to_slot(project_db, &clip_id, Some(&first.asset.id)).await?;
            Some(assigned)
        } else {
            None
        };

        Ok(ImportAndAssignSlotOutcome {
            cancelled: import_outcome.cancelled,
            imported: import_outcome.imported,
            rejected: import_outcome.rejected,
            updated_clip,
        })
    }

    /// Updates an individual ranking slot's independent editing settings (`start_us`, `end_us`,
    /// `volume`, `title_text`, `properties_json`) inside an atomic `BEGIN IMMEDIATE` transaction.
    pub async fn update_slot(
        project_db: &ProjectDb,
        input: UpdateRankingClipInput,
    ) -> AppResult<RankingClip> {
        let clip_id = validate_non_empty_id("clip_id", &input.clip_id)?;
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;

        if let Some(start) = input.start_us {
            validate_non_negative_us("start_us", start)?;
        }
        if let Some(end) = input.end_us {
            validate_non_negative_us("end_us", end)?;
        }
        if let Some(vol) = input.volume {
            validate_clip_volume("volume", vol)?;
        }
        if let Some(ref title) = input.title_text {
            if title.chars().count() > MAX_CLIP_TITLE_LEN {
                return Err(AppError::Validation(format!(
                    "Clip title must be {MAX_CLIP_TITLE_LEN} characters or fewer."
                )));
            }
            if title.chars().any(|c| c.is_control() && c != '\n') {
                return Err(AppError::Validation(
                    "Clip title cannot contain unsupported control characters.".to_string(),
                ));
            }
        }
        let validated_props_json = match input.properties {
            Some(ref props) => Some(props.to_validated_json()?),
            None => None,
        };

        project_db
            .with_write_tx(move |tx| {
                let mut clip = project_repo::get_ranking_clip(tx, &clip_id)?
                    .filter(|c| c.ranking_config_id == ranking_config_id)
                    .ok_or_else(|| {
                        AppError::NotFound(format!("Ranking slot '{clip_id}' was not found."))
                    })?;

                let next_start = input.start_us.unwrap_or(clip.start_us);
                let next_end = input.end_us.unwrap_or(clip.end_us);
                if next_end < next_start {
                    return Err(AppError::Validation(format!(
                        "end_us ({next_end}) must be >= start_us ({next_start})."
                    )));
                }

                // For video/audio assets with a known duration, ensure trim end never exceeds source media length.
                if let Some(ref asset_id) = clip.media_asset_id
                    && let Some(asset) = project_repo::get_media_asset(tx, asset_id)?
                    && asset.kind != "image"
                    && let Some(source_duration_us) = asset.duration_us
                    && next_end > source_duration_us
                {
                    return Err(AppError::Validation(format!(
                        "end_us ({next_end}) exceeds source media duration ({source_duration_us} us)."
                    )));
                }

                clip.start_us = next_start;
                clip.end_us = next_end;
                if let Some(vol) = input.volume {
                    clip.volume = vol;
                }
                if let Some(title) = input.title_text {
                    clip.title_text = title;
                }
                if let Some(props_json) = validated_props_json {
                    clip.properties_json = props_json;
                }
                clip.updated_at = Utc::now().to_rfc3339();

                project_repo::upsert_ranking_clip(tx, &clip)?;
                Ok(clip)
            })
            .await
    }

    /// Reorders all ranking slots belonging to the active project atomically.
    /// Rejects missing IDs, duplicates, or IDs from another project.
    pub async fn reorder_slots(
        project_db: &ProjectDb,
        input: ReorderRankingClipsInput,
    ) -> AppResult<Vec<RankingClip>> {
        if input.ordered_clip_ids.is_empty() {
            return Err(AppError::Validation(
                "ordered_clip_ids cannot be empty.".to_string(),
            ));
        }
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;

        project_db
            .with_write_tx(move |tx| {
                let existing = project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)?;
                if existing.len() != input.ordered_clip_ids.len() {
                    return Err(AppError::Validation(format!(
                        "Expected {} ranking slot IDs to reorder, but received {}.",
                        existing.len(),
                        input.ordered_clip_ids.len()
                    )));
                }

                let existing_ids: HashSet<&str> = existing.iter().map(|c| c.id.as_str()).collect();
                let mut seen = HashSet::with_capacity(input.ordered_clip_ids.len());
                for id in &input.ordered_clip_ids {
                    if !existing_ids.contains(id.as_str()) {
                        return Err(AppError::NotFound(format!(
                            "Ranking slot '{id}' does not belong to the active project."
                        )));
                    }
                    if !seen.insert(id.as_str()) {
                        return Err(AppError::Validation(format!(
                            "Duplicate ranking slot ID '{id}' in reorder list."
                        )));
                    }
                }

                project_repo::update_ranking_clip_order(
                    tx,
                    &input.ordered_clip_ids,
                    input.update_rank_numbers,
                )?;
                project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)
            })
            .await
    }

    /// Safely deletes a ranking slot inside an atomic `BEGIN IMMEDIATE` transaction,
    /// preserving at least 1 slot in the project, compacting remaining `rank_number` and
    /// `playback_order` values, and leaving `media_assets` completely intact.
    pub async fn delete_slot(project_db: &ProjectDb, clip_id: &str) -> AppResult<Vec<RankingClip>> {
        let clip_id = validate_non_empty_id("clip_id", clip_id)?;
        let ranking_config_id = resolve_active_ranking_config_id(project_db).await?;

        project_db
            .with_write_tx(move |tx| {
                let existing = project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)?;
                if !existing.iter().any(|c| c.id == clip_id) {
                    return Err(AppError::NotFound(format!(
                        "Ranking slot '{clip_id}' was not found."
                    )));
                }
                if existing.len() <= 1 {
                    return Err(AppError::Validation(
                        "A ranking project must keep at least 1 ranking slot.".to_string(),
                    ));
                }

                project_repo::delete_ranking_clip(tx, &clip_id)?;

                // Compact remaining rank numbers (1..=N) while preserving relative playback order
                let remaining_by_rank: Vec<String> = existing
                    .iter()
                    .filter(|c| c.id != clip_id)
                    .map(|c| c.id.clone())
                    .collect();

                let mut remaining_by_playback: Vec<&RankingClip> =
                    existing.iter().filter(|c| c.id != clip_id).collect();
                remaining_by_playback.sort_by_key(|c| c.playback_order);
                let playback_ids: Vec<String> =
                    remaining_by_playback.iter().map(|c| c.id.clone()).collect();

                project_repo::update_ranking_clip_ranks(tx, &remaining_by_rank)?;
                project_repo::update_ranking_clip_order(tx, &playback_ids, false)?;

                project_repo::list_ranking_clips_by_rank(tx, &ranking_config_id)
            })
            .await
    }
}

async fn resolve_active_ranking_config_id(project_db: &ProjectDb) -> AppResult<String> {
    let config = project_db.get_project_config().await?.ok_or_else(|| {
        AppError::NotFound("Active project configuration is missing.".to_string())
    })?;
    let ranking = project_db
        .get_ranking_config(config.id)
        .await?
        .ok_or_else(|| {
            AppError::NotFound("Active project ranking configuration is missing.".to_string())
        })?;
    Ok(ranking.id)
}

fn validate_non_empty_id(field: &str, raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 || trimmed.chars().any(char::is_control) {
        return Err(AppError::Validation(format!(
            "{field} must be a valid non-empty identifier."
        )));
    }
    Ok(trimmed.to_string())
}
