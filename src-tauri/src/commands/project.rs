use tauri::State;

use crate::domain::project::ProjectRegistryEntry;
use crate::error::AppResult;
use crate::media::ffprobe::MediaMetadataService;
use crate::services::{
    CreateProjectFromDraftInput, CreateProjectInput, ProjectDetails, ProjectService,
    SaveProjectDraftInput,
};

#[tauri::command]
pub async fn create_project(
    service: State<'_, ProjectService>,
    input: CreateProjectInput,
) -> AppResult<ProjectDetails> {
    service.create_project(input).await
}

#[tauri::command]
pub async fn create_project_from_ranking_draft(
    service: State<'_, ProjectService>,
    metadata_service: State<'_, MediaMetadataService>,
    input: CreateProjectFromDraftInput,
) -> AppResult<ProjectDetails> {
    service
        .create_project_from_ranking_draft(input, metadata_service.inner())
        .await
}

#[tauri::command]
pub async fn list_projects(
    service: State<'_, ProjectService>,
    limit: Option<usize>,
) -> AppResult<Vec<ProjectRegistryEntry>> {
    service.list_projects(limit).await
}

#[tauri::command]
pub async fn open_project(
    service: State<'_, ProjectService>,
    project_id: String,
) -> AppResult<ProjectDetails> {
    service.open_project(&project_id).await
}

#[tauri::command]
pub async fn close_project(service: State<'_, ProjectService>) -> AppResult<()> {
    service.close_project().await
}

#[tauri::command]
pub async fn get_project_details(
    service: State<'_, ProjectService>,
    project_id: Option<String>,
) -> AppResult<Option<ProjectDetails>> {
    service.get_project_details(project_id.as_deref()).await
}

#[tauri::command]
pub async fn save_project_draft(
    service: State<'_, ProjectService>,
    input: SaveProjectDraftInput,
) -> AppResult<ProjectDetails> {
    service.save_project_draft(input).await
}
