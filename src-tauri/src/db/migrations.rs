use std::path::Path;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};

use super::connection::{create_online_backup, run_immediate_tx};
use crate::error::{AppError, AppResult};

/// A forward-only embedded SQLite migration script.
#[derive(Debug, Clone, Copy)]
pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

/// Global `app.db` embedded migrations.
pub const GLOBAL_MIGRATIONS: &[Migration] = &[Migration {
    version: 1,
    name: "0001_global_init",
    sql: include_str!("../../migrations/global/0001_global_init.sql"),
}];

/// Per-project `project.db` embedded migrations.
pub const PROJECT_MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_project_init",
        sql: include_str!("../../migrations/project/0001_project_init.sql"),
    },
    Migration {
        version: 2,
        name: "0002_media_content_hash_index",
        sql: include_str!("../../migrations/project/0002_media_content_hash_index.sql"),
    },
    Migration {
        version: 3,
        name: "0003_ranking_clips_indexes",
        sql: include_str!("../../migrations/project/0003_ranking_clips_indexes.sql"),
    },
];

const CREATE_SCHEMA_MIGRATIONS_SQL: &str = "
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
);
";

/// Returns the highest applied schema version, or `0` for an uninitialized database.
pub fn current_schema_version(conn: &Connection) -> AppResult<i64> {
    conn.execute_batch(CREATE_SCHEMA_MIGRATIONS_SQL)?;
    let version: Option<i64> = conn
        .query_row("SELECT MAX(version) FROM schema_migrations;", [], |row| {
            row.get(0)
        })
        .optional()?
        .flatten();
    Ok(version.unwrap_or(0))
}

/// Applies all pending migrations sequentially inside `BEGIN IMMEDIATE` transactions.
///
/// - Rejects databases whose recorded version is newer than the highest embedded version.
/// - Creates an automatic pre-migration online backup in `backup_dir` when upgrading an
///   already-initialized database (`current_version > 0`).
pub fn apply_migrations(
    conn: &mut Connection,
    migrations: &[Migration],
    backup_dir: Option<&Path>,
) -> AppResult<i64> {
    let latest_supported = migrations.iter().map(|m| m.version).max().unwrap_or(0);
    let current = current_schema_version(conn)?;

    if current > latest_supported {
        return Err(AppError::UnsupportedSchemaVersion {
            found: current,
            supported: latest_supported,
        });
    }

    let pending: Vec<&Migration> = migrations.iter().filter(|m| m.version > current).collect();

    if pending.is_empty() {
        return Ok(current);
    }

    if current > 0
        && let Some(dir) = backup_dir
    {
        let timestamp = Utc::now().format("%Y%m%d-%H%M%S");
        let backup_path = dir.join(format!("pre-migration-v{current}-{timestamp}.db"));
        create_online_backup(conn, &backup_path)?;
    }

    let mut applied_version = current;
    for migration in pending {
        let now = Utc::now().to_rfc3339();
        run_immediate_tx(conn, |tx| {
            tx.execute_batch(migration.sql).map_err(|err| {
                AppError::DbMigrationFailed(format!(
                    "Migration {} ({}) failed: {err}",
                    migration.version, migration.name
                ))
            })?;
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3);",
                params![migration.version, migration.name, now],
            )
            .map_err(|err| {
                AppError::DbMigrationFailed(format!(
                    "Failed recording migration {} ({}): {err}",
                    migration.version, migration.name
                ))
            })?;
            Ok(())
        })?;
        applied_version = migration.version;
    }

    Ok(applied_version)
}
