use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::project::{AppSetting, ProjectRegistryEntry};
use crate::domain::time::{Microseconds, RationalFps};
use crate::error::{AppError, AppResult};

fn map_registry_row(row: &Row<'_>) -> rusqlite::Result<ProjectRegistryEntry> {
    let fps_num: i64 = row.get(5)?;
    let fps_den: i64 = row.get(6)?;
    Ok(ProjectRegistryEntry {
        id: row.get(0)?,
        name: row.get(1)?,
        project_dir: row.get(2)?,
        width: row.get(3)?,
        height: row.get(4)?,
        fps: RationalFps {
            num: fps_num,
            den: fps_den,
        },
        duration_us: row.get(7)?,
        preview_thumb_path: row.get(8)?,
        last_opened_at: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

/// Inserts or updates a project entry in `app.db` (`project_registry`).
pub fn upsert_project_registry(conn: &Connection, entry: &ProjectRegistryEntry) -> AppResult<()> {
    conn.execute(
        "INSERT INTO project_registry (
            id, name, project_dir, width, height, fps_num, fps_den,
            duration_us, preview_thumb_path, last_opened_at, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            project_dir = excluded.project_dir,
            width = excluded.width,
            height = excluded.height,
            fps_num = excluded.fps_num,
            fps_den = excluded.fps_den,
            duration_us = excluded.duration_us,
            preview_thumb_path = excluded.preview_thumb_path,
            last_opened_at = excluded.last_opened_at,
            updated_at = excluded.updated_at;",
        params![
            entry.id,
            entry.name,
            entry.project_dir,
            entry.width,
            entry.height,
            entry.fps.num,
            entry.fps.den,
            entry.duration_us,
            entry.preview_thumb_path,
            entry.last_opened_at,
            entry.created_at,
            entry.updated_at,
        ],
    )?;
    Ok(())
}

/// Lists recent projects ordered by `last_opened_at DESC`.
pub fn list_recent_projects(
    conn: &Connection,
    limit: Option<usize>,
) -> AppResult<Vec<ProjectRegistryEntry>> {
    let limit_param: i64 = match limit {
        Some(n) => i64::try_from(n).unwrap_or(i64::MAX),
        None => -1,
    };
    let mut stmt = conn.prepare(
        "SELECT id, name, project_dir, width, height, fps_num, fps_den,
                duration_us, preview_thumb_path, last_opened_at, created_at, updated_at
         FROM project_registry
         ORDER BY last_opened_at DESC
         LIMIT ?1;",
    )?;
    let rows = stmt.query_map(params![limit_param], map_registry_row)?;
    let mut entries = Vec::new();
    for row in rows {
        entries.push(row?);
    }
    Ok(entries)
}

/// Fetches a registered project by UUID.
pub fn get_project_by_id(conn: &Connection, id: &str) -> AppResult<Option<ProjectRegistryEntry>> {
    let entry = conn
        .query_row(
            "SELECT id, name, project_dir, width, height, fps_num, fps_den,
                    duration_us, preview_thumb_path, last_opened_at, created_at, updated_at
             FROM project_registry WHERE id = ?1;",
            params![id],
            map_registry_row,
        )
        .optional()?;
    Ok(entry)
}

/// Fetches a registered project by canonical project directory path.
pub fn get_project_by_dir(
    conn: &Connection,
    project_dir: &str,
) -> AppResult<Option<ProjectRegistryEntry>> {
    let entry = conn
        .query_row(
            "SELECT id, name, project_dir, width, height, fps_num, fps_den,
                    duration_us, preview_thumb_path, last_opened_at, created_at, updated_at
             FROM project_registry WHERE project_dir = ?1;",
            params![project_dir],
            map_registry_row,
        )
        .optional()?;
    Ok(entry)
}

/// Updates `last_opened_at` and `updated_at` for a registered project.
pub fn touch_project_last_opened(conn: &Connection, id: &str, opened_at: &str) -> AppResult<()> {
    let affected = conn.execute(
        "UPDATE project_registry
         SET last_opened_at = ?2, updated_at = ?2
         WHERE id = ?1;",
        params![id, opened_at],
    )?;
    if affected == 0 {
        return Err(AppError::NotFound(format!(
            "Project registry entry '{id}' not found"
        )));
    }
    Ok(())
}

/// Updates cached summary metadata (name, duration, thumbnail) in `project_registry`.
pub fn update_project_summary(
    conn: &Connection,
    id: &str,
    name: &str,
    duration_us: Microseconds,
    preview_thumb_path: Option<&str>,
) -> AppResult<()> {
    let now = Utc::now().to_rfc3339();
    let affected = conn.execute(
        "UPDATE project_registry
         SET name = ?2, duration_us = ?3, preview_thumb_path = ?4, updated_at = ?5
         WHERE id = ?1;",
        params![id, name, duration_us, preview_thumb_path, now],
    )?;
    if affected == 0 {
        return Err(AppError::NotFound(format!(
            "Project registry entry '{id}' not found"
        )));
    }
    Ok(())
}

/// Removes a project entry from `project_registry`.
pub fn delete_project_registry(conn: &Connection, id: &str) -> AppResult<bool> {
    let affected = conn.execute("DELETE FROM project_registry WHERE id = ?1;", params![id])?;
    Ok(affected > 0)
}

/// Persists a JSON-encoded setting value in `app_settings`.
pub fn set_app_setting(conn: &Connection, key: &str, value_json: &str) -> AppResult<()> {
    if key.trim().is_empty() {
        return Err(AppError::Validation(
            "Setting key cannot be empty".to_string(),
        ));
    }
    // Validate JSON syntax before persisting.
    let _: serde_json::Value = serde_json::from_str(value_json)?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at;",
        params![key, value_json, now],
    )?;
    Ok(())
}

/// Retrieves a single setting by key from `app_settings`.
pub fn get_app_setting(conn: &Connection, key: &str) -> AppResult<Option<AppSetting>> {
    let setting = conn
        .query_row(
            "SELECT key, value_json, updated_at FROM app_settings WHERE key = ?1;",
            params![key],
            |row| {
                Ok(AppSetting {
                    key: row.get(0)?,
                    value_json: row.get(1)?,
                    updated_at: row.get(2)?,
                })
            },
        )
        .optional()?;
    Ok(setting)
}

/// Lists all stored application settings ordered by key.
pub fn list_app_settings(conn: &Connection) -> AppResult<Vec<AppSetting>> {
    let mut stmt =
        conn.prepare("SELECT key, value_json, updated_at FROM app_settings ORDER BY key ASC;")?;
    let rows = stmt.query_map([], |row| {
        Ok(AppSetting {
            key: row.get(0)?,
            value_json: row.get(1)?,
            updated_at: row.get(2)?,
        })
    })?;
    let mut settings = Vec::new();
    for row in rows {
        settings.push(row?);
    }
    Ok(settings)
}

/// Deletes an application setting by key.
pub fn delete_app_setting(conn: &Connection, key: &str) -> AppResult<bool> {
    let affected = conn.execute("DELETE FROM app_settings WHERE key = ?1;", params![key])?;
    Ok(affected > 0)
}
