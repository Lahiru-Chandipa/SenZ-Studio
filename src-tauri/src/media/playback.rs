use std::collections::HashMap;
use std::fs::OpenOptions as StdOpenOptions;
use std::io::{ErrorKind, Read, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use tauri::http::{Method, Request, Response, StatusCode, header};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use uuid::Uuid;

use crate::domain::project::MediaAsset;
use crate::error::{AppError, AppResult};

use super::format::{
    MediaFormat, MediaKind, NativePreviewSupport, sanitize_display_name,
    validate_extension_and_signature,
};
use super::local_import::LocalImportPolicy;

/// Custom Tauri URI scheme for secure, scoped local media playback.
pub const PLAYBACK_PROTOCOL_SCHEME: &str = "senzmedia";
pub const PLAYBACK_PROTOCOL_HOST: &str = "localhost";
pub const DEFAULT_ALLOWED_WEBVIEW_LABEL: &str = "main";
pub const DEFAULT_PROD_APP_ORIGIN: &str = "tauri://localhost";

/// Maximum bytes returned per HTTP `206 Partial Content` range response (2 MiB).
pub const MAX_RANGE_CHUNK_BYTES: u64 = 2 * 1024 * 1024;
/// Maximum image size served in a single non-Range `200 OK` response (32 MiB).
pub const MAX_IMAGE_FULL_RESPONSE_BYTES: u64 = 32 * 1024 * 1024;
/// Maximum audio/video size served in a single non-Range `200 OK` response (4 MiB).
/// Larger non-Range media `GET` requests are rejected cleanly with `413 Payload Too Large`
/// (`Accept-Ranges: bytes`) rather than returning an unsolicited `206` or buffering GBs into RAM.
pub const MAX_MEDIA_FULL_RESPONSE_BYTES: u64 = 4 * 1024 * 1024;

const GRANT_TOKEN_HEX_LEN: usize = 64;
const HEADER_READ_LEN: usize = 4096;
const DIAGNOSTIC_ERROR_HEADER: &str = "x-senz-media-error";
const EXPOSED_CORS_HEADERS: &str = "Content-Range, Content-Length, Accept-Ranges";

// macOS Darwin `<sys/fcntl.h>` constants (verified against macOS SDK & `libc::unix::bsd`).
#[cfg(target_os = "macos")]
const MACOS_O_NONBLOCK: i32 = 0x0004;
#[cfg(target_os = "macos")]
const MACOS_O_NOFOLLOW: i32 = 0x0100;

/// Derives the single trusted application WebView origin from Tauri build config.
/// Never accepts wildcard `*` or frontend-supplied origin strings.
pub fn derive_trusted_app_origin(dev_url: Option<&url::Url>, is_debug: bool) -> String {
    if is_debug
        && let Some(url) = dev_url
        && matches!(url.scheme(), "http" | "https")
        && let Some(host) = url.host_str()
        && (host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1")
    {
        return match url.port() {
            Some(port) => format!("{}://{host}:{port}", url.scheme()),
            None => format!("{}://{host}", url.scheme()),
        };
    }
    DEFAULT_PROD_APP_ORIGIN.to_string()
}

/// Authorization scope isolating persisted project media from temporary draft media.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum PlaybackScope {
    TemporaryDraft,
    Project { project_id: String },
}

/// Wire representation of a grant scope returned in playback descriptors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackScopeKind {
    TemporaryDraft,
    Project,
}

/// Status of a resolved playback descriptor returned to the frontend.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackSourceStatus {
    Ready,
    Missing,
    Replaced,
    UnsupportedPreview,
}

/// Typed playback descriptor returned by `resolve_media_playback_source`.
/// Never exposes raw filesystem paths inside the playable URL.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MediaPlaybackSource {
    pub status: PlaybackSourceStatus,
    pub url: Option<String>,
    pub grant_id: Option<String>,
    pub scope: PlaybackScopeKind,
    pub kind: MediaKind,
    pub format: MediaFormat,
    pub mime_type: String,
    pub file_size_bytes: u64,
    pub native_preview_support: NativePreviewSupport,
    pub unsupported_reason: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

/// Lightweight on-disk file identity snapshot captured directly from an opened file handle (`fstat`).
/// Used to detect moved, deleted, symlink-swapped, or in-place modified files before and after reads.
#[derive(Debug, Clone, PartialEq, Eq)]
struct FileIdentity {
    size_bytes: u64,
    modified: Option<SystemTime>,
    #[cfg(unix)]
    dev: u64,
    #[cfg(unix)]
    ino: u64,
    #[cfg(unix)]
    ctime: i64,
    #[cfg(unix)]
    ctime_nsec: i64,
}

impl FileIdentity {
    fn from_metadata(meta: &std::fs::Metadata) -> Self {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;

        Self {
            size_bytes: meta.len(),
            modified: meta.modified().ok(),
            #[cfg(unix)]
            dev: meta.dev(),
            #[cfg(unix)]
            ino: meta.ino(),
            #[cfg(unix)]
            ctime: meta.ctime(),
            #[cfg(unix)]
            ctime_nsec: meta.ctime_nsec(),
        }
    }
}

/// Immutable authorization grant stored exclusively in Rust memory.
#[derive(Debug, Clone)]
pub struct MediaPlaybackGrant {
    pub grant_id: String,
    pub scope: PlaybackScope,
    pub asset_id: Option<String>,
    pub canonical_path: PathBuf,
    pub format: MediaFormat,
    pub kind: MediaKind,
    pub mime_type: &'static str,
    identity: FileIdentity,
}

impl MediaPlaybackGrant {
    pub fn url(&self) -> String {
        format!(
            "{PLAYBACK_PROTOCOL_SCHEME}://{PLAYBACK_PROTOCOL_HOST}/{}",
            self.grant_id
        )
    }

    pub fn file_size_bytes(&self) -> u64 {
        self.identity.size_bytes
    }

