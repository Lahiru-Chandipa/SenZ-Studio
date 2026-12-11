use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;

use crate::error::{AppError, AppResult};

use super::ffprobe::{MediaMetadataService, ProbedMediaMetadata};
use super::format::{
    MediaFormat, MediaKind, SUPPORTED_AUDIO_EXTENSIONS, SUPPORTED_IMAGE_EXTENSIONS,
    SUPPORTED_VIDEO_EXTENSIONS, sanitize_display_name, validate_extension_and_signature,
};

/// Default maximum local media file size (4 GiB) to guard against malformed/extreme files.
pub const DEFAULT_MAX_LOCAL_FILE_SIZE_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const HEADER_READ_LEN: usize = 4096;

/// Configurable policy for local media file validation (injectable for deterministic tests).
#[derive(Debug, Clone, Copy)]
pub struct LocalImportPolicy {
    pub max_file_size_bytes: u64,
}

impl Default for LocalImportPolicy {
    fn default() -> Self {
        Self {
            max_file_size_bytes: DEFAULT_MAX_LOCAL_FILE_SIZE_BYTES,
        }
    }
}

/// Validated local media file descriptor produced by local import validation
/// and enriched with authoritative `ffprobe` stream metadata in Stage 2.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidatedLocalMedia {
    pub canonical_path: String,
    pub display_name: String,
    pub kind: MediaKind,
    pub format: MediaFormat,
    pub extension: String,
    pub file_size_bytes: i64,
    pub signature_verified: bool,
    pub metadata: Option<ProbedMediaMetadata>,
}

/// Structured per-file rejection detail returned when a selected file fails validation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RejectedLocalMedia {
    pub display_name: String,
    pub code: String,
    pub message: String,
}

/// Result of validating one or more local media paths.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalMediaBatchResult {
    pub accepted: Vec<ValidatedLocalMedia>,
    pub rejected: Vec<RejectedLocalMedia>,
}

/// Result of opening the native macOS file picker and validating selected files.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PickLocalMediaResult {
    pub cancelled: bool,
    pub accepted: Vec<ValidatedLocalMedia>,
    pub rejected: Vec<RejectedLocalMedia>,
}

/// Validates a single local media file:
/// - non-empty path & canonical filesystem resolution
/// - file existence, regular file check (no directories), readability
/// - non-empty file size & maximum size limit
/// - extension allowlist + actual magic-byte/header signature match
pub fn validate_local_media_file(
    path: &Path,
    policy: &LocalImportPolicy,
) -> AppResult<ValidatedLocalMedia> {
    if path.as_os_str().is_empty() {
        return Err(AppError::InvalidPath(
            "Selected file path cannot be empty.".to_string(),
        ));
    }

    let raw_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("selected-file");
    let display_name = sanitize_display_name(raw_name);

    let canonical = fs::canonicalize(path).map_err(|err| map_path_io_error(&display_name, err))?;

    let metadata = fs::metadata(&canonical).map_err(|err| map_path_io_error(&display_name, err))?;

    if !metadata.is_file() {
        return Err(AppError::InvalidPath(format!(
            "'{display_name}' is not a regular file."
        )));
    }

    let file_size = metadata.len();
    if file_size == 0 {
        return Err(AppError::InvalidMediaFile(format!(
            "'{display_name}' is empty (0 bytes) and cannot be imported."
        )));
    }
    if file_size > policy.max_file_size_bytes {
        return Err(AppError::FileTooLarge(format!(
            "'{display_name}' ({file_size} bytes) exceeds the maximum allowed size ({} bytes).",
            policy.max_file_size_bytes
        )));
    }

    let file_size_bytes = i64::try_from(file_size).map_err(|_| {
        AppError::FileTooLarge(format!(
            "'{display_name}' size exceeds supported integer bounds."
        ))
    })?;

    let extension = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .filter(|e| !e.is_empty())
        .ok_or_else(|| {
            AppError::UnsupportedMediaFormat(format!(
                "'{display_name}' has no file extension. Supported formats: MP4, MOV, MKV, WebM, PNG, JPG/JPEG, WebP, MP3, WAV, AAC, M4A, FLAC."
            ))
        })?;

    // Open read-only to confirm readability without ever mutating user files
    let mut file = File::open(&canonical).map_err(|err| map_path_io_error(&display_name, err))?;
    let mut header = vec![0_u8; HEADER_READ_LEN.min(file_size as usize)];
    let bytes_read = read_header_prefix(&mut file, &mut header)
        .map_err(|err| map_path_io_error(&display_name, err))?;
    header.truncate(bytes_read);

    let detected_format = validate_extension_and_signature(&extension, &header)?;

    let canonical_str = canonical.to_str().ok_or_else(|| {
        AppError::InvalidPath(format!(
            "File path for '{display_name}' contains non-UTF-8 characters."
        ))
    })?;

    Ok(ValidatedLocalMedia {
        canonical_path: canonical_str.to_string(),
        display_name,
        kind: detected_format.kind(),
        format: detected_format,
        extension,
        file_size_bytes,
        signature_verified: true,
        metadata: None,
    })
}

