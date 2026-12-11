use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::domain::time::{Microseconds, RationalFps};
use crate::error::{AppError, AppResult};

use super::binary_resolver::{BinaryResolver, ResolvedBinary};
use super::format::MediaKind;

const DEFAULT_PROBE_TIMEOUT: Duration = Duration::from_secs(15);

/// Authoritative media stream metadata extracted by local `ffprobe`.
///
/// Uses integer microseconds (`duration_us`) and rational FPS (`fps`) — never
/// floating-point seconds — to preserve SenZ Studio's canonical timebase.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProbedMediaMetadata {
    pub kind: MediaKind,
    pub format_name: String,
    pub file_size_bytes: i64,
    pub duration_us: Option<Microseconds>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub fps: Option<RationalFps>,
    pub video_codec: Option<String>,
    pub audio_codec: Option<String>,
    pub has_audio: bool,
    pub audio_sample_rate: Option<i64>,
    pub audio_channels: Option<i64>,
    pub bit_rate: Option<i64>,
}

/// Service wrapper for non-blocking `ffprobe` execution behind `BinaryResolver`.
#[derive(Debug, Clone)]
pub struct MediaMetadataService {
    resolver: BinaryResolver,
    probe_timeout: Duration,
}

impl Default for MediaMetadataService {
    fn default() -> Self {
        Self {
            resolver: BinaryResolver::default(),
            probe_timeout: DEFAULT_PROBE_TIMEOUT,
        }
    }
}

impl MediaMetadataService {
    pub fn new(resolver: BinaryResolver, probe_timeout: Duration) -> Self {
        Self {
            resolver,
            probe_timeout,
        }
    }

    /// Resolves local `ffprobe` and probes `canonical_path` without blocking the UI or Tokio reactor.
    pub async fn probe_file(
        &self,
        canonical_path: &Path,
        expected_kind: MediaKind,
        file_size_bytes: i64,
    ) -> AppResult<ProbedMediaMetadata> {
        let ffprobe = self.resolver.resolve_ffprobe().await?;
        probe_with_binary(
            &ffprobe,
            canonical_path,
            expected_kind,
            file_size_bytes,
            self.probe_timeout,
        )
        .await
    }
}