    pub fn to_playback_source(&self) -> MediaPlaybackSource {
        let support = self.format.native_preview_support();
        let unsupported_reason = self.format.native_preview_note().map(str::to_string);
        let scope = match self.scope {
            PlaybackScope::TemporaryDraft => PlaybackScopeKind::TemporaryDraft,
            PlaybackScope::Project { .. } => PlaybackScopeKind::Project,
        };

        if support == NativePreviewSupport::Unsupported {
            return MediaPlaybackSource {
                status: PlaybackSourceStatus::UnsupportedPreview,
                url: None,
                grant_id: None,
                scope,
                kind: self.kind,
                format: self.format,
                mime_type: self.mime_type.to_string(),
                file_size_bytes: self.identity.size_bytes,
                native_preview_support: support,
                unsupported_reason,
                error_code: Some("PREVIEW_FORMAT_UNSUPPORTED".to_string()),
                error_message: self.format.native_preview_note().map(str::to_string),
            };
        }

        MediaPlaybackSource {
            status: PlaybackSourceStatus::Ready,
            url: Some(self.url()),
            grant_id: Some(self.grant_id.clone()),
            scope,
            kind: self.kind,
            format: self.format,
            mime_type: self.mime_type.to_string(),
            file_size_bytes: self.identity.size_bytes,
            native_preview_support: support,
            unsupported_reason,
            error_code: None,
            error_message: None,
        }
    }
}

/// Parsed HTTP `Range: bytes=...` selection bounded for streaming.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResolvedByteRange {
    pub start: u64,
    pub end: u64,
    pub total_size: u64,
}

impl ResolvedByteRange {
    pub const fn len(self) -> u64 {
        self.end - self.start + 1
    }

    pub const fn is_empty(self) -> bool {
        self.len() == 0
    }
}

/// Errors produced when parsing an HTTP `Range` header.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeParseError {
    /// Syntax error, unsupported unit, or unsupported multi-range list -> `400 Bad Request`.
    BadSyntax,
    /// Syntactically valid range that cannot be satisfied for the file size -> `416`.
    Unsatisfiable,
}

/// Parses a single HTTP `Range` header (`bytes=start-end`, `bytes=start-`, `bytes=-suffix`)
/// with case-insensitive range unit (`bytes` per RFC 9110 §14.1.1) and clamps the returned
/// slice length to `max_chunk_bytes` so memory stays strictly bounded.
pub fn parse_http_byte_range(
    raw_header: &str,
    file_size: u64,
    max_chunk_bytes: u64,
) -> Result<ResolvedByteRange, RangeParseError> {
    let trimmed = raw_header.trim();
    let (unit, raw_spec) = trimmed.split_once('=').ok_or(RangeParseError::BadSyntax)?;
    if !unit.trim().eq_ignore_ascii_case("bytes") {
        return Err(RangeParseError::BadSyntax);
    }

    let spec = raw_spec.trim();
    if spec.is_empty() || spec.contains(',') {
        return Err(RangeParseError::BadSyntax);
    }

    let (start_str, end_str) = spec.split_once('-').ok_or(RangeParseError::BadSyntax)?;
    let start_str = start_str.trim();
    let end_str = end_str.trim();

    if start_str.is_empty() && end_str.is_empty() {
        return Err(RangeParseError::BadSyntax);
    }

    if file_size == 0 {
        return Err(RangeParseError::Unsatisfiable);
    }

    let chunk_cap = max_chunk_bytes.max(1);
    let last_byte = file_size - 1;

    if start_str.is_empty() {
        // Suffix byte range: `bytes=-N`
        let suffix_len: u64 = end_str.parse().map_err(|_| RangeParseError::BadSyntax)?;
        if suffix_len == 0 {
            return Err(RangeParseError::Unsatisfiable);
        }
        let clamped_suffix = suffix_len.min(file_size).min(chunk_cap);
        let start = file_size - clamped_suffix;
        return Ok(ResolvedByteRange {
            start,
            end: last_byte,
            total_size: file_size,
        });
    }

    let start: u64 = start_str.parse().map_err(|_| RangeParseError::BadSyntax)?;
    if start >= file_size {
        return Err(RangeParseError::Unsatisfiable);
    }

    let requested_end = if end_str.is_empty() {
        last_byte
    } else {
        let parsed_end: u64 = end_str.parse().map_err(|_| RangeParseError::BadSyntax)?;
        if parsed_end < start {
            return Err(RangeParseError::Unsatisfiable);
        }
        parsed_end.min(last_byte)
    };

    let bounded_end = requested_end.min(start.saturating_add(chunk_cap - 1));
    Ok(ResolvedByteRange {
        start,
        end: bounded_end,
        total_size: file_size,
    })
}

/// Generates a cryptographically unpredictable 64-hex-char opaque grant token
/// backed by OS CSPRNG (`Uuid::new_v4` uses `getrandom`).
fn generate_opaque_grant_id() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

/// Strictly validates and extracts `<grant_id>` from `senzmedia://localhost/<64-hex>`.
/// Rejects missing/unexpected schemes, missing/unexpected hosts, ports, queries, and path traversal.
pub fn extract_validated_grant_id(uri: &tauri::http::Uri) -> Option<&str> {
    if !uri
        .scheme_str()
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case(PLAYBACK_PROTOCOL_SCHEME))
    {
        return None;
    }

    if !uri
        .host()
        .is_some_and(|host| host.eq_ignore_ascii_case(PLAYBACK_PROTOCOL_HOST))
    {
        return None;
    }

    if uri.port().is_some() || uri.query().is_some() {
        return None;
    }

    let path = uri.path();
    let token = path.strip_prefix('/')?;
    if token.len() != GRANT_TOKEN_HEX_LEN {
        return None;
    }
    if !token
        .bytes()
        .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    {
        return None;
    }

    Some(token)
}

#[derive(Default)]
struct RegistryState {
    active_project_id: Option<String>,
    grants: HashMap<String, MediaPlaybackGrant>,
    by_project_asset: HashMap<(String, String), String>,
    by_draft_path: HashMap<PathBuf, String>,
}

/// Thread-safe, default-deny registry of authorized local media playback grants.
///
/// Security invariants:
/// - Grants are issued exclusively by Rust after single-handle canonicalization, safe open
///   (`O_NOFOLLOW | O_NONBLOCK`), `fstat`, and file-signature validation.
/// - Every protocol request checks the main webview label, exact trusted app `Origin` (when
///   present; absent `Origin` is deliberately permitted for native `WKWebView`/`AVFoundation`
///   media loads that omit `Origin`), grant authorization before and after async disk I/O,
///   and file identity (`fstat`) both before and after reading bytes.
/// - Opening/creating a project revokes stale `TemporaryDraft` grants and prior project grants;
///   closing a project revokes project grants immediately before database shutdown/checkpointing;
///   relinking revokes and replaces the asset's grant without silently discarding errors.
#[derive(Clone)]
pub struct MediaPlaybackRegistry {
    state: Arc<RwLock<RegistryState>>,
    allowed_origin: Arc<str>,
    allowed_webview_label: Arc<str>,
    max_range_chunk_bytes: u64,
    max_image_full_response_bytes: u64,
    max_media_full_response_bytes: u64,
}

