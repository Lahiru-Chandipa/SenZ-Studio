pub mod commands;
pub mod db;
pub mod domain;
pub mod error;
pub mod services;

use tauri::Manager;

/// Configures and runs the Tauri 2 desktop application.
pub fn run() -> Result<(), tauri::Error> {
    let app = tauri::Builder::default()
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
            app.manage(services::ProjectService::new(db_manager, projects_root));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::project::create_project,
            commands::project::list_projects,
            commands::project::open_project,
            commands::project::close_project,
            commands::project::get_project_details,
            commands::project::save_project_draft,
        ])
        .build(tauri::generate_context!())?;

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event
            && let Some(project_service) = app_handle.try_state::<services::ProjectService>()
            && let Err(err) =
                tauri::async_runtime::block_on(project_service.db_manager().shutdown())
        {
            log::error!("Failed to shut down SQLite databases cleanly: {err}");
        }
    });

    Ok(())
}
