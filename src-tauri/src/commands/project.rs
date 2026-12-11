use tauri::State;

use crate::domain::project::ProjectRegistryEntry;
use crate::error::AppResult;
use crate::media::ffprobe::MediaMetadataService;
use crate::media::local_import::LocalImportPolicy;
use crate::media::playback::MediaPlaybackRegistry;
use crate::services::{
    CreateProjectFromDraftInput, CreateProjectInput, ProjectDetails, ProjectService,
    SaveProjectDraftInput,
};

#[tauri::command]
pub async fn create_project(
    service: State<'_, ProjectService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: CreateProjectInput,
) -> AppResult<ProjectDetails> {
    let details = service.create_project(input).await?;
    playback_registry
        .sync_project_assets(
            &details.config.id,
            &details.media_assets,
            LocalImportPolicy::default(),
        )
        .await?;
    Ok(details)
}

#[tauri::command]
pub async fn create_project_from_ranking_draft(
    service: State<'_, ProjectService>,
    metadata_service: State<'_, MediaMetadataService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: CreateProjectFromDraftInput,
) -> AppResult<ProjectDetails> {
    let draft_paths: Vec<String> = input
        .media_sources
        .iter()
        .map(|src| src.file_path.clone())
        .collect();
    playback_registry.verify_temporary_draft_paths(&draft_paths)?;

    let details = service
        .create_project_from_ranking_draft(input, metadata_service.inner())
        .await?;
    playback_registry
        .sync_project_assets(
            &details.config.id,
            &details.media_assets,
            LocalImportPolicy::default(),
        )
        .await?;
    Ok(details)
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
    playback_registry: State<'_, MediaPlaybackRegistry>,
    project_id: String,
) -> AppResult<ProjectDetails> {
    let details = service.open_project(&project_id).await?;
    playback_registry
        .sync_project_assets(
            &details.config.id,
            &details.media_assets,
            LocalImportPolicy::default(),
        )
        .await?;
    Ok(details)
}

#[tauri::command]
pub async fn close_project(
    service: State<'_, ProjectService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
) -> AppResult<()> {
    playback_registry.revoke_active_project()?;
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