impl Default for MediaPlaybackRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl MediaPlaybackRegistry {
    pub fn new() -> Self {
        Self::with_origin(DEFAULT_PROD_APP_ORIGIN)
    }

    pub fn with_origin(allowed_origin: impl Into<String>) -> Self {
        Self {
            state: Arc::new(RwLock::new(RegistryState::default())),
            allowed_origin: Arc::from(allowed_origin.into()),
            allowed_webview_label: Arc::from(DEFAULT_ALLOWED_WEBVIEW_LABEL),
            max_range_chunk_bytes: MAX_RANGE_CHUNK_BYTES,
            max_image_full_response_bytes: MAX_IMAGE_FULL_RESPONSE_BYTES,
            max_media_full_response_bytes: MAX_MEDIA_FULL_RESPONSE_BYTES,
        }
    }

    /// Creates a registry with custom origin and streaming byte caps (used by unit/integration tests).
    pub fn with_test_config(
        allowed_origin: impl Into<String>,
        max_range_chunk_bytes: u64,
        max_image_full_response_bytes: u64,
        max_media_full_response_bytes: u64,
    ) -> Self {
        Self {
            state: Arc::new(RwLock::new(RegistryState::default())),
            allowed_origin: Arc::from(allowed_origin.into()),
            allowed_webview_label: Arc::from(DEFAULT_ALLOWED_WEBVIEW_LABEL),
            max_range_chunk_bytes: max_range_chunk_bytes.max(1),
            max_image_full_response_bytes: max_image_full_response_bytes.max(1),
            max_media_full_response_bytes: max_media_full_response_bytes.max(1),
        }
    }

    pub fn allowed_origin(&self) -> &str {
        &self.allowed_origin
    }

    pub fn allowed_webview_label(&self) -> &str {
        &self.allowed_webview_label
    }