/// Runs `ffprobe` on a validated canonical path using explicit argument arrays (`Command::args`)
/// and a strict process timeout (`kill_on_drop(true)`).
pub async fn probe_with_binary(
    ffprobe: &ResolvedBinary,
    canonical_path: &Path,
    expected_kind: MediaKind,
    file_size_bytes: i64,
    timeout: Duration,
) -> AppResult<ProbedMediaMetadata> {
    let path_str = canonical_path.to_str().ok_or_else(|| {
        AppError::InvalidPath("Media file path contains non-UTF-8 characters.".to_string())
    })?;

    let mut cmd = Command::new(&ffprobe.path);
    cmd.args([
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        "--",
        path_str,
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .kill_on_drop(true);

    let child = cmd.spawn().map_err(|err| {
        AppError::MediaProbeFailed(format!("Failed to spawn ffprobe process: {err}"))
    })?;

    let output = tokio::time::timeout(timeout, child.wait_with_output())
        .await
        .map_err(|_| {
            AppError::MediaProbeTimeout(format!(
                "ffprobe exceeded timeout ({}s) while inspecting media file.",
                timeout.as_secs()
            ))
        })?
        .map_err(|err| {
            AppError::MediaProbeFailed(format!("Failed reading ffprobe output: {err}"))
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let summary = stderr
            .lines()
            .next()
            .unwrap_or("ffprobe exited with a non-zero status")
            .trim();
        return Err(AppError::MediaProbeFailed(format!(
            "ffprobe could not decode media file: {summary}"
        )));
    }

    let stdout_str = std::str::from_utf8(&output.stdout).map_err(|_| {
        AppError::MediaProbeFailed("ffprobe returned non-UTF-8 JSON output.".to_string())
    })?;

    parse_ffprobe_json(stdout_str, expected_kind, file_size_bytes)
}

#[derive(Debug, Deserialize)]
struct FfprobeRawOutput {
    #[serde(default)]
    streams: Vec<FfprobeRawStream>,
    format: Option<FfprobeRawFormat>,
}

#[derive(Debug, Deserialize)]
struct FfprobeRawFormat {
    format_name: Option<String>,
    duration: Option<String>,
    size: Option<String>,
    bit_rate: Option<String>,
}

#[derive(Debug, Deserialize)]
struct FfprobeRawStream {
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<i64>,
    height: Option<i64>,
    avg_frame_rate: Option<String>,
    r_frame_rate: Option<String>,
    duration: Option<String>,
    sample_rate: Option<String>,
    channels: Option<i64>,
    bit_rate: Option<String>,
    disposition: Option<FfprobeRawDisposition>,
}

#[derive(Debug, Deserialize)]
struct FfprobeRawDisposition {
    #[serde(default)]
    attached_pic: i64,
}

/// Parses raw FFprobe JSON output into SenZ Studio's strongly typed `ProbedMediaMetadata`.
/// Separated as a pure function for thorough unit testing without requiring subprocess spawning.
pub fn parse_ffprobe_json(
    raw_json: &str,
    expected_kind: MediaKind,
    fallback_file_size_bytes: i64,
) -> AppResult<ProbedMediaMetadata> {
    if raw_json.trim().is_empty() {
        return Err(AppError::MediaProbeFailed(
            "ffprobe produced empty metadata output.".to_string(),
        ));
    }

    let parsed: FfprobeRawOutput = serde_json::from_str(raw_json).map_err(|err| {
        AppError::MediaProbeFailed(format!("ffprobe returned malformed JSON: {err}"))
    })?;

    let format = parsed.format.ok_or_else(|| {
        AppError::MediaProbeFailed(
            "ffprobe output is missing required 'format' section.".to_string(),
        )
    })?;

    let format_name = format
        .format_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::MediaProbeFailed(
                "ffprobe output did not report a container format.".to_string(),
            )
        })?
        .to_string();

    let file_size_bytes = format
        .size
        .as_deref()
        .and_then(|s| s.trim().parse::<i64>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(fallback_file_size_bytes);

    let format_duration_us = format
        .duration
        .as_deref()
        .and_then(|raw| parse_seconds_str_to_us(raw).ok());
    let format_bit_rate = format
        .bit_rate
        .as_deref()
        .and_then(|s| s.trim().parse::<i64>().ok())
        .filter(|&n| n > 0);

    let primary_video = parsed.streams.iter().find(|s| {
        s.codec_type.as_deref() == Some("video")
            && s.disposition.as_ref().is_none_or(|d| d.attached_pic == 0)
    });
    let primary_audio = parsed
        .streams
        .iter()
        .find(|s| s.codec_type.as_deref() == Some("audio"));

    match expected_kind {
        MediaKind::Video => {
            let video = primary_video.ok_or_else(|| {
                AppError::MediaProbeFailed(
                    "Video file does not contain a decodable video stream.".to_string(),
                )
            })?;
            let (width, height) = require_dimensions(video)?;
            let video_codec = require_codec(video, "video")?;
            let stream_duration_us = video
                .duration
                .as_deref()
                .and_then(|raw| parse_seconds_str_to_us(raw).ok());
            let duration_us = format_duration_us.or(stream_duration_us).ok_or_else(|| {
                AppError::MediaProbeFailed(
                    "Video file did not report a valid duration.".to_string(),
                )
            })?;
            let fps = extract_stream_fps(video)?;
            let (has_audio, audio_codec, audio_sample_rate, audio_channels) =
                extract_audio_summary(primary_audio);

            Ok(ProbedMediaMetadata {
                kind: MediaKind::Video,
                format_name,
                file_size_bytes,
                duration_us: Some(duration_us),
                width: Some(width),
                height: Some(height),
                fps: Some(fps),
                video_codec: Some(video_codec),
                audio_codec,
                has_audio,
                audio_sample_rate,
                audio_channels,
                bit_rate: format_bit_rate.or_else(|| parse_positive_i64(video.bit_rate.as_deref())),
            })
        }
        MediaKind::Image => {
            // Still images appear as a video stream in FFprobe without requiring duration or FPS.
            let image_stream = primary_video
                .or_else(|| {
                    parsed
                        .streams
                        .iter()
                        .find(|s| s.codec_type.as_deref() == Some("video"))
                })
                .ok_or_else(|| {
                    AppError::MediaProbeFailed(
                        "Image file does not contain a decodable image stream.".to_string(),
                    )
                })?;
            let (width, height) = require_dimensions(image_stream)?;
            let image_codec = require_codec(image_stream, "image")?;

            Ok(ProbedMediaMetadata {
                kind: MediaKind::Image,
                format_name,
                file_size_bytes,
                duration_us: None,
                width: Some(width),
                height: Some(height),
                fps: None,
                video_codec: Some(image_codec),
                audio_codec: None,
                has_audio: false,
                audio_sample_rate: None,
                audio_channels: None,
                bit_rate: format_bit_rate,
            })
        }
        MediaKind::Audio => {
            let audio = primary_audio.ok_or_else(|| {
                AppError::MediaProbeFailed(
                    "Audio file does not contain a decodable audio stream.".to_string(),
                )
            })?;
            let audio_codec = require_codec(audio, "audio")?;
            let stream_duration_us = audio
                .duration
                .as_deref()
                .and_then(|raw| parse_seconds_str_to_us(raw).ok());
            let duration_us = format_duration_us.or(stream_duration_us).ok_or_else(|| {
                AppError::MediaProbeFailed(
                    "Audio file did not report a valid duration.".to_string(),
                )
            })?;
            let sample_rate = parse_positive_i64(audio.sample_rate.as_deref());
            let channels = audio.channels.filter(|&c| c > 0);

            Ok(ProbedMediaMetadata {
                kind: MediaKind::Audio,
                format_name,
                file_size_bytes,
                duration_us: Some(duration_us),
                width: None,
                height: None,
                fps: None,
                video_codec: None,
                audio_codec: Some(audio_codec),
                has_audio: true,
                audio_sample_rate: sample_rate,
                audio_channels: channels,
                bit_rate: format_bit_rate.or_else(|| parse_positive_i64(audio.bit_rate.as_deref())),
            })
        }
    }
}

/// Converts an FFprobe decimal-seconds string (e.g. `"7.033333"`) to integer microseconds
/// using pure integer arithmetic to avoid floating-point rounding drift.
pub fn parse_seconds_str_to_us(raw: &str) -> AppResult<Microseconds> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("n/a") || trimmed.starts_with('-') {
        return Err(AppError::MediaProbeFailed(format!(
            "Invalid duration string '{trimmed}'."
        )));
    }

    let (secs_part, frac_part) = match trimmed.split_once('.') {
        Some((s, f)) => (s, f),
        None => (trimmed, ""),
    };

    if secs_part.is_empty()
        || !secs_part.bytes().all(|b| b.is_ascii_digit())
        || !frac_part.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(AppError::MediaProbeFailed(format!(
            "Non-numeric duration string '{trimmed}'."
        )));
    }

    let secs: i64 = secs_part.parse().map_err(|_| {
        AppError::MediaProbeFailed(format!("Duration '{trimmed}' exceeds supported bounds."))
    })?;

    let mut frac_us: i64 = 0;
    let frac_bytes = frac_part.as_bytes();
    for idx in 0..6 {
        let digit = if idx < frac_bytes.len() {
            i64::from(frac_bytes[idx] - b'0')
        } else {
            0
        };
        frac_us = frac_us * 10 + digit;
    }
    // Round half-up on the 7th fractional digit (nanoseconds -> microseconds)
    if frac_bytes.len() > 6 && frac_bytes[6] >= b'5' {
        frac_us += 1;
    }

    secs.checked_mul(1_000_000)
        .and_then(|base| base.checked_add(frac_us))
        .ok_or_else(|| {
            AppError::MediaProbeFailed(format!("Duration '{trimmed}' overflowed i64 microseconds."))
        })
}

