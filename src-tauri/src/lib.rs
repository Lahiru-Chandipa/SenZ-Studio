pub mod commands;
pub mod db;
pub mod domain;
pub mod error;
pub mod media;
pub mod services;

use tauri::Manager;

/// Configures and runs the Tauri 2 desktop application.
pub fn run() -> Result<(), tauri::Error> {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol(
            media::playback::PLAYBACK_PROTOCOL_SCHEME,
            |ctx, request, responder| {
                let webview_label = ctx.webview_label().to_string();
                let Some(registry) = ctx
                    .app_handle()
                    .try_state::<media::playback::MediaPlaybackRegistry>()
                    .map(|state| state.inner().clone())
                else {
                    let response = tauri::http::Response::builder()
                        .status(tauri::http::StatusCode::SERVICE_UNAVAILABLE)
                        .header(
                            tauri::http::header::CONTENT_TYPE,
                            "text/plain; charset=utf-8",
                        )
                        .body(b"Media playback registry is not ready.".to_vec())
                        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()));
                    responder.respond(response);
                    return;
                };

                tauri::async_runtime::spawn(async move {
                    let response = registry
                        .handle_protocol_request_with_context(&webview_label, request)
                        .await;
                    responder.respond(response);
                });
            },
        )
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let global_db = tauri::async_runtime::block_on(db::GlobalDb::open_default())
                .map_err(|err| std::io::Error::other(err.to_string()))?;
            let projects_root = services::ProjectService::default_projects_root(global_db.path())
                .map_err(|err| std::io::Error::other(err.to_string()))?;
            let db_manager = db::DatabaseManager::new(global_db);
            let trusted_origin = media::playback::derive_trusted_app_origin(
                app.config().build.dev_url.as_ref(),
                cfg!(debug_assertions),
            );
            app.manage(services::ProjectService::new(db_manager, projects_root));
            app.manage(media::ffprobe::MediaMetadataService::default());
            app.manage(media::playback::MediaPlaybackRegistry::with_origin(
                trusted_origin,
            ));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::project::create_project,
            commands::project::create_project_from_ranking_draft,
            commands::project::list_projects,
            commands::project::open_project,
            commands::project::close_project,
            commands::project::get_project_details,
            commands::project::save_project_draft,
            commands::media::pick_and_validate_local_media,
            commands::media::validate_local_media_paths,
            commands::media::probe_local_media,
            commands::media::import_local_media_files,
            commands::media::list_project_media,
            commands::media::relink_media_asset,
            commands::media::remove_project_media_asset,
            commands::media::remove_all_project_media_assets,
            commands::media::resolve_media_playback_source,
            commands::media::revoke_temporary_playback_grants,
            commands::media::revoke_temporary_playback_grant_for_path,
            commands::ranking::list_ranking_clips,
            commands::ranking::add_ranking_clip,
            commands::ranking::assign_media_to_ranking_clip,
            commands::ranking::import_and_assign_media_to_ranking_clip,
            commands::ranking::update_ranking_clip,
            commands::ranking::reorder_ranking_clips,
            commands::ranking::delete_ranking_clip,
        ])
        .build(tauri::generate_context!())?;

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(playback_registry) =
                app_handle.try_state::<media::playback::MediaPlaybackRegistry>()
            {
                let _ = playback_registry.revoke_active_project();
                let _ = playback_registry.revoke_temporary_drafts();
            }
            if let Some(project_service) = app_handle.try_state::<services::ProjectService>()
                && let Err(err) =
                    tauri::async_runtime::block_on(project_service.db_manager().shutdown())
            {
                log::error!("Failed to shut down SQLite databases cleanly: {err}");
            }
        }
    });

    Ok(())
}