    fn read_state(&self) -> AppResult<std::sync::RwLockReadGuard<'_, RegistryState>> {
        self.state
            .read()
            .map_err(|_| AppError::Concurrency("Playback registry read lock poisoned.".to_string()))
    }

    fn write_state(&self) -> AppResult<std::sync::RwLockWriteGuard<'_, RegistryState>> {
        self.state.write().map_err(|_| {
            AppError::Concurrency("Playback registry write lock poisoned.".to_string())
        })
    }

    /// Sets the active project ID and revokes grants from any different project.
    /// Optionally revokes temporary draft grants (always true during project transitions).
    pub fn activate_project(
        &self,
        project_id: &str,
        revoke_temporary_drafts: bool,
    ) -> AppResult<()> {
        let mut state = self.write_state()?;
        state.active_project_id = Some(project_id.to_string());

        let stale_ids: Vec<String> = state
            .grants
            .iter()
            .filter_map(|(id, grant)| match &grant.scope {
                PlaybackScope::Project {
                    project_id: owner_id,
                } if owner_id != project_id => Some(id.clone()),
                PlaybackScope::TemporaryDraft if revoke_temporary_drafts => Some(id.clone()),
                _ => None,
            })
            .collect();

        for id in stale_ids {
            remove_grant_locked(&mut state, &id);
        }

        Ok(())
    }

    /// Clears the active project and immediately revokes every persisted project grant.
    pub fn revoke_active_project(&self) -> AppResult<usize> {
        let mut state = self.write_state()?;
        state.active_project_id = None;

        let project_grant_ids: Vec<String> = state
            .grants
            .iter()
            .filter_map(|(id, grant)| match grant.scope {
                PlaybackScope::Project { .. } => Some(id.clone()),
                PlaybackScope::TemporaryDraft => None,
            })
            .collect();

        let count = project_grant_ids.len();
        for id in project_grant_ids {
            remove_grant_locked(&mut state, &id);
        }
        Ok(count)
    }

    /// Immediately revokes all grants belonging to a specific project ID.
    pub fn revoke_project(&self, project_id: &str) -> AppResult<usize> {
        let mut state = self.write_state()?;
        if state.active_project_id.as_deref() == Some(project_id) {
            state.active_project_id = None;
        }

        let matching_ids: Vec<String> = state
            .grants
            .iter()
            .filter_map(|(id, grant)| match &grant.scope {
                PlaybackScope::Project { project_id: owner } if owner == project_id => {
                    Some(id.clone())
                }
                _ => None,
            })
            .collect();

        let count = matching_ids.len();
        for id in matching_ids {
            remove_grant_locked(&mut state, &id);
        }
        Ok(count)
    }

    /// Immediately revokes all temporary project-less draft grants.
    pub fn revoke_temporary_drafts(&self) -> AppResult<usize> {
        let mut state = self.write_state()?;
        let draft_ids: Vec<String> = state
            .grants
            .iter()
            .filter_map(|(id, grant)| match grant.scope {
                PlaybackScope::TemporaryDraft => Some(id.clone()),
                PlaybackScope::Project { .. } => None,
            })
            .collect();

        let count = draft_ids.len();
        for id in draft_ids {
            remove_grant_locked(&mut state, &id);
        }
        Ok(count)
    }

    /// Immediately revokes all grants belonging to a specific project ID WITHOUT clearing
    /// `active_project_id`. Used when clearing Project Media inside an open active project
    /// so removed tokens are invalidated immediately while subsequent imports remain authorized.
    pub fn revoke_project_grants_only(&self, project_id: &str) -> AppResult<usize> {
        let mut state = self.write_state()?;
        let matching_ids: Vec<String> = state
            .grants
            .iter()
            .filter_map(|(id, grant)| match &grant.scope {
                PlaybackScope::Project { project_id: owner } if owner == project_id => {
                    Some(id.clone())
                }
                _ => None,
            })
            .collect();

        let count = matching_ids.len();
        for id in matching_ids {
            remove_grant_locked(&mut state, &id);
        }
        Ok(count)
    }

    /// Revokes any existing temporary project-less draft grant for a specific canonical path.
    /// Strictly reduces privileges: never opens files or issues grants.
    pub fn revoke_temporary_draft_path(&self, canonical_path: &str) -> AppResult<bool> {
        let trimmed = canonical_path.trim();
        if trimmed.is_empty() {
            return Ok(false);
        }
        let mut state = self.write_state()?;
        let lookup = PathBuf::from(trimmed);
        if let Some(grant_id) = state.by_draft_path.get(&lookup).cloned() {
            remove_grant_locked(&mut state, &grant_id);
            return Ok(true);
        }
        Ok(false)
    }

    /// Revokes any existing grant for a specific `(project_id, asset_id)` pair.
    pub fn revoke_project_asset(&self, project_id: &str, asset_id: &str) -> AppResult<bool> {
        let mut state = self.write_state()?;
        let key = (project_id.to_string(), asset_id.to_string());
        if let Some(grant_id) = state.by_project_asset.remove(&key) {
            state.grants.remove(&grant_id);
            return Ok(true);
        }
        Ok(false)
    }

    /// Verifies that every media source path submitted when promoting a temporary draft into a
    /// new project corresponds to an active, Finder-authorized `TemporaryDraft` grant.
    /// Rejects any unauthorized or arbitrary frontend-supplied path with `PermissionDenied`.
    pub fn verify_temporary_draft_paths(&self, paths: &[String]) -> AppResult<()> {
        let state = self.read_state()?;
        if state.active_project_id.is_some() {
            return Err(AppError::PermissionDenied(
                "Cannot promote temporary draft media while another project is active.".to_string(),
            ));
        }

        for raw_path in paths {
            let trimmed = raw_path.trim();
            if trimmed.is_empty() {
                return Err(AppError::InvalidPath(
                    "Draft media source path cannot be empty.".to_string(),
                ));
            }
            let lookup = PathBuf::from(trimmed);
            let Some(grant_id) = state.by_draft_path.get(&lookup) else {
                return Err(AppError::PermissionDenied(
                    "Draft media source was not authorized via native file selection.".to_string(),
                ));
            };
            if !state.grants.contains_key(grant_id) {
                return Err(AppError::PermissionDenied(
                    "Draft media authorization is no longer active.".to_string(),
                ));
            }
        }

        Ok(())
    }

    /// Returns the number of currently active grants (for diagnostics/tests).
    pub fn active_grant_count(&self) -> usize {
        self.state.read().map(|s| s.grants.len()).unwrap_or(0)
    }

    /// Returns the currently active project ID tracked by the registry.
    pub fn active_project_id(&self) -> Option<String> {
        self.state
            .read()
            .ok()
            .and_then(|s| s.active_project_id.clone())
    }

    /// Canonicalizes and signature-validates a local file from a single open file descriptor,
    /// then issues (or rotates) an opaque playback grant scoped to `TemporaryDraft`.
    ///
    /// Security rule: must ONLY be called with paths returned by the native Finder dialog
    /// (`NSOpenPanel`) in production IPC—never arbitrary frontend-provided path strings.
    pub async fn issue_temporary_draft_grant(
        &self,
        path: PathBuf,
        policy: LocalImportPolicy,
    ) -> AppResult<MediaPlaybackGrant> {
        // Fast check before disk I/O; re-checked authoritatively under write lock below.
        {
            let state = self.read_state()?;
            if state.active_project_id.is_some() {
                return Err(AppError::PermissionDenied(
                    "Cannot issue temporary draft playback grant while a project is active."
                        .to_string(),
                ));
            }
        }

        let (canonical_path, format, identity) =
            validate_and_capture_identity(path, policy).await?;

        let mut state = self.write_state()?;
        if state.active_project_id.is_some() {
            return Err(AppError::PermissionDenied(
                "Cannot issue temporary draft playback grant while a project is active."
                    .to_string(),
            ));
        }

        if let Some(existing_id) = state.by_draft_path.get(&canonical_path).cloned() {
            if let Some(existing) = state.grants.get(&existing_id)
                && existing.identity == identity
                && existing.format == format
            {
                return Ok(existing.clone());
            }
            remove_grant_locked(&mut state, &existing_id);
        }

        let grant = MediaPlaybackGrant {
            grant_id: generate_opaque_grant_id(),
            scope: PlaybackScope::TemporaryDraft,
            asset_id: None,
            canonical_path: canonical_path.clone(),
            format,
            kind: format.kind(),
            mime_type: format.mime_type(),
            identity,
        };

        state
            .by_draft_path
            .insert(canonical_path, grant.grant_id.clone());
        state.grants.insert(grant.grant_id.clone(), grant.clone());
        Ok(grant)
    }

    /// Canonicalizes and signature-validates a persisted project's `MediaAsset` file from a
    /// single open file descriptor, then issues (or rotates on relink/change) an opaque grant
    /// scoped to `project_id`.
    pub async fn issue_project_asset_grant(
        &self,
        project_id: &str,
        asset: &MediaAsset,
        policy: LocalImportPolicy,
    ) -> AppResult<MediaPlaybackGrant> {
        if asset.is_missing {
            return Err(AppError::FileNotFound(format!(
                "Media asset '{}' is marked missing on disk.",
                asset.display_name
            )));
        }

        let (canonical_path, format, identity) =
            validate_and_capture_identity(PathBuf::from(&asset.file_path), policy).await?;

        if format.kind().as_str() != asset.kind {
            return Err(AppError::InvalidMediaFile(format!(
                "Media asset '{}' expected kind '{}' but on-disk file is '{}'.",
                asset.display_name,
                asset.kind,
                format.kind().as_str()
            )));
        }

        let mut state = self.write_state()?;
        if state.active_project_id.as_deref() != Some(project_id) {
            return Err(AppError::PermissionDenied(format!(
                "Cannot issue playback grant for inactive project '{project_id}'."
            )));
        }

        let key = (project_id.to_string(), asset.id.clone());
        if let Some(existing_id) = state.by_project_asset.get(&key).cloned() {
            if let Some(existing) = state.grants.get(&existing_id)
                && existing.canonical_path == canonical_path
                && existing.identity == identity
                && existing.format == format
            {
                return Ok(existing.clone());
            }
            remove_grant_locked(&mut state, &existing_id);
        }

        let grant = MediaPlaybackGrant {
            grant_id: generate_opaque_grant_id(),
            scope: PlaybackScope::Project {
                project_id: project_id.to_string(),
            },
            asset_id: Some(asset.id.clone()),
            canonical_path,
            format,
            kind: format.kind(),
            mime_type: format.mime_type(),
            identity,
        };

        state.by_project_asset.insert(key, grant.grant_id.clone());
        state.grants.insert(grant.grant_id.clone(), grant.clone());
        Ok(grant)
    }

    /// Activates `project_id`, immediately revoking any prior project grants AND stale
    /// `TemporaryDraft` grants so old draft tokens can never reactivate after project close,
    /// then best-effort pre-registers all available project media assets.
    pub async fn sync_project_assets(
        &self,
        project_id: &str,
        assets: &[MediaAsset],
        policy: LocalImportPolicy,
    ) -> AppResult<()> {
        self.activate_project(project_id, true)?;
        for asset in assets {
            if asset.is_missing {
                continue;
            }
            if let Err(err) = self
                .issue_project_asset_grant(project_id, asset, policy)
                .await
            {
                log::warn!(
                    "Skipped playback grant for asset '{}' in project '{}': {}",
                    asset.id,
                    project_id,
                    err
                );
            }
        }
        Ok(())
    }

    /// Resolves a playback descriptor for an asset belonging to the active project.
    /// Verifies live on-disk existence, canonical path, file identity, and format allowlist.
    pub async fn resolve_project_asset_playback(
        &self,
        project_id: &str,
        asset: &MediaAsset,
        policy: LocalImportPolicy,
    ) -> AppResult<MediaPlaybackSource> {
        let fallback_format = format_hint_from_asset(asset);

        {
            let state = self.read_state()?;
            if state.active_project_id.as_deref() != Some(project_id) {
                return Err(AppError::PermissionDenied(
                    "Requested media asset does not belong to the active project.".to_string(),
                ));
            }
        }

        if asset.is_missing {
            let _ = self.revoke_project_asset(project_id, &asset.id);
            return Ok(missing_playback_source(
                PlaybackScopeKind::Project,
                fallback_format,
                asset.file_size_bytes.max(0) as u64,
                "FILE_NOT_FOUND",
                format!(
                    "'{}' is missing from disk. Relink the file to restore playback.",
                    asset.display_name
                ),
            ));
        }

        let existing_grant = {
            let state = self.read_state()?;
            state
                .by_project_asset
                .get(&(project_id.to_string(), asset.id.clone()))
                .and_then(|id| state.grants.get(id).cloned())
        };

        if let Some(grant) = existing_grant {
            match verify_live_grant_file(&grant).await {
                LiveFileCheck::Valid => return Ok(grant.to_playback_source()),
                LiveFileCheck::Missing => {
                    let _ = self.revoke_project_asset(project_id, &asset.id);
                    return Ok(missing_playback_source(
                        PlaybackScopeKind::Project,
                        grant.format,
                        grant.file_size_bytes(),
                        "FILE_NOT_FOUND",
                        format!(
                            "'{}' could not be found on disk. Relink the file to restore playback.",
                            asset.display_name
                        ),
                    ));
                }
                LiveFileCheck::Replaced => {
                    let _ = self.revoke_project_asset(project_id, &asset.id);
                    return Ok(replaced_playback_source(
                        PlaybackScopeKind::Project,
                        grant.format,
                        grant.file_size_bytes(),
                        format!(
                            "'{}' changed or was replaced on disk after import. Relink or re-import to verify integrity.",
                            asset.display_name
                        ),
                    ));
                }
            }
        }

        match self
            .issue_project_asset_grant(project_id, asset, policy)
            .await
        {
            Ok(grant) => {
                if asset.file_size_bytes > 0
                    && grant.file_size_bytes() != asset.file_size_bytes as u64
                {
                    let _ = self.revoke_project_asset(project_id, &asset.id);
                    return Ok(replaced_playback_source(
                        PlaybackScopeKind::Project,
                        grant.format,
                        grant.file_size_bytes(),
                        format!(
                            "'{}' file size changed on disk since import. Relink the file to verify integrity.",
                            asset.display_name
                        ),
                    ));
                }
                Ok(grant.to_playback_source())
            }
            Err(AppError::FileNotFound(msg)) => Ok(missing_playback_source(
                PlaybackScopeKind::Project,
                fallback_format,
                asset.file_size_bytes.max(0) as u64,
                "FILE_NOT_FOUND",
                msg,
            )),
            Err(err) => Err(err),
        }
    }

    /// Resolves a playback descriptor for a previously Finder-authorized temporary draft file.
    ///
    /// Security rule: NEVER issues a brand-new grant from an arbitrary frontend path!
    pub async fn resolve_temporary_draft_playback(
        &self,
        canonical_path: &str,
    ) -> AppResult<MediaPlaybackSource> {
        let lookup_path = PathBuf::from(canonical_path.trim());
        if lookup_path.as_os_str().is_empty() {
            return Err(AppError::InvalidPath(
                "Temporary media path cannot be empty.".to_string(),
            ));
        }

        let grant = {
            let state = self.read_state()?;
            if state.active_project_id.is_some() {
                return Err(AppError::PermissionDenied(
                    "Temporary draft playback is unavailable while a persisted project is open."
                        .to_string(),
                ));
            }
            let grant_id = state.by_draft_path.get(&lookup_path).ok_or_else(|| {
                AppError::PermissionDenied(
                    "Requested file has not been authorized in the current temporary draft session."
                        .to_string(),
                )
            })?;
            state.grants.get(grant_id).cloned().ok_or_else(|| {
                AppError::PermissionDenied(
                    "Temporary playback grant is no longer active.".to_string(),
                )
            })?
        };

        match verify_live_grant_file(&grant).await {
            LiveFileCheck::Valid => Ok(grant.to_playback_source()),
            LiveFileCheck::Missing => {
                self.revoke_grant_by_id(&grant.grant_id)?;
                Ok(missing_playback_source(
                    PlaybackScopeKind::TemporaryDraft,
                    grant.format,
                    grant.file_size_bytes(),
                    "FILE_NOT_FOUND",
                    "Selected temporary media file was moved or deleted from disk.".to_string(),
                ))
            }
            LiveFileCheck::Replaced => {
                self.revoke_grant_by_id(&grant.grant_id)?;
                Ok(replaced_playback_source(
                    PlaybackScopeKind::TemporaryDraft,
                    grant.format,
                    grant.file_size_bytes(),
                    "Selected temporary media file was modified or replaced on disk. Please re-select it via Browse Files.".to_string(),
                ))
            }
        }
    }

    /// Convenience entrypoint defaulting to the configured allowed webview label (`"main"`).
    pub async fn handle_protocol_request(&self, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
        self.handle_protocol_request_with_context(&self.allowed_webview_label, request)
            .await
    }

    /// Handles an incoming `senzmedia://localhost/<grant_id>` request asynchronously with
    /// explicit webview-label and `Origin` verification.
    ///
    /// Security & HTTP invariants:
    /// - Only the trusted main webview label is permitted (`403` otherwise, no CORS header).
    /// - Present `Origin` headers must match `self.allowed_origin` exactly (`403` otherwise, no
    ///   CORS header). Absent `Origin` headers are deliberately permitted because macOS
    ///   `WKWebView` / `AVFoundation` native `<video>`/`<img>`/`<audio>` loads without
    ///   `crossorigin` omit `Origin`, while the scheme is in-process only and token-gated.
    /// - Strict `GET`/`HEAD` method allowlist (`405` with `Allow: GET, HEAD`).
    /// - Strict `senzmedia://localhost/<64-hex>` URI validation (`400`).
    /// - Active grant + scope authorization before and after async I/O (`403`).
    /// - Safe read-only open (`O_NOFOLLOW | O_NONBLOCK`) + `fstat` identity check before and
    ///   after reading bytes (`404` `FILE_MISSING` / `FILE_REPLACED`).
    /// - RFC 9110 compliant responses: `HEAD` without `Range` always returns `200 OK` with full
    ///   `Content-Length` and empty body; non-Range `GET` never returns unsolicited `206`
    ///   (images <= 32 MiB and media <= 4 MiB return `200 OK`; larger non-Range `GET` returns
    ///   `413 Payload Too Large` with `Accept-Ranges: bytes`); `Range` requests return bounded
    ///   `206 Partial Content` (<= 2 MiB), `400`, or `416`.
    pub async fn handle_protocol_request_with_context(
        &self,
        webview_label: &str,
        request: Request<Vec<u8>>,
    ) -> Response<Vec<u8>> {
        if webview_label != self.allowed_webview_label.as_ref() {
            return plain_error_response(
                StatusCode::FORBIDDEN,
                "WEBVIEW_NOT_ALLOWED",
                "Media playback is restricted to the main application webview.",
                None,
            );
        }

        if let Some(raw_origin) = request.headers().get(header::ORIGIN) {
            let Ok(origin_str) = raw_origin.to_str() else {
                return plain_error_response(
                    StatusCode::FORBIDDEN,
                    "ORIGIN_NOT_ALLOWED",
                    "Invalid Origin header.",
                    None,
                );
            };
            if origin_str != self.allowed_origin.as_ref() {
                return plain_error_response(
                    StatusCode::FORBIDDEN,
                    "ORIGIN_NOT_ALLOWED",
                    "Origin is not permitted to access local media playback.",
                    None,
                );
            }
        }

        let cors_origin = Some(self.allowed_origin.as_ref());

        let method = request.method().clone();
        if method != Method::GET && method != Method::HEAD {
            return method_not_allowed_response(cors_origin);
        }

        let Some(grant_id) = extract_validated_grant_id(request.uri()) else {
            return plain_error_response(
                StatusCode::BAD_REQUEST,
                "INVALID_MEDIA_URI",
                "Invalid media playback URI.",
                cors_origin,
            );
        };
        let grant_id = grant_id.to_string();

        let grant = match self.authorize_grant(&grant_id) {
            Some(g) => g,
            None => {
                return plain_error_response(
                    StatusCode::FORBIDDEN,
                    "PLAYBACK_GRANT_DENIED",
                    "Media playback grant is unknown, revoked, or outside the active scope.",
                    cors_origin,
                );
            }
        };

        let raw_range = match request.headers().get(header::RANGE) {
            Some(val) => match val.to_str() {
                Ok(s) => Some(s.to_string()),
                Err(_) => {
                    return plain_error_response(
                        StatusCode::BAD_REQUEST,
                        "INVALID_RANGE_HEADER",
                        "Range header contains non-ASCII characters.",
                        cors_origin,
                    );
                }
            },
            None => None,
        };

        // Open read-only with O_NOFOLLOW | O_NONBLOCK and verify fstat identity off the UI thread.
        let mut file = match open_verified_grant_file(&grant).await {
            Ok(f) => f,
            Err(LiveFileFailure::Missing) => {
                let _ = self.revoke_grant_by_id(&grant_id);
                return plain_error_response(
                    StatusCode::NOT_FOUND,
                    "FILE_MISSING",
                    "Authorized media file is missing or inaccessible on disk.",
                    cors_origin,
                );
            }
            Err(LiveFileFailure::Replaced) => {
                let _ = self.revoke_grant_by_id(&grant_id);
                return plain_error_response(
                    StatusCode::NOT_FOUND,
                    "FILE_REPLACED",
                    "Authorized media file was modified or replaced on disk.",
                    cors_origin,
                );
            }
        };

        let file_size = grant.identity.size_bytes;

        let (status, range_opt, read_start, read_len) = if let Some(range_header) = raw_range {
            match parse_http_byte_range(&range_header, file_size, self.max_range_chunk_bytes) {
                Ok(resolved) => (
                    StatusCode::PARTIAL_CONTENT,
                    Some(resolved),
                    resolved.start,
                    resolved.len(),
                ),
                Err(RangeParseError::BadSyntax) => {
                    return plain_error_response(
                        StatusCode::BAD_REQUEST,
                        "INVALID_RANGE_HEADER",
                        "Malformed HTTP Range header.",
                        cors_origin,
                    );
                }
                Err(RangeParseError::Unsatisfiable) => {
                    return unsatisfiable_range_response(file_size, cors_origin);
                }
            }
        } else if method == Method::HEAD {
            // Non-Range HEAD ALWAYS returns 200 OK with full file Content-Length and empty body.
            (StatusCode::OK, None, 0, file_size)
        } else {
            let full_cap = match grant.kind {
                MediaKind::Image => self.max_image_full_response_bytes,
                MediaKind::Video | MediaKind::Audio => self.max_media_full_response_bytes,
            };
            if file_size > full_cap {
                let (code, msg) = match grant.kind {
                    MediaKind::Image => (
                        "IMAGE_TOO_LARGE",
                        "Image exceeds the maximum single-response size limit.",
                    ),
                    MediaKind::Video | MediaKind::Audio => (
                        "RANGE_REQUIRED",
                        "Full non-Range GET exceeds the bounded memory limit; send an HTTP Range request.",
                    ),
                };
                return payload_too_large_response(code, msg, cors_origin);
            }
            (StatusCode::OK, None, 0, file_size)
        };

        let body = if method == Method::HEAD {
            Vec::new()
        } else {
            if read_start > 0 && file.seek(SeekFrom::Start(read_start)).await.is_err() {
                return plain_error_response(
                    StatusCode::NOT_FOUND,
                    "FILE_READ_FAILED",
                    "Failed to seek media file.",
                    cors_origin,
                );
            }

            let mut buf = Vec::with_capacity(read_len as usize);
            let mut limited = file.take(read_len);
            if limited.read_to_end(&mut buf).await.is_err() {
                return plain_error_response(
                    StatusCode::NOT_FOUND,
                    "FILE_READ_FAILED",
                    "Failed to read media file.",
                    cors_origin,
                );
            }

            // Re-check fstat identity on the SAME open file handle after reading to detect
            // truncation or in-place modification (even same-length overwrites) during the read.
            let post_file = limited.into_inner();
            let post_identity_ok = match post_file.metadata().await {
                Ok(post_meta) => {
                    post_meta.is_file() && FileIdentity::from_metadata(&post_meta) == grant.identity
                }
                Err(_) => false,
            };
            if buf.len() as u64 != read_len || !post_identity_ok {
                let _ = self.revoke_grant_by_id(&grant_id);
                return plain_error_response(
                    StatusCode::NOT_FOUND,
                    "FILE_REPLACED",
                    "Media file changed on disk while streaming.",
                    cors_origin,
                );
            }
            buf
        };

        // Re-verify grant immediately before returning bytes so concurrent revocation
        // (close_project / reset_draft / relink) cannot be bypassed by an in-flight read.
        if !self.is_grant_still_authorized(&grant_id, &grant) {
            return plain_error_response(
                StatusCode::FORBIDDEN,
                "PLAYBACK_GRANT_REVOKED",
                "Media playback grant was revoked while processing request.",
                cors_origin,
            );
        }

        let mut builder = Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, grant.mime_type)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_LENGTH, read_len.to_string())
            .header(header::CACHE_CONTROL, "no-store")
            .header("x-content-type-options", "nosniff");

        builder = attach_cors_headers(builder, cors_origin);

        if let Some(resolved) = range_opt {
            builder = builder.header(
                header::CONTENT_RANGE,
                format!(
                    "bytes {}-{}/{}",
                    resolved.start, resolved.end, resolved.total_size
                ),
            );
        }

        builder.body(body).unwrap_or_else(|_| {
            plain_error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "RESPONSE_BUILD_FAILED",
                "Failed to build media response.",
                cors_origin,
            )
        })
    }

    fn authorize_grant(&self, grant_id: &str) -> Option<MediaPlaybackGrant> {
        let state = self.state.read().ok()?;
        let grant = state.grants.get(grant_id)?;
        if !scope_matches_active_project(&grant.scope, state.active_project_id.as_deref()) {
            return None;
        }
        Some(grant.clone())
    }

    fn is_grant_still_authorized(&self, grant_id: &str, expected: &MediaPlaybackGrant) -> bool {
        let Ok(state) = self.state.read() else {
            return false;
        };
        let Some(current) = state.grants.get(grant_id) else {
            return false;
        };
        scope_matches_active_project(&current.scope, state.active_project_id.as_deref())
            && current.canonical_path == expected.canonical_path
            && current.identity == expected.identity
    }

    fn revoke_grant_by_id(&self, grant_id: &str) -> AppResult<()> {
        let mut state = self.write_state()?;
        remove_grant_locked(&mut state, grant_id);
        Ok(())
    }
}

