use std::path::PathBuf;

use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::db::ProjectDb;
use crate::domain::project::RankingClip;
use crate::error::{AppError, AppResult};
use crate::media::ffprobe::MediaMetadataService;
use crate::media::format::MediaKind;
use crate::media::local_import::{self, LocalImportPolicy};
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

/// Request payload for `import_and_assign_media_to_ranking_clip`.
#[derive(Debug, Clone, Deserialize)]
pub struct ImportAndAssignSlotInput {
    pub clip_id: String,
    pub allowed_kinds: Option<Vec<MediaKind>>,
    pub candidate_path: Option<String>,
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
    input: ImportAndAssignSlotInput,
) -> AppResult<ImportAndAssignSlotOutcome> {
    let project_db = require_active_project_db(&project_service).await?;

    let candidate_path = match input.candidate_path {
        Some(raw) => PathBuf::from(raw),
        None => {
            let picked = local_import::pick_local_media_paths_dialog(
                &app,
                false,
                input.allowed_kinds.as_deref(),
                Some("Select Media for Ranking Slot"),
            )
            .await?;
            match picked.and_then(|mut list| list.pop()) {
                Some(path) => path,
                None => {
                    return Ok(ImportAndAssignSlotOutcome {
                        cancelled: true,
                        imported: Vec::new(),
                        rejected: Vec::new(),
                        updated_clip: None,
                    });
                }
            }
        }
    };

    RankingService::import_and_assign_local_media_to_slot(
        &project_db,
        &input.clip_id,
        candidate_path,
        input.allowed_kinds,
        LocalImportPolicy::default(),
        metadata_service.inner(),
    )
    .await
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
