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
    self, LocalMediaImportOutcome, RemoveProjectMediaOutcome, relink_external_media_asset,
    verify_and_list_project_media,
};
use crate::media::playback::{MediaPlaybackRegistry, MediaPlaybackSource, PlaybackScopeKind};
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

/// Request payload for `import_local_media_files` (always selects files via native Finder dialog).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ImportLocalMediaInput {
    #[serde(default)]
    pub multiple: bool,
    pub allowed_kinds: Option<Vec<MediaKind>>,
}

/// Request payload for `relink_media_asset` (always selects replacement file via native Finder dialog).
#[derive(Debug, Clone, Deserialize)]
pub struct RelinkMediaAssetInput {
    pub asset_id: String,
}

/// Request payload for `remove_project_media_asset`.
#[derive(Debug, Clone, Deserialize)]
pub struct RemoveProjectMediaAssetInput {
    pub asset_id: String,
    #[serde(default)]
    pub unassign_ranking_slots: bool,
}

/// Request payload for `remove_all_project_media_assets`.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct RemoveAllProjectMediaInput {
    #[serde(default)]
    pub unassign_ranking_slots: bool,
}

/// Request payload for `resolve_media_playback_source`.
#[derive(Debug, Clone, Deserialize)]
pub struct ResolveMediaPlaybackInput {
    pub scope: PlaybackScopeKind,
    pub asset_id: Option<String>,
    pub canonical_path: Option<String>,
}

#[tauri::command]
pub async fn pick_and_validate_local_media(
    app: AppHandle,
    project_service: State<'_, ProjectService>,
    metadata_service: State<'_, MediaMetadataService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: Option<PickLocalMediaInput>,
) -> AppResult<PickLocalMediaResult> {
    let opts = input.unwrap_or_default();
    let policy = LocalImportPolicy::default();
    let result = local_import::pick_and_validate_local_media(
        &app,
        opts.multiple,
        opts.allowed_kinds,
        policy,
        metadata_service.inner(),
    )
    .await?;

    // Only issue temporary draft playback grants when no persisted project is active.
    if project_service
        .db_manager()
        .active_project()
        .await
        .is_none()
    {
        for item in &result.accepted {
            if let Err(err) = playback_registry
                .issue_temporary_draft_grant(PathBuf::from(&item.canonical_path), policy)
                .await
            {
                log::warn!("Failed to issue temporary draft playback grant: {err}");
            }
        }
    }

    Ok(result)
}

/// Validates explicit paths (metadata/format inspection only).
/// Security invariant: NEVER issues playback grants from frontend-supplied paths.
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
    playback_registry: State<'_, MediaPlaybackRegistry>,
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
    let paths: Vec<PathBuf> = match local_import::pick_local_media_paths_dialog(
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
    };

    let policy = LocalImportPolicy::default();
    let outcome = persistence::import_local_media_paths_to_project(
        &project_db,
        paths,
        opts.allowed_kinds,
        policy,
        metadata_service.inner(),
        None,
    )
    .await?;

    if let Some(cfg) = project_db.get_project_config().await? {
        for item in &outcome.imported {
            if let Err(err) = playback_registry
                .issue_project_asset_grant(&cfg.id, &item.asset, policy)
                .await
            {
                log::warn!(
                    "Failed to issue playback grant for imported asset '{}': {err}",
                    item.asset.id
                );
            }
        }
    }

    Ok(outcome)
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
    playback_registry: State<'_, MediaPlaybackRegistry>,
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

    let dialog_title = format!("Relink {}", existing.display_name);
    let picked = local_import::pick_local_media_paths_dialog(
        &app,
        false,
        expected_kind.as_deref(),
        Some(&dialog_title),
    )
    .await?;
    let Some(candidate_path) = picked.and_then(|mut list| list.pop()) else {
        return Ok(None);
    };

    let policy = LocalImportPolicy::default();
    let relinked = relink_external_media_asset(
        &project_db,
        &input.asset_id,
        candidate_path,
        policy,
        metadata_service.inner(),
        None,
    )
    .await?;

    let cfg = project_db.get_project_config().await?.ok_or_else(|| {
        AppError::NotFound("Active project configuration is missing during relink.".to_string())
    })?;
    playback_registry.revoke_project_asset(&cfg.id, &relinked.id)?;
    playback_registry
        .issue_project_asset_grant(&cfg.id, &relinked, policy)
        .await?;

    Ok(Some(relinked))
}