fn scope_matches_active_project(scope: &PlaybackScope, active_project_id: Option<&str>) -> bool {
    match scope {
        PlaybackScope::Project { project_id } => active_project_id == Some(project_id.as_str()),
        PlaybackScope::TemporaryDraft => active_project_id.is_none(),
    }
}

fn remove_grant_locked(state: &mut RegistryState, grant_id: &str) {
    if let Some(removed) = state.grants.remove(grant_id) {
        match removed.scope {
            PlaybackScope::Project { project_id } => {
                if let Some(asset_id) = removed.asset_id {
                    let key = (project_id, asset_id);
                    if state
                        .by_project_asset
                        .get(&key)
                        .is_some_and(|id| id == grant_id)
                    {
                        state.by_project_asset.remove(&key);
                    }
                }
            }
            PlaybackScope::TemporaryDraft => {
                if state
                    .by_draft_path
                    .get(&removed.canonical_path)
                    .is_some_and(|id| id == grant_id)
                {
                    state.by_draft_path.remove(&removed.canonical_path);
                }
            }
        }
    }
}

fn open_std_readonly_safe(path: &Path) -> std::io::Result<std::fs::File> {
    let mut opts = StdOpenOptions::new();
    opts.read(true);
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(MACOS_O_NOFOLLOW | MACOS_O_NONBLOCK);
    }
    opts.open(path)
}

