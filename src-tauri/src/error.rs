use rusqlite::ErrorCode;
use serde::Serialize;
use thiserror::Error;

/// Unified application error type serialized deterministically across Tauri IPC.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("Validation failed: {0}")]
    Validation(String),

    #[error("Record not found: {0}")]
    NotFound(String),

    #[error("Failed to open SQLite database: {0}")]
    DbOpenFailed(String),

    #[error("SQLite database connection is closed")]
    DbClosed,

    #[error("SQLite database is busy or locked: {0}")]
    DbBusy(String),

    #[error("SQLite constraint violation: {0}")]
    DbConstraintViolation(String),

    #[error("Media asset is currently referenced and cannot be deleted: {0}")]
    AssetInUse(String),

    #[error("SQLite database appears corrupt or invalid: {0}")]
    DbCorrupt(String),

    #[error("Database schema version {found} is newer than supported version {supported}")]
    UnsupportedSchemaVersion { found: i64, supported: i64 },

    #[error("SQLite migration failed: {0}")]
    DbMigrationFailed(String),

    #[error("SQLite query failed: {0}")]
    DbQueryFailed(String),

    #[error("Database backup or restore failed: {0}")]
    BackupFailed(String),

    #[error("Filesystem I/O error: {0}")]
    Io(String),

    #[error("Serialization error: {0}")]
    Serialization(String),

    #[error("Internal concurrency error: {0}")]
    Concurrency(String),
}

/// Wire format exposed across IPC (`docs/CODING_STANDARDS.md` §3.1).
#[derive(Debug, Clone, Serialize)]
pub struct AppErrorPayload {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    pub retryable: bool,
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidPath(_) => "INVALID_PATH",
            Self::Validation(_) => "VALIDATION_ERROR",
            Self::NotFound(_) => "NOT_FOUND",
            Self::DbOpenFailed(_) => "DB_OPEN_FAILED",
            Self::DbClosed => "DB_CLOSED",
            Self::DbBusy(_) => "DB_BUSY",
            Self::DbConstraintViolation(_) => "DB_CONSTRAINT_VIOLATION",
            Self::AssetInUse(_) => "ASSET_IN_USE",
            Self::DbCorrupt(_) => "DB_CORRUPT",
            Self::UnsupportedSchemaVersion { .. } => "UNSUPPORTED_SCHEMA_VERSION",
            Self::DbMigrationFailed(_) => "DB_MIGRATION_FAILED",
            Self::DbQueryFailed(_) => "DB_QUERY_FAILED",
            Self::BackupFailed(_) => "BACKUP_FAILED",
            Self::Io(_) => "IO_ERROR",
            Self::Serialization(_) => "SERIALIZATION_ERROR",
            Self::Concurrency(_) => "CONCURRENCY_ERROR",
        }
    }

    pub fn is_retryable(&self) -> bool {
        matches!(self, Self::DbBusy(_))
    }

    pub fn to_payload(&self) -> AppErrorPayload {
        AppErrorPayload {
            code: self.code(),
            message: self.to_string(),
            details: None,
            retryable: self.is_retryable(),
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        self.to_payload().serialize(serializer)
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(err: serde_json::Error) -> Self {
        Self::Serialization(err.to_string())
    }
}

impl From<tokio::task::JoinError> for AppError {
    fn from(err: tokio::task::JoinError) -> Self {
        Self::Concurrency(err.to_string())
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        match &err {
            rusqlite::Error::QueryReturnedNoRows => {
                Self::NotFound("Requested database record was not found".to_string())
            }
            rusqlite::Error::SqliteFailure(sqlite_err, msg) => {
                let detail = msg.clone().unwrap_or_else(|| sqlite_err.to_string());
                match sqlite_err.code {
                    ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => Self::DbBusy(detail),
                    ErrorCode::ConstraintViolation => Self::DbConstraintViolation(detail),
                    ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase => Self::DbCorrupt(detail),
                    ErrorCode::CannotOpen => Self::DbOpenFailed(detail),
                    _ => Self::DbQueryFailed(detail),
                }
            }
            rusqlite::Error::InvalidPath(p) => {
                Self::InvalidPath(format!("Invalid SQLite path: {}", p.display()))
            }
            other => Self::DbQueryFailed(other.to_string()),
        }
    }
}

pub type AppResult<T> = Result<T, AppError>;
