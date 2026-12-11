pub mod db;
pub mod domain;
pub mod error;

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
            app.manage(db::DatabaseManager::new(global_db));

            Ok(())
        })
        .build(tauri::generate_context!())?;

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event
            && let Some(db_manager) = app_handle.try_state::<db::DatabaseManager>()
            && let Err(err) = tauri::async_runtime::block_on(db_manager.shutdown())
        {
            log::error!("Failed to shut down SQLite databases cleanly: {err}");
        }
    });

    Ok(())
}