async fn open_tokio_readonly_safe(path: &Path) -> std::io::Result<tokio::fs::File> {
    let mut opts = tokio::fs::OpenOptions::new();
    opts.read(true);
    #[cfg(target_os = "macos")]
    {
        opts.custom_flags(MACOS_O_NOFOLLOW | MACOS_O_NONBLOCK);
    }
    opts.open(path).await
}

fn read_header_prefix(file: &mut std::fs::File, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut total = 0;
    while total < buf.len() {
        match file.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => total += n,
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
    Ok(total)
}

/// Validates media extension + magic bytes AND captures `FileIdentity` from the **exact same
/// opened read-only file descriptor** (`O_NOFOLLOW | O_NONBLOCK` + `fstat`), eliminating the
/// TOCTOU gap between signature validation and identity snapshotting.
async fn validate_and_capture_identity(
    path: PathBuf,
    policy: LocalImportPolicy,
) -> AppResult<(PathBuf, MediaFormat, FileIdentity)> {
    tokio::task::spawn_blocking(move || -> AppResult<(PathBuf, MediaFormat, FileIdentity)> {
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

        let canonical =
            std::fs::canonicalize(&path).map_err(|err| map_io_err(&display_name, err))?;

        let extension = canonical
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .filter(|e| !e.is_empty())
            .ok_or_else(|| {
                AppError::UnsupportedMediaFormat(format!("'{display_name}' has no file extension."))
            })?;

        let mut file =
            open_std_readonly_safe(&canonical).map_err(|err| map_io_err(&display_name, err))?;

        let meta = file
            .metadata()
            .map_err(|err| map_io_err(&display_name, err))?;
        if !meta.is_file() {
            return Err(AppError::InvalidPath(format!(
                "'{display_name}' is not a regular file."
            )));
        }

        let file_size = meta.len();
        if file_size == 0 {
            return Err(AppError::InvalidMediaFile(format!(
                "'{display_name}' is empty (0 bytes) and cannot be played."
            )));
        }
        if file_size > policy.max_file_size_bytes {
            return Err(AppError::FileTooLarge(format!(
                "'{display_name}' ({file_size} bytes) exceeds the maximum allowed size ({} bytes).",
                policy.max_file_size_bytes
            )));
        }

        let identity = FileIdentity::from_metadata(&meta);

        let mut header = vec![0_u8; HEADER_READ_LEN.min(file_size as usize)];
        let bytes_read = read_header_prefix(&mut file, &mut header)
            .map_err(|err| map_io_err(&display_name, err))?;
        header.truncate(bytes_read);

        let detected_format = validate_extension_and_signature(&extension, &header)?;

        // Confirm file was not modified in-place while validating its header.
        let post_meta = file
            .metadata()
            .map_err(|err| map_io_err(&display_name, err))?;
        if !post_meta.is_file() || FileIdentity::from_metadata(&post_meta) != identity {
            return Err(AppError::InvalidMediaFile(format!(
                "'{display_name}' changed on disk while validating."
            )));
        }

        Ok((canonical, detected_format, identity))
    })
    .await?
}

fn map_io_err(display_name: &str, err: std::io::Error) -> AppError {
    match err.kind() {
        ErrorKind::NotFound => AppError::FileNotFound(format!("'{display_name}' was not found.")),
        ErrorKind::PermissionDenied => {
            AppError::PermissionDenied(format!("Permission denied while reading '{display_name}'."))
        }
        _ => AppError::Io(format!("Unable to access '{display_name}'.")),
    }
}

enum LiveFileCheck {
    Valid,
    Missing,
    Replaced,
}

enum LiveFileFailure {
    Missing,
    Replaced,
}

async fn verify_live_grant_file(grant: &MediaPlaybackGrant) -> LiveFileCheck {
    match open_verified_grant_file(grant).await {
        Ok(_) => LiveFileCheck::Valid,
        Err(LiveFileFailure::Missing) => LiveFileCheck::Missing,
        Err(LiveFileFailure::Replaced) => LiveFileCheck::Replaced,
    }
}

async fn open_verified_grant_file(
    grant: &MediaPlaybackGrant,
) -> Result<tokio::fs::File, LiveFileFailure> {
    let canonical = tokio::fs::canonicalize(&grant.canonical_path)
        .await
        .map_err(|_| LiveFileFailure::Missing)?;
    if canonical != grant.canonical_path {
        return Err(LiveFileFailure::Replaced);
    }

    let file = open_tokio_readonly_safe(&canonical)
        .await
        .map_err(|err| match err.kind() {
            ErrorKind::NotFound => LiveFileFailure::Missing,
            // ELOOP (symlink swap at open time) or non-regular target -> Replaced
            _ => LiveFileFailure::Replaced,
        })?;

    let meta = file
        .metadata()
        .await
        .map_err(|_| LiveFileFailure::Missing)?;
    if !meta.is_file() {
        return Err(LiveFileFailure::Replaced);
    }

    let live_identity = FileIdentity::from_metadata(&meta);
    if live_identity != grant.identity {
        return Err(LiveFileFailure::Replaced);
    }

    Ok(file)
}

fn format_hint_from_asset(asset: &MediaAsset) -> MediaFormat {
    if let Some(ext) = Path::new(&asset.file_path)
        .extension()
        .and_then(|e| e.to_str())
        && let Ok(fmt) = super::format::format_from_extension(ext)
    {
        return fmt;
    }

    match asset.kind.as_str() {
        "image" => MediaFormat::Png,
        "audio" => MediaFormat::Wav,
        _ => MediaFormat::Mp4,
    }
}

fn missing_playback_source(
    scope: PlaybackScopeKind,
    format: MediaFormat,
    file_size_bytes: u64,
    code: &str,
    message: String,
) -> MediaPlaybackSource {
    MediaPlaybackSource {
        status: PlaybackSourceStatus::Missing,
        url: None,
        grant_id: None,
        scope,
        kind: format.kind(),
        format,
        mime_type: format.mime_type().to_string(),
        file_size_bytes,
        native_preview_support: format.native_preview_support(),
        unsupported_reason: format.native_preview_note().map(str::to_string),
        error_code: Some(code.to_string()),
        error_message: Some(message),
    }
}

fn replaced_playback_source(
    scope: PlaybackScopeKind,
    format: MediaFormat,
    file_size_bytes: u64,
    message: String,
) -> MediaPlaybackSource {
    MediaPlaybackSource {
        status: PlaybackSourceStatus::Replaced,
        url: None,
        grant_id: None,
        scope,
        kind: format.kind(),
        format,
        mime_type: format.mime_type().to_string(),
        file_size_bytes,
        native_preview_support: format.native_preview_support(),
        unsupported_reason: format.native_preview_note().map(str::to_string),
        error_code: Some("FILE_REPLACED".to_string()),
        error_message: Some(message),
    }
}

fn attach_cors_headers(
    mut builder: tauri::http::response::Builder,
    cors_origin: Option<&str>,
) -> tauri::http::response::Builder {
    if let Some(origin) = cors_origin {
        builder = builder
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin)
            .header(header::VARY, "Origin")
            .header(header::ACCESS_CONTROL_EXPOSE_HEADERS, EXPOSED_CORS_HEADERS);
    }
    builder
}

