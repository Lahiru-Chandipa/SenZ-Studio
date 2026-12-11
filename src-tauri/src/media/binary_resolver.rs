use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

use crate::error::{AppError, AppResult};

const DEFAULT_VERIFY_TIMEOUT: Duration = Duration::from_secs(5);
const STANDARD_MACOS_BIN_DIRS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];

/// External media tool binary managed behind the distribution-independent `BinaryResolver`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaBinaryKind {
    Ffprobe,
    Ffmpeg,
}

impl MediaBinaryKind {
    pub const fn executable_name(self) -> &'static str {
        match self {
            Self::Ffprobe => "ffprobe",
            Self::Ffmpeg => "ffmpeg",
        }
    }

    pub const fn expected_version_prefix(self) -> &'static str {
        match self {
            Self::Ffprobe => "ffprobe version",
            Self::Ffmpeg => "ffmpeg version",
        }
    }
}

/// Validated, canonical executable path verified with `-version`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedBinary {
    pub kind: MediaBinaryKind,
    pub path: PathBuf,
    pub version_line: String,
}

/// Distribution-independent locator for locally installed `ffprobe` and `ffmpeg`.
///
/// Never assumes a bundled binary path; resolves optional explicit overrides first,
/// then standard macOS Homebrew/system directories, then `PATH`, verifying executable
/// identity with `-version` using safe argument arrays and a strict timeout.
#[derive(Debug, Clone)]
pub struct BinaryResolver {
    ffprobe_override: Option<PathBuf>,
    ffmpeg_override: Option<PathBuf>,
    verify_timeout: Duration,
}

impl Default for BinaryResolver {
    fn default() -> Self {
        Self {
            ffprobe_override: None,
            ffmpeg_override: None,
            verify_timeout: DEFAULT_VERIFY_TIMEOUT,
        }
    }
}

impl BinaryResolver {
    pub fn with_overrides(
        ffprobe_override: Option<PathBuf>,
        ffmpeg_override: Option<PathBuf>,
    ) -> Self {
        Self {
            ffprobe_override,
            ffmpeg_override,
            verify_timeout: DEFAULT_VERIFY_TIMEOUT,
        }
    }

    pub fn with_verify_timeout(mut self, timeout: Duration) -> Self {
        self.verify_timeout = timeout;
        self
    }

    pub async fn resolve_ffprobe(&self) -> AppResult<ResolvedBinary> {
        self.resolve(MediaBinaryKind::Ffprobe).await
    }

    pub async fn resolve_ffmpeg(&self) -> AppResult<ResolvedBinary> {
        self.resolve(MediaBinaryKind::Ffmpeg).await
    }

    pub async fn resolve(&self, kind: MediaBinaryKind) -> AppResult<ResolvedBinary> {
        let override_path = match kind {
            MediaBinaryKind::Ffprobe => self.ffprobe_override.as_deref(),
            MediaBinaryKind::Ffmpeg => self.ffmpeg_override.as_deref(),
        };

        // If the caller/settings explicitly configured a binary path, validate strictly without silent fallback.
        if let Some(custom_path) = override_path {
            let canonical = validate_executable_candidate(custom_path).ok_or_else(|| {
                AppError::BinaryNotFound(format!(
                    "Configured {} executable at '{}' does not exist or is not executable.",
                    kind.executable_name(),
                    custom_path.display()
                ))
            })?;
            return verify_binary_identity(kind, canonical, self.verify_timeout).await;
        }

        let candidates = collect_candidate_paths(kind);
        let mut last_error: Option<AppError> = None;

        for candidate in candidates {
            if let Some(canonical) = validate_executable_candidate(&candidate) {
                match verify_binary_identity(kind, canonical, self.verify_timeout).await {
                    Ok(resolved) => return Ok(resolved),
                    Err(err) => last_error = Some(err),
                }
            }
        }

        let name = kind.executable_name();
        if let Some(err) = last_error {
            return Err(err);
        }

        Err(AppError::BinaryNotFound(format!(
            "Local '{name}' executable was not found in /opt/homebrew/bin, /usr/local/bin, or PATH. Install FFmpeg locally (e.g. `brew install ffmpeg`)."
        )))
    }
}

fn collect_candidate_paths(kind: MediaBinaryKind) -> Vec<PathBuf> {
    let exe_name = kind.executable_name();
    let mut candidates = Vec::new();

    for dir in STANDARD_MACOS_BIN_DIRS {
        candidates.push(Path::new(dir).join(exe_name));
    }

    if let Some(path_var) = env::var_os("PATH") {
        for dir in env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if !candidates.contains(&candidate) {
                candidates.push(candidate);
            }
        }
    }

    candidates
}

fn validate_executable_candidate(path: &Path) -> Option<PathBuf> {
    if path.as_os_str().is_empty() {
        return None;
    }
    let canonical = fs::canonicalize(path).ok()?;
    let metadata = fs::metadata(&canonical).ok()?;
    if !metadata.is_file() {
        return None;
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 == 0 {
            return None;
        }
    }

    Some(canonical)
}

async fn verify_binary_identity(
    kind: MediaBinaryKind,
    canonical_path: PathBuf,
    timeout: Duration,
) -> AppResult<ResolvedBinary> {
    let mut cmd = Command::new(&canonical_path);
    cmd.arg("-version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let child = cmd.spawn().map_err(|err| {
        AppError::BinaryNotFound(format!(
            "Failed to launch '{}' at '{}': {err}",
            kind.executable_name(),
            canonical_path.display()
        ))
    })?;

    let output = tokio::time::timeout(timeout, child.wait_with_output())
        .await
        .map_err(|_| {
            AppError::MediaProbeTimeout(format!(
                "Timed out verifying '{}' version at '{}'.",
                kind.executable_name(),
                canonical_path.display()
            ))
        })?
        .map_err(|err| {
            AppError::BinaryNotFound(format!(
                "Failed waiting on '{}' version check: {err}",
                kind.executable_name()
            ))
        })?;

    if !output.status.success() {
        return Err(AppError::BinaryNotFound(format!(
            "'{}' at '{}' exited with status {} during version check.",
            kind.executable_name(),
            canonical_path.display(),
            output.status
        )));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout.lines().next().unwrap_or("").trim().to_string();
    if !first_line
        .to_ascii_lowercase()
        .starts_with(kind.expected_version_prefix())
    {
        return Err(AppError::BinaryNotFound(format!(
            "Executable at '{}' did not report a valid {} version header.",
            canonical_path.display(),
            kind.executable_name()
        )));
    }

    Ok(ResolvedBinary {
        kind,
        path: canonical_path,
        version_line: first_line,
    })
}
