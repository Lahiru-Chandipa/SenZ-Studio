use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::db::ProjectDb;
use crate::domain::project::RankingClip;
use crate::error::{AppError, AppResult};
use crate::media::ffprobe::MediaMetadataService;
use crate::media::format::MediaKind;
use crate::media::local_import::{self, LocalImportPolicy};
use crate::media::playback::MediaPlaybackRegistry;
use crate::services::{
    ImportAndAssignSlotOutcome, ProjectService, RankingService, ReorderRankingClipsInput,
    UpdateRankingClipInput,
};

/// Request payload for `assign_media_to_ranking_clip`.
#[derive(Debug, Clone, Deserialize)]
pub struct AssignMediaToSlotInput {
    pub clip_id: String,
    pub media_asset_id: Option<String>,
}

/// Request payload for `import_and_assign_media_to_ranking_clip`
/// (always selects files via native macOS Finder dialog).
#[derive(Debug, Clone, Deserialize)]
pub struct ImportAndAssignSlotInput {
    pub clip_id: String,
    pub allowed_kinds: Option<Vec<MediaKind>>,
}

async fn require_active_project_db(project_service: &ProjectService) -> AppResult<ProjectDb> {
    project_service
        .db_manager()
        .active_project()
        .await
        .ok_or_else(|| {
            AppError::NotFound(
                "No active project is open. Create or open a project first.".to_string(),
            )
        })
}

#[tauri::command]
pub async fn list_ranking_clips(
    project_service: State<'_, ProjectService>,
) -> AppResult<Vec<RankingClip>> {
    let project_db = require_active_project_db(&project_service).await?;
    RankingService::list_slots(&project_db).await
}

#[tauri::command]
pub async fn add_ranking_clip(
    project_service: State<'_, ProjectService>,
) -> AppResult<Vec<RankingClip>> {
    let project_db = require_active_project_db(&project_service).await?;
    RankingService::add_slot(&project_db).await
}

#[tauri::command]
pub async fn assign_media_to_ranking_clip(
    project_service: State<'_, ProjectService>,
    input: AssignMediaToSlotInput,
) -> AppResult<RankingClip> {
    let project_db = require_active_project_db(&project_service).await?;
    RankingService::assign_media_to_slot(
        &project_db,
        &input.clip_id,
        input.media_asset_id.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn import_and_assign_media_to_ranking_clip(
    app: AppHandle,
    project_service: State<'_, ProjectService>,
    metadata_service: State<'_, MediaMetadataService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: ImportAndAssignSlotInput,
) -> AppResult<ImportAndAssignSlotOutcome> {
    let project_db = require_active_project_db(&project_service).await?;

    let picked = local_import::pick_local_media_paths_dialog(
        &app,
        false,
        input.allowed_kinds.as_deref(),
        Some("Select Media for Ranking Slot"),
    )
    .await?;
    let Some(candidate_path) = picked.and_then(|mut list| list.pop()) else {
        return Ok(ImportAndAssignSlotOutcome {
            cancelled: true,
            imported: Vec::new(),
            rejected: Vec::new(),
            updated_clip: None,
        });
    };

    let policy = LocalImportPolicy::default();
    let outcome = RankingService::import_and_assign_local_media_to_slot(
        &project_db,
        &input.clip_id,
        candidate_path,
        input.allowed_kinds,
        policy,
        metadata_service.inner(),
    )
    .await?;

    if let Some(cfg) = project_db.get_project_config().await? {
        for item in &outcome.imported {
            if let Err(err) = playback_registry
                .issue_project_asset_grant(&cfg.id, &item.asset, policy)
                .await
            {
                log::warn!(
                    "Failed to issue playback grant for slot-imported asset '{}': {err}",
                    item.asset.id
                );
            }
        }
    }

    Ok(outcome)
}

#[tauri::command]
pub async fn update_ranking_clip(
    project_service: State<'_, ProjectService>,
    input: UpdateRankingClipInput,
) -> AppResult<RankingClip> {
    let project_db = require_active_project_db(&project_service).await?;
    RankingService::update_slot(&project_db, input).await
}

#[tauri::command]
pub async fn reorder_ranking_clips(
    project_service: State<'_, ProjectService>,
    input: ReorderRankingClipsInput,
) -> AppResult<Vec<RankingClip>> {
    let project_db = require_active_project_db(&project_service).await?;
    RankingService::reorder_slots(&project_db, input).await
}

#[tauri::command]
pub async fn delete_ranking_clip(
    project_service: State<'_, ProjectService>,
    clip_id: String,
) -> AppResult<Vec<RankingClip>> {
    let project_db = require_active_project_db(&project_service).await?;
    RankingService::delete_slot(&project_db, &clip_id).await
}