#[tauri::command]
pub async fn resolve_media_playback_source(
    project_service: State<'_, ProjectService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: ResolveMediaPlaybackInput,
) -> AppResult<MediaPlaybackSource> {
    let policy = LocalImportPolicy::default();
    match input.scope {
        PlaybackScopeKind::Project => {
            let asset_id = input
                .asset_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::Validation(
                        "asset_id is required when resolving project media playback.".to_string(),
                    )
                })?;

            let project_db = project_service
                .db_manager()
                .active_project()
                .await
                .ok_or_else(|| AppError::NotFound("No active project is open.".to_string()))?;

            let cfg = project_db.get_project_config().await?.ok_or_else(|| {
                AppError::NotFound("Active project configuration is missing.".to_string())
            })?;

            let asset = project_db
                .get_media_asset(asset_id.to_string())
                .await?
                .ok_or_else(|| {
                    AppError::NotFound(format!(
                        "Media asset '{asset_id}' does not belong to the active project."
                    ))
                })?;

            playback_registry
                .resolve_project_asset_playback(&cfg.id, &asset, policy)
                .await
        }
        PlaybackScopeKind::TemporaryDraft => {
            let canonical_path = input
                .canonical_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    AppError::Validation(
                        "canonical_path is required when resolving temporary draft media playback."
                            .to_string(),
                    )
                })?;

            if project_service
                .db_manager()
                .active_project()
                .await
                .is_some()
            {
                return Err(AppError::PermissionDenied(
                    "Temporary draft playback is unavailable while a persisted project is open."
                        .to_string(),
                ));
            }

            playback_registry
                .resolve_temporary_draft_playback(canonical_path)
                .await
        }
    }
}

#[tauri::command]
pub async fn remove_project_media_asset(
    project_service: State<'_, ProjectService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: RemoveProjectMediaAssetInput,
) -> AppResult<RemoveProjectMediaOutcome> {
    let project_db = project_service
        .db_manager()
        .active_project()
        .await
        .ok_or_else(|| AppError::NotFound("No active project is open.".to_string()))?;

    let cfg = project_db.get_project_config().await?.ok_or_else(|| {
        AppError::NotFound("Active project configuration is missing.".to_string())
    })?;

    let outcome = persistence::remove_project_media_asset(
        &project_db,
        &input.asset_id,
        input.unassign_ranking_slots,
    )
    .await?;

    for removed_id in &outcome.removed_asset_ids {
        playback_registry.revoke_project_asset(&cfg.id, removed_id)?;
    }

    Ok(outcome)
}

#[tauri::command]
pub async fn remove_all_project_media_assets(
    project_service: State<'_, ProjectService>,
    playback_registry: State<'_, MediaPlaybackRegistry>,
    input: Option<RemoveAllProjectMediaInput>,
) -> AppResult<RemoveProjectMediaOutcome> {
    let project_db = project_service
        .db_manager()
        .active_project()
        .await
        .ok_or_else(|| AppError::NotFound("No active project is open.".to_string()))?;

    let cfg = project_db.get_project_config().await?.ok_or_else(|| {
        AppError::NotFound("Active project configuration is missing.".to_string())
    })?;

    let opts = input.unwrap_or_default();
    let outcome =
        persistence::remove_all_project_media_assets(&project_db, opts.unassign_ranking_slots)
            .await?;

    // Revoke all playback grants for this project while keeping active_project_id intact
    // so subsequent imports into this still-open project remain authorized.
    if !outcome.removed_asset_ids.is_empty() {
        playback_registry.revoke_project_grants_only(&cfg.id)?;
    }

    Ok(outcome)
}

#[tauri::command]
pub async fn revoke_temporary_playback_grants(
    playback_registry: State<'_, MediaPlaybackRegistry>,
) -> AppResult<usize> {
    playback_registry.revoke_temporary_drafts()
}

#[tauri::command]
pub async fn revoke_temporary_playback_grant_for_path(
    playback_registry: State<'_, MediaPlaybackRegistry>,
    canonical_path: String,
) -> AppResult<bool> {
    playback_registry.revoke_temporary_draft_path(&canonical_path)
}
