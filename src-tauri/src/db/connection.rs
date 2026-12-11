use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::backup::Backup;
use rusqlite::{Connection, OpenFlags, Transaction, TransactionBehavior};

use crate::error::{AppError, AppResult};

/// Default busy timeout (ms) applied to every SenZ Studio SQLite connection.
pub const DEFAULT_BUSY_TIMEOUT_MS: u64 = 5_000;

/// Opens a SQLite database at `db_path`, validates the path, creates parent directories
/// if necessary, applies required PRAGMAs (`foreign_keys`, `WAL`, `NORMAL`, `busy_timeout`),
/// and verifies database integrity.
pub fn open_configured_connection(db_path: &Path) -> AppResult<Connection> {
    validate_db_file_path(db_path)?;

    if let Some(parent) = db_path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|err| {
            AppError::DbOpenFailed(format!(
                "Unable to create parent directory {}: {err}",
                parent.display()
            ))
        })?;
    }

    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
        | OpenFlags::SQLITE_OPEN_CREATE
        | OpenFlags::SQLITE_OPEN_NO_MUTEX;

    let conn = Connection::open_with_flags(db_path, flags).map_err(|err| {
        AppError::DbOpenFailed(format!(
            "Failed to open SQLite database at {}: {err}",
            db_path.display()
        ))
    })?;

    configure_connection(&conn)?;
    verify_integrity(&conn)?;

    Ok(conn)
}

/// Validates that `db_path` is non-empty and not an existing directory.
pub fn validate_db_file_path(db_path: &Path) -> AppResult<()> {
    if db_path.as_os_str().is_empty() {
        return Err(AppError::InvalidPath(
            "Database path cannot be empty".to_string(),
        ));
    }
    if db_path.exists() && db_path.is_dir() {
        return Err(AppError::InvalidPath(format!(
            "Database path points to a directory instead of a file: {}",
            db_path.display()
        )));
    }
    Ok(())
}

/// Applies SenZ Studio's mandatory SQLite connection PRAGMAs.
pub fn configure_connection(conn: &Connection) -> AppResult<()> {
    conn.busy_timeout(Duration::from_millis(DEFAULT_BUSY_TIMEOUT_MS))?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA temp_store = MEMORY;",
    )?;

    let fk_enabled: i64 = conn.query_row("PRAGMA foreign_keys;", [], |row| row.get(0))?;
    if fk_enabled != 1 {
        return Err(AppError::DbOpenFailed(
            "SQLite failed to enable PRAGMA foreign_keys".to_string(),
        ));
    }

    Ok(())
}

/// Runs `PRAGMA integrity_check` and returns `AppError::DbCorrupt` if any issue is found.
pub fn verify_integrity(conn: &Connection) -> AppResult<()> {
    let result: String = conn
        .query_row("PRAGMA integrity_check(1);", [], |row| row.get(0))
        .map_err(|err| match AppError::from(err) {
            AppError::DbCorrupt(msg) => AppError::DbCorrupt(msg),
            other => AppError::DbCorrupt(other.to_string()),
        })?;

    if result.eq_ignore_ascii_case("ok") {
        Ok(())
    } else {
        Err(AppError::DbCorrupt(format!(
            "SQLite integrity check failed: {result}"
        )))
    }
}

/// Executes a closure inside an atomic `BEGIN IMMEDIATE` SQLite transaction.
/// Uncommitted transactions roll back automatically on error or early return.
pub fn run_immediate_tx<T, F>(conn: &mut Connection, operation: F) -> AppResult<T>
where
    F: FnOnce(&Transaction<'_>) -> AppResult<T>,
{
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let value = operation(&tx)?;
    tx.commit()?;
    Ok(value)
}

/// Runs `PRAGMA wal_checkpoint(TRUNCATE)` so WAL frames are merged cleanly on close.
pub fn checkpoint_wal_truncate(conn: &Connection) -> AppResult<()> {
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
    Ok(())
}

/// Creates an atomic, integrity-checked online SQLite backup at `dest_path` using
/// `rusqlite::backup::Backup` (safe while WAL mode is active).
pub fn create_online_backup(src_conn: &Connection, dest_path: &Path) -> AppResult<PathBuf> {
    validate_db_file_path(dest_path)?;

    if let Some(parent) = dest_path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent).map_err(|err| {
            AppError::BackupFailed(format!(
                "Unable to create backup directory {}: {err}",
                parent.display()
            ))
        })?;
    }

    let tmp_path = dest_path.with_extension("db.tmp");
    if tmp_path.exists() {
        let _ = fs::remove_file(&tmp_path);
    }

    let backup_result = (|| -> AppResult<()> {
        let mut dst_conn = Connection::open(&tmp_path).map_err(|err| {
            AppError::BackupFailed(format!("Failed to create backup file: {err}"))
        })?;

        {
            let backup = Backup::new(src_conn, &mut dst_conn).map_err(|err| {
                AppError::BackupFailed(format!("Failed to initialize SQLite backup: {err}"))
            })?;
            backup
                .run_to_completion(128, Duration::from_millis(5), None)
                .map_err(|err| {
                    AppError::BackupFailed(format!("SQLite online backup failed: {err}"))
                })?;
        }

        verify_integrity(&dst_conn).map_err(|err| {
            AppError::BackupFailed(format!("Backup integrity check failed: {err}"))
        })?;
        Ok(())
    })();

    if let Err(err) = backup_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    fs::rename(&tmp_path, dest_path).map_err(|err| {
        let _ = fs::remove_file(&tmp_path);
        AppError::BackupFailed(format!(
            "Failed to finalize backup {}: {err}",
            dest_path.display()
        ))
    })?;

    Ok(dest_path.to_path_buf())
}

/// Restores `target_conn` from an integrity-checked backup database file at `backup_path`.
pub fn restore_from_backup(backup_path: &Path, target_conn: &mut Connection) -> AppResult<()> {
    if !backup_path.is_file() {
        return Err(AppError::BackupFailed(format!(
            "Backup file does not exist or is not a file: {}",
            backup_path.display()
        )));
    }

    let src_conn = Connection::open_with_flags(backup_path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|err| {
            AppError::BackupFailed(format!(
                "Unable to open backup file {}: {err}",
                backup_path.display()
            ))
        })?;

    verify_integrity(&src_conn).map_err(|err| {
        AppError::BackupFailed(format!(
            "Refusing to restore corrupt backup {}: {err}",
            backup_path.display()
        ))
    })?;

    {
        let backup = Backup::new(&src_conn, target_conn).map_err(|err| {
            AppError::BackupFailed(format!("Failed to initialize SQLite restore: {err}"))
        })?;
        backup
            .run_to_completion(128, Duration::from_millis(5), None)
            .map_err(|err| AppError::BackupFailed(format!("SQLite restore failed: {err}")))?;
    }

    configure_connection(target_conn)?;
    verify_integrity(target_conn)?;
    Ok(())
}