/// Validates a single local media file (Stage 1) and extracts authoritative `ffprobe`
/// metadata (Stage 2) off the UI and async reactor threads.
pub async fn probe_local_media_file(
    path: PathBuf,
    policy: LocalImportPolicy,
    metadata_service: &MediaMetadataService,
) -> AppResult<ValidatedLocalMedia> {
    let mut validated =
        tokio::task::spawn_blocking(move || validate_local_media_file(&path, &policy))
            .await
            .map_err(AppError::from)??;

    let probed = metadata_service
        .probe_file(
            Path::new(&validated.canonical_path),
            validated.kind,
            validated.file_size_bytes,
        )
        .await?;
    validated.metadata = Some(probed);
    Ok(validated)
}

/// Runs Stage 1 signature validation and Stage 2 `ffprobe` extraction across a batch of paths.
/// System-level `BinaryNotFound` errors propagate immediately; per-file probe failures are recorded in `rejected`.
pub async fn validate_and_probe_local_media_files(
    paths: Vec<PathBuf>,
    allowed_kinds: Option<Vec<MediaKind>>,
    policy: LocalImportPolicy,
    metadata_service: &MediaMetadataService,
) -> AppResult<LocalMediaBatchResult> {
    let initial = validate_local_media_files(paths, allowed_kinds, policy).await?;
    let mut accepted = Vec::with_capacity(initial.accepted.len());
    let mut rejected = initial.rejected;

    for mut item in initial.accepted {
        match metadata_service
            .probe_file(
                Path::new(&item.canonical_path),
                item.kind,
                item.file_size_bytes,
            )
            .await
        {
            Ok(probed) => {
                item.metadata = Some(probed);
                accepted.push(item);
            }
            Err(AppError::BinaryNotFound(msg)) => {
                return Err(AppError::BinaryNotFound(msg));
            }
            Err(err) => {
                rejected.push(RejectedLocalMedia {
                    display_name: item.display_name,
                    code: err.code().to_string(),
                    message: err.to_string(),
                });
            }
        }
    }

    Ok(LocalMediaBatchResult { accepted, rejected })
}

/// Validates a batch of local paths off the Tokio async reactor via `spawn_blocking`.
pub async fn validate_local_media_files(
    paths: Vec<PathBuf>,
    allowed_kinds: Option<Vec<MediaKind>>,
    policy: LocalImportPolicy,
) -> AppResult<LocalMediaBatchResult> {
    tokio::task::spawn_blocking(move || {
        let mut accepted = Vec::with_capacity(paths.len());
        let mut rejected = Vec::new();

        for path in paths {
            let fallback_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .map(sanitize_display_name)
                .unwrap_or_else(|| "selected-file".to_string());

            match validate_local_media_file(&path, &policy) {
                Ok(item) => {
                    if let Some(ref allowed) = allowed_kinds
                        && !allowed.contains(&item.kind)
                    {
                        rejected.push(RejectedLocalMedia {
                            display_name: item.display_name,
                            code: AppError::UnsupportedMediaFormat(String::new())
                                .code()
                                .to_string(),
                            message: format!(
                                "Media type '{}' is not allowed for this selection.",
                                item.kind.as_str()
                            ),
                        });
                    } else {
                        accepted.push(item);
                    }
                }
                Err(err) => {
                    rejected.push(RejectedLocalMedia {
                        display_name: fallback_name,
                        code: err.code().to_string(),
                        message: err.to_string(),
                    });
                }
            }
        }

        LocalMediaBatchResult { accepted, rejected }
    })
    .await
    .map_err(AppError::from)
}

