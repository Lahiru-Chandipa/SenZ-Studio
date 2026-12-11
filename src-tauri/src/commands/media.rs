use std::path::PathBuf;

use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::domain::project::MediaAsset;
use crate::error::{AppError, AppResult};
use crate::media::ffprobe::MediaMetadataService;
use crate::media::format::MediaKind;
use crate::media::local_import::{
    self, LocalImportPolicy, LocalMediaBatchResult, PickLocalMediaResult, ValidatedLocalMedia,
};
use crate::media::persistence::{
    self, LocalMediaImportOutcome, relink_external_media_asset, verify_and_list_project_media,
};
use crate::services::ProjectService;

/// Request payload for `pick_and_validate_local_media`.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct PickLocalMediaInput {
    #[serde(default)]
    pub multiple: bool,
    pub allowed_kinds: Option<Vec<MediaKind>>,
}

/// Request payload for `validate_local_media_paths`.
#[derive(Debug, Clone, Deserialize)]
pub struct ValidateLocalMediaInput {
    pub paths: Vec<String>,
    pub allowed_kinds: Option<Vec<MediaKind>>,
}

/// Request payload for `import_local_media_files` (persisting into active `project.db`).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ImportLocalMediaInput {
    #[serde(default)]
    pub multiple: bool,
    pub allowed_kinds: Option<Vec<MediaKind>>,
    pub paths: Option<Vec<String>>,
}

/// Request payload for `relink_media_asset`.
#[derive(Debug, Clone, Deserialize)]
pub struct RelinkMediaAssetInput {
    pub asset_id: String,
    pub candidate_path: Option<String>,
}

#[tauri::command]
pub async fn pick_and_validate_local_media(
    app: AppHandle,
    metadata_service: State<'_, MediaMetadataService>,
    input: Option<PickLocalMediaInput>,
) -> AppResult<PickLocalMediaResult> {
    let opts = input.unwrap_or_default();
    local_import::pick_and_validate_local_media(
        &app,
        opts.multiple,
        opts.allowed_kinds,
        LocalImportPolicy::default(),
        metadata_service.inner(),
    )
    .await
}

#[tauri::command]
pub async fn validate_local_media_paths(
    metadata_service: State<'_, MediaMetadataService>,
    input: ValidateLocalMediaInput,
) -> AppResult<LocalMediaBatchResult> {
    let paths: Vec<PathBuf> = input.paths.into_iter().map(PathBuf::from).collect();
    local_import::validate_and_probe_local_media_files(
        paths,
        input.allowed_kinds,
        LocalImportPolicy::default(),
        metadata_service.inner(),
    )
    .await
}

#[tauri::command]
pub async fn probe_local_media(
    metadata_service: State<'_, MediaMetadataService>,
    path: String,
) -> AppResult<ValidatedLocalMedia> {
    local_import::probe_local_media_file(
        PathBuf::from(path),
        LocalImportPolicy::default(),
        metadata_service.inner(),
    )
    .await
}

#[tauri::command]
pub async fn import_local_media_files(
    app: AppHandle,
    project_service: State<'_, ProjectService>,
    metadata_service: State<'_, MediaMetadataService>,
    input: Option<ImportLocalMediaInput>,
) -> AppResult<LocalMediaImportOutcome> {
    let project_db = project_service
        .db_manager()
        .active_project()
        .await
        .ok_or_else(|| {
            AppError::NotFound(
                "No active project is open. Create or open a project before importing media."
                    .to_string(),
            )
        })?;

    let opts = input.unwrap_or_default();
    let paths: Vec<PathBuf> = match opts.paths {
        Some(explicit) => explicit.into_iter().map(PathBuf::from).collect(),
        None => {
            match local_import::pick_local_media_paths_dialog(
                &app,
                opts.multiple,
                opts.allowed_kinds.as_deref(),
                None,
            )
            .await?
            {
                Some(selected) => selected,
                None => {
                    return Ok(LocalMediaImportOutcome {
                        cancelled: true,
                        imported: Vec::new(),
                        rejected: Vec::new(),
                    });
                }
            }
        }
    };

    persistence::import_local_media_paths_to_project(
        &project_db,
        paths,
        opts.allowed_kinds,
        LocalImportPolicy::default(),
        metadata_service.inner(),
        None,
    )
    .await
}

#[tauri::command]
pub async fn list_project_media(
    project_service: State<'_, ProjectService>,
) -> AppResult<Vec<MediaAsset>> {
    let project_db = project_service
        .db_manager()
        .active_project()
        .await
        .ok_or_else(|| AppError::NotFound("No active project is open.".to_string()))?;

    verify_and_list_project_media(&project_db).await
}

#[tauri::command]
pub async fn relink_media_asset(
    app: AppHandle,
    project_service: State<'_, ProjectService>,
    metadata_service: State<'_, MediaMetadataService>,
    input: RelinkMediaAssetInput,
) -> AppResult<Option<MediaAsset>> {
    let project_db = project_service
        .db_manager()
        .active_project()
        .await
        .ok_or_else(|| AppError::NotFound("No active project is open.".to_string()))?;

    let existing = project_db
        .get_media_asset(input.asset_id.clone())
        .await?
        .ok_or_else(|| {
            AppError::NotFound(format!("Media asset '{}' was not found.", input.asset_id))
        })?;

    let expected_kind = match existing.kind.as_str() {
        "video" => Some(vec![MediaKind::Video]),
        "image" => Some(vec![MediaKind::Image]),
        "audio" => Some(vec![MediaKind::Audio]),
        _ => None,
    };

    let candidate_path = match input.candidate_path {
        Some(raw) => PathBuf::from(raw),
        None => {
            let dialog_title = format!("Relink {}", existing.display_name);
            let picked = local_import::pick_local_media_paths_dialog(
                &app,
                false,
                expected_kind.as_deref(),
                Some(&dialog_title),
            )
            .await?;
            match picked.and_then(|mut list| list.pop()) {
                Some(path) => path,
                None => return Ok(None),
            }
        }
    };

    let relinked = relink_external_media_asset(
        &project_db,
        &input.asset_id,
        candidate_path,
        LocalImportPolicy::default(),
        metadata_service.inner(),
        None,
    )
    .await?;

    Ok(Some(relinked))
}