fn plain_error_response(
    status: StatusCode,
    code: &str,
    message: &str,
    cors_origin: Option<&str>,
) -> Response<Vec<u8>> {
    let builder = attach_cors_headers(
        Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .header("x-content-type-options", "nosniff")
            .header(DIAGNOSTIC_ERROR_HEADER, code),
        cors_origin,
    );
    builder
        .body(message.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn method_not_allowed_response(cors_origin: Option<&str>) -> Response<Vec<u8>> {
    let builder = attach_cors_headers(
        Response::builder()
            .status(StatusCode::METHOD_NOT_ALLOWED)
            .header(header::ALLOW, "GET, HEAD")
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .header("x-content-type-options", "nosniff")
            .header(DIAGNOSTIC_ERROR_HEADER, "METHOD_NOT_ALLOWED"),
        cors_origin,
    );
    builder
        .body(b"Only GET and HEAD methods are permitted.".to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn payload_too_large_response(
    code: &str,
    message: &str,
    cors_origin: Option<&str>,
) -> Response<Vec<u8>> {
    let builder = attach_cors_headers(
        Response::builder()
            .status(StatusCode::PAYLOAD_TOO_LARGE)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .header("x-content-type-options", "nosniff")
            .header(DIAGNOSTIC_ERROR_HEADER, code),
        cors_origin,
    );
    builder
        .body(message.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn unsatisfiable_range_response(file_size: u64, cors_origin: Option<&str>) -> Response<Vec<u8>> {
    let builder = attach_cors_headers(
        Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{file_size}"))
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .header("x-content-type-options", "nosniff")
            .header(DIAGNOSTIC_ERROR_HEADER, "RANGE_NOT_SATISFIABLE"),
        cors_origin,
    );
    builder
        .body(b"Requested byte range is not satisfiable.".to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}