/// Opens the native macOS `NSOpenPanel` via `tauri-plugin-dialog` asynchronously
/// and returns selected filesystem paths (`None` when the user cancels).
pub async fn pick_local_media_paths_dialog(
    app: &AppHandle,
    multiple: bool,
    allowed_kinds: Option<&[MediaKind]>,
    dialog_title: Option<&str>,
) -> AppResult<Option<Vec<PathBuf>>> {
    let extensions = extensions_for_kinds(allowed_kinds);
    let filter_label = filter_label_for_kinds(allowed_kinds);
    let title = dialog_title.unwrap_or(if multiple {
        "Select Media Files"
    } else {
        "Select Media File"
    });

    let mut builder = app
        .dialog()
        .file()
        .set_title(title)
        .add_filter(filter_label, &extensions);

    // Add individual category filters when multiple kinds are permitted
    if allowed_kinds.is_none() || allowed_kinds.is_some_and(|k| k.len() > 1) {
        if includes_kind(allowed_kinds, MediaKind::Video) {
            builder = builder.add_filter("Video Files", SUPPORTED_VIDEO_EXTENSIONS);
        }
        if includes_kind(allowed_kinds, MediaKind::Image) {
            builder = builder.add_filter("Image Files", SUPPORTED_IMAGE_EXTENSIONS);
        }
        if includes_kind(allowed_kinds, MediaKind::Audio) {
            builder = builder.add_filter("Audio Files", SUPPORTED_AUDIO_EXTENSIONS);
        }
    }

    let (tx, rx) = oneshot::channel::<Option<Vec<PathBuf>>>();

    if multiple {
        builder.pick_files(move |picked| {
            let paths = picked.map(|files| {
                files
                    .into_iter()
                    .filter_map(|fp| fp.into_path().ok())
                    .collect()
            });
            let _ = tx.send(paths);
        });
    } else {
        builder.pick_file(move |picked| {
            let paths = picked.and_then(|fp| fp.into_path().ok()).map(|p| vec![p]);
            let _ = tx.send(paths);
        });
    }

    let selected = rx.await.map_err(|_| {
        AppError::Concurrency("Native file picker channel closed unexpectedly.".to_string())
    })?;

    Ok(selected.filter(|paths| !paths.is_empty()))
}

/// Opens the native macOS `NSOpenPanel` via `tauri-plugin-dialog` asynchronously,
/// validates every user-selected file's signature (Stage 1), and extracts authoritative
/// `ffprobe` metadata (Stage 2) off the UI thread.
pub async fn pick_and_validate_local_media(
    app: &AppHandle,
    multiple: bool,
    allowed_kinds: Option<Vec<MediaKind>>,
    policy: LocalImportPolicy,
    metadata_service: &MediaMetadataService,
) -> AppResult<PickLocalMediaResult> {
    let Some(paths) =
        pick_local_media_paths_dialog(app, multiple, allowed_kinds.as_deref(), None).await?
    else {
        return Ok(PickLocalMediaResult {
            cancelled: true,
            accepted: Vec::new(),
            rejected: Vec::new(),
        });
    };

    let batch =
        validate_and_probe_local_media_files(paths, allowed_kinds, policy, metadata_service)
            .await?;
    Ok(PickLocalMediaResult {
        cancelled: false,
        accepted: batch.accepted,
        rejected: batch.rejected,
    })
}

fn read_header_prefix(file: &mut File, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut total = 0;
    while total < buf.len() {
        let n = file.read(&mut buf[total..])?;
        if n == 0 {
            break;
        }
        total += n;
    }
    Ok(total)
}

fn map_path_io_error(display_name: &str, err: std::io::Error) -> AppError {
    match err.kind() {
        ErrorKind::NotFound => {
            AppError::FileNotFound(format!("'{display_name}' could not be found on disk."))
        }
        ErrorKind::PermissionDenied => {
            AppError::PermissionDenied(format!("Permission denied when reading '{display_name}'."))
        }
        _ => AppError::Io(format!("Unable to read '{display_name}': {err}")),
    }
}

fn includes_kind(allowed: Option<&[MediaKind]>, kind: MediaKind) -> bool {
    match allowed {
        None => true,
        Some(list) => list.contains(&kind),
    }
}

fn extensions_for_kinds(allowed: Option<&[MediaKind]>) -> Vec<&'static str> {
    let mut exts = Vec::new();
    if includes_kind(allowed, MediaKind::Video) {
        exts.extend_from_slice(SUPPORTED_VIDEO_EXTENSIONS);
    }
    if includes_kind(allowed, MediaKind::Image) {
        exts.extend_from_slice(SUPPORTED_IMAGE_EXTENSIONS);
    }
    if includes_kind(allowed, MediaKind::Audio) {
        exts.extend_from_slice(SUPPORTED_AUDIO_EXTENSIONS);
    }
    exts
}

fn filter_label_for_kinds(allowed: Option<&[MediaKind]>) -> &'static str {
    match allowed {
        None => "Supported Media (Video, Image, Audio)",
        Some([MediaKind::Video]) => "Video Files",
        Some([MediaKind::Image]) => "Image Files",
        Some([MediaKind::Audio]) => "Audio Files",
        Some(list)
            if list.contains(&MediaKind::Video)
                && list.contains(&MediaKind::Image)
                && !list.contains(&MediaKind::Audio) =>
        {
            "Video & Image Files"
        }
        Some(_) => "Supported Media",
    }
}
