use std::fmt::Write as _;
use std::fs::File;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tokio_util::sync::CancellationToken;

use crate::error::{AppError, AppResult};

/// Fixed 64 KiB streaming read buffer so hashing multi-gigabyte media files
/// uses constant memory and never buffers files into RAM.
pub const SHA256_CHUNK_SIZE_BYTES: usize = 64 * 1024;

/// Computes the definitive full-file SHA-256 hex digest synchronously in 64 KiB chunks.
/// Checks optional `CancellationToken` between chunks so long hashes can abort cleanly.
pub fn compute_file_sha256_blocking(
    path: &Path,
    cancel: Option<&CancellationToken>,
) -> AppResult<String> {
    if path.as_os_str().is_empty() {
        return Err(AppError::InvalidPath(
            "Cannot hash an empty file path.".to_string(),
        ));
    }

    let mut file = File::open(path).map_err(|err| match err.kind() {
        ErrorKind::NotFound => AppError::FileNotFound(format!(
            "File '{}' was not found while computing SHA-256.",
            path.display()
        )),
        ErrorKind::PermissionDenied => AppError::PermissionDenied(format!(
            "Permission denied reading '{}' while computing SHA-256.",
            path.display()
        )),
        _ => AppError::Io(format!(
            "Failed opening '{}' for SHA-256 hashing: {err}",
            path.display()
        )),
    })?;

    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; SHA256_CHUNK_SIZE_BYTES];

    loop {
        if cancel.is_some_and(CancellationToken::is_cancelled) {
            return Err(AppError::ImportCancelled(
                "SHA-256 hashing was cancelled.".to_string(),
            ));
        }

        let bytes_read = file.read(&mut buffer).map_err(|err| {
            AppError::Io(format!(
                "Failed reading '{}' while computing SHA-256: {err}",
                path.display()
            ))
        })?;

        if bytes_read == 0 {
            break;
        }

        hasher.update(&buffer[..bytes_read]);
    }

    let digest = hasher.finalize();
    Ok(encode_hex_lower(&digest))
}

/// Computes the definitive full-file SHA-256 hex digest off the Tokio async reactor
/// via `tokio::task::spawn_blocking`.
pub async fn compute_file_sha256(
    path: PathBuf,
    cancel: Option<CancellationToken>,
) -> AppResult<String> {
    tokio::task::spawn_blocking(move || compute_file_sha256_blocking(&path, cancel.as_ref()))
        .await
        .map_err(AppError::from)?
}

fn encode_hex_lower(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}