/// Parses an FFprobe rational frame rate string (`"30/1"`, `"30000/1001"`) and reduces
/// by GCD while rejecting invalid/zero rates (`"0/0"`).
pub fn parse_rational_fps(raw: &str) -> AppResult<RationalFps> {
    let trimmed = raw.trim();
    let (num_str, den_str) = trimmed.split_once('/').ok_or_else(|| {
        AppError::MediaProbeFailed(format!("Invalid rational frame rate '{trimmed}'."))
    })?;

    let num: i64 = num_str.trim().parse().map_err(|_| {
        AppError::MediaProbeFailed(format!("Invalid FPS numerator in '{trimmed}'."))
    })?;
    let den: i64 = den_str.trim().parse().map_err(|_| {
        AppError::MediaProbeFailed(format!("Invalid FPS denominator in '{trimmed}'."))
    })?;

    if num <= 0 || den <= 0 {
        return Err(AppError::MediaProbeFailed(format!(
            "Frame rate must be positive (got '{trimmed}')."
        )));
    }

    let divisor = gcd_i64(num, den);
    RationalFps::new(num / divisor, den / divisor)
}

fn extract_stream_fps(video: &FfprobeRawStream) -> AppResult<RationalFps> {
    if let Some(avg) = video.avg_frame_rate.as_deref()
        && let Ok(fps) = parse_rational_fps(avg)
    {
        return Ok(fps);
    }
    if let Some(r_rate) = video.r_frame_rate.as_deref()
        && let Ok(fps) = parse_rational_fps(r_rate)
    {
        return Ok(fps);
    }
    Err(AppError::MediaProbeFailed(
        "Video stream did not report a valid rational frame rate.".to_string(),
    ))
}

fn extract_audio_summary(
    audio: Option<&FfprobeRawStream>,
) -> (bool, Option<String>, Option<i64>, Option<i64>) {
    let Some(stream) = audio else {
        return (false, None, None, None);
    };
    let codec = stream
        .codec_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let sample_rate = parse_positive_i64(stream.sample_rate.as_deref());
    let channels = stream.channels.filter(|&c| c > 0);
    (true, codec, sample_rate, channels)
}

fn require_dimensions(stream: &FfprobeRawStream) -> AppResult<(i64, i64)> {
    match (stream.width, stream.height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => Ok((w, h)),
        _ => Err(AppError::MediaProbeFailed(
            "Media stream did not report valid positive dimensions.".to_string(),
        )),
    }
}

fn require_codec(stream: &FfprobeRawStream, label: &str) -> AppResult<String> {
    stream
        .codec_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .ok_or_else(|| {
            AppError::MediaProbeFailed(format!("Missing {label} codec name in ffprobe output."))
        })
}

fn parse_positive_i64(raw: Option<&str>) -> Option<i64> {
    raw.and_then(|s| s.trim().parse::<i64>().ok())
        .filter(|&n| n > 0)
}

fn gcd_i64(mut a: i64, mut b: i64) -> i64 {
    while b != 0 {
        let rem = a % b;
        a = b;
        b = rem;
    }
    a.max(1)
}
