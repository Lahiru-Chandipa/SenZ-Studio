use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// High-level media category matching `media_assets.kind` in `project.db`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Video,
    Image,
    Audio,
}

impl MediaKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Video => "video",
            Self::Image => "image",
            Self::Audio => "audio",
        }
    }
}

/// Supported v1 media container/format types validated by file signatures.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaFormat {
    Mp4,
    Mov,
    Mkv,
    Webm,
    Png,
    Jpeg,
    Webp,
    Mp3,
    Wav,
    Aac,
    M4a,
    Flac,
}

/// Whether macOS WKWebView (`AVFoundation`) natively previews this container/format.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NativePreviewSupport {
    Supported,
    Partial,
    Unsupported,
}

impl MediaFormat {
    pub const fn kind(self) -> MediaKind {
        match self {
            Self::Mp4 | Self::Mov | Self::Mkv | Self::Webm => MediaKind::Video,
            Self::Png | Self::Jpeg | Self::Webp => MediaKind::Image,
            Self::Mp3 | Self::Wav | Self::Aac | Self::M4a | Self::Flac => MediaKind::Audio,
        }
    }

    pub const fn canonical_extension(self) -> &'static str {
        match self {
            Self::Mp4 => "mp4",
            Self::Mov => "mov",
            Self::Mkv => "mkv",
            Self::Webm => "webm",
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Webp => "webp",
            Self::Mp3 => "mp3",
            Self::Wav => "wav",
            Self::Aac => "aac",
            Self::M4a => "m4a",
            Self::Flac => "flac",
        }
    }

    pub const fn display_label(self) -> &'static str {
        match self {
            Self::Mp4 => "MP4",
            Self::Mov => "MOV",
            Self::Mkv => "MKV",
            Self::Webm => "WebM",
            Self::Png => "PNG",
            Self::Jpeg => "JPEG",
            Self::Webp => "WebP",
            Self::Mp3 => "MP3",
            Self::Wav => "WAV",
            Self::Aac => "AAC",
            Self::M4a => "M4A",
            Self::Flac => "FLAC",
        }
    }

    /// Strict MIME type allowlist derived exclusively from validated `MediaFormat`.
    pub const fn mime_type(self) -> &'static str {
        match self {
            Self::Mp4 => "video/mp4",
            Self::Mov => "video/quicktime",
            Self::Mkv => "video/x-matroska",
            Self::Webm => "video/webm",
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
            Self::Mp3 => "audio/mpeg",
            Self::Wav => "audio/wav",
            Self::Aac => "audio/aac",
            Self::M4a => "audio/mp4",
            Self::Flac => "audio/flac",
        }
    }

    /// Declares native macOS WKWebView preview capability for this container.
    /// FFmpeg export remains supported for all imported formats regardless of preview capability.
    pub const fn native_preview_support(self) -> NativePreviewSupport {
        match self {
            Self::Mp4
            | Self::Mov
            | Self::Png
            | Self::Jpeg
            | Self::Webp
            | Self::Mp3
            | Self::Wav
            | Self::Aac
            | Self::M4a
            | Self::Flac => NativePreviewSupport::Supported,
            Self::Webm => NativePreviewSupport::Partial,
            Self::Mkv => NativePreviewSupport::Unsupported,
        }
    }

    pub const fn native_preview_note(self) -> Option<&'static str> {
        match self {
            Self::Mkv => Some(
                "MKV containers cannot be previewed natively in macOS WKWebView. Media metadata is saved and local FFmpeg export remains supported.",
            ),
            Self::Webm => Some(
                "WebM preview support depends on the stream codec in macOS WKWebView. If preview fails, metadata remains saved for local FFmpeg export.",
            ),
            _ => None,
        }
    }
}

pub const SUPPORTED_VIDEO_EXTENSIONS: &[&str] = &["mp4", "mov", "mkv", "webm"];
pub const SUPPORTED_IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp"];
pub const SUPPORTED_AUDIO_EXTENSIONS: &[&str] = &["mp3", "wav", "aac", "m4a", "flac"];

/// Maps a lowercase file extension (without leading dot) to its expected `MediaFormat`.
pub fn format_from_extension(ext: &str) -> AppResult<MediaFormat> {
    match ext.trim().to_ascii_lowercase().as_str() {
        "mp4" => Ok(MediaFormat::Mp4),
        "mov" => Ok(MediaFormat::Mov),
        "mkv" => Ok(MediaFormat::Mkv),
        "webm" => Ok(MediaFormat::Webm),
        "png" => Ok(MediaFormat::Png),
        "jpg" | "jpeg" => Ok(MediaFormat::Jpeg),
        "webp" => Ok(MediaFormat::Webp),
        "mp3" => Ok(MediaFormat::Mp3),
        "wav" => Ok(MediaFormat::Wav),
        "aac" => Ok(MediaFormat::Aac),
        "m4a" => Ok(MediaFormat::M4a),
        "flac" => Ok(MediaFormat::Flac),
        other => Err(AppError::UnsupportedMediaFormat(format!(
            "File extension '.{other}' is not supported. Supported formats: MP4, MOV, MKV, WebM, PNG, JPG/JPEG, WebP, MP3, WAV, AAC, M4A, FLAC."
        ))),
    }
}

/// Validates both declared extension and actual leading file bytes (magic signature + container header).
/// Never trusts the filename extension alone.
pub fn validate_extension_and_signature(ext: &str, header_bytes: &[u8]) -> AppResult<MediaFormat> {
    let expected = format_from_extension(ext)?;
    let detected = detect_signature_from_bytes(header_bytes, Some(expected))?;

    if !formats_are_compatible(expected, detected) {
        return Err(AppError::InvalidMediaFile(format!(
            "File claims to be '.{}' ({}) but actual file signature matches {} ({}).",
            ext.to_ascii_lowercase(),
            expected.display_label(),
            detected.display_label(),
            detected.kind().as_str()
        )));
    }

    Ok(detected)
}

/// Inspects leading bytes of a file to identify its real media container/format
/// and reject disguised HTML, text, scripts, archives, or executables.
pub fn detect_signature_from_bytes(
    bytes: &[u8],
    hint: Option<MediaFormat>,
) -> AppResult<MediaFormat> {
    if bytes.len() < 4 {
        return Err(AppError::InvalidMediaFile(
            "File is too small to contain a valid media header.".to_string(),
        ));
    }

    if let Some(rejected_kind) = detect_disguised_non_media(bytes) {
        return Err(AppError::InvalidMediaFile(format!(
            "File content appears to be {rejected_kind}, not a valid media file."
        )));
    }

    // 1. PNG: 8-byte signature + IHDR chunk header
    if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        if bytes.len() < 24 || &bytes[12..16] != b"IHDR" {
            return Err(AppError::InvalidMediaFile(
                "PNG signature found, but required IHDR image header is missing or truncated."
                    .to_string(),
            ));
        }
        return Ok(MediaFormat::Png);
    }

    // 2. JPEG: SOI (FF D8 FF) + valid marker byte
    if bytes.len() >= 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        if bytes[3] < 0xC0 || bytes[3] == 0xFF {
            return Err(AppError::InvalidMediaFile(
                "JPEG start marker found, but following segment marker is invalid.".to_string(),
            ));
        }
        return Ok(MediaFormat::Jpeg);
    }

    // 3. RIFF containers: WebP (image) and WAV (audio)
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" {
        let form_type = &bytes[8..12];
        if form_type == b"WEBP" {
            if bytes.len() < 16 || !matches!(&bytes[12..16], b"VP8 " | b"VP8L" | b"VP8X") {
                return Err(AppError::InvalidMediaFile(
                    "WebP header is missing a valid VP8/VP8L/VP8X bitstream chunk.".to_string(),
                ));
            }
            return Ok(MediaFormat::Webp);
        }
        if form_type == b"WAVE" {
            if bytes.len() < 16
                || !matches!(
                    &bytes[12..16],
                    b"fmt " | b"JUNK" | b"LIST" | b"bext" | b"fact" | b"data"
                )
            {
                return Err(AppError::InvalidMediaFile(
                    "WAV header is missing a valid RIFF WAVE chunk.".to_string(),
                ));
            }
            return Ok(MediaFormat::Wav);
        }
        return Err(AppError::UnsupportedMediaFormat(
            "RIFF container is neither WebP nor WAV.".to_string(),
        ));
    }

    // 4. FLAC: "fLaC" + STREAMINFO metadata block header (type 0)
    if &bytes[..4] == b"fLaC" {
        if bytes.len() < 42 || (bytes[4] & 0x7F) != 0 {
            return Err(AppError::InvalidMediaFile(
                "FLAC header is missing a valid STREAMINFO metadata block.".to_string(),
            ));
        }
        return Ok(MediaFormat::Flac);
    }

    // 5. EBML containers: WebM and Matroska (MKV)
    if &bytes[..4] == b"\x1A\x45\xDF\xA3" {
        if contains_ascii_subslice(bytes, b"webm") {
            return Ok(MediaFormat::Webm);
        }
        if contains_ascii_subslice(bytes, b"matroska") {
            return Ok(MediaFormat::Mkv);
        }
        return Err(AppError::InvalidMediaFile(
            "EBML header found, but neither 'webm' nor 'matroska' DocType was detected."
                .to_string(),
        ));
    }

    // 6. ISO BMFF containers: MP4, MOV (QuickTime), M4A
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        return classify_iso_bmff(bytes, hint);
    }

    // 7. QuickTime MOV files that begin directly with wide/moov/mdat/free/skip atoms
    if bytes.len() >= 8
        && hint == Some(MediaFormat::Mov)
        && matches!(
            &bytes[4..8],
            b"moov" | b"mdat" | b"wide" | b"free" | b"skip"
        )
    {
        let atom_size = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        if atom_size >= 8 {
            return Ok(MediaFormat::Mov);
        }
    }

    // 8. MP3 with ID3v2 header
    if bytes.len() >= 10 && &bytes[..3] == b"ID3" && bytes[3] <= 4 && bytes[4] == 0 {
        return Ok(MediaFormat::Mp3);
    }

    // 9. Raw AAC ADTS frame sync (syncword 0xFFF, layer bits == 00)
    if is_valid_aac_adts_header(bytes) {
        return Ok(MediaFormat::Aac);
    }

    // 10. Raw MPEG audio (MP3) frame sync (layer != 00)
    if is_valid_mp3_frame_header(bytes) {
        return Ok(MediaFormat::Mp3);
    }

    Err(AppError::InvalidMediaFile(
        "Unrecognized file signature. The file does not match any supported video, image, or audio format."
            .to_string(),
    ))
}

/// Sanitizes a filename for safe UI display (never used to construct filesystem write paths).
pub fn sanitize_display_name(raw_name: &str) -> String {
    let cleaned: String = raw_name
        .chars()
        .filter(|c| !c.is_control() && *c != '/' && *c != '\\')
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return "untitled-media".to_string();
    }
    trimmed.chars().take(120).collect()
}

fn formats_are_compatible(expected: MediaFormat, detected: MediaFormat) -> bool {
    if expected == detected {
        return true;
    }
    // Allow ISO BMFF video interchange (e.g. a camera `.mov` carrying an MP4 brand or vice versa),
    // but never allow cross-kind spoofing (e.g., an image disguised as a video).
    matches!(
        (expected, detected),
        (MediaFormat::Mp4, MediaFormat::Mov) | (MediaFormat::Mov, MediaFormat::Mp4)
    )
}

fn classify_iso_bmff(bytes: &[u8], hint: Option<MediaFormat>) -> AppResult<MediaFormat> {
    let box_size = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
    if box_size < 16 {
        return Err(AppError::InvalidMediaFile(
            "ISO BMFF 'ftyp' box size is invalid or truncated.".to_string(),
        ));
    }

    let major_brand = &bytes[8..12];
    let inspect_end = box_size.min(bytes.len());
    let compat_region = if inspect_end > 16 {
        &bytes[16..inspect_end]
    } else {
        &[]
    };

    if major_brand == b"M4A " || major_brand == b"M4B " {
        return Ok(MediaFormat::M4a);
    }
    if major_brand == b"qt  " {
        return Ok(MediaFormat::Mov);
    }

    let is_known_mp4_brand = matches!(
        major_brand,
        b"isom"
            | b"iso2"
            | b"iso3"
            | b"iso4"
            | b"iso5"
            | b"iso6"
            | b"mp41"
            | b"mp42"
            | b"avc1"
            | b"hvc1"
            | b"hev1"
            | b"M4V "
            | b"dash"
            | b"msnv"
            | b"mp71"
            | b"3gp4"
            | b"3gp5"
            | b"3gp6"
            | b"f4v "
    );

    if is_known_mp4_brand {
        if hint == Some(MediaFormat::M4a)
            && (has_brand(compat_region, b"M4A ")
                || has_brand(compat_region, b"mp42")
                || has_brand(compat_region, b"isom"))
        {
            return Ok(MediaFormat::M4a);
        }
        if hint == Some(MediaFormat::Mov) && has_brand(compat_region, b"qt  ") {
            return Ok(MediaFormat::Mov);
        }
        return Ok(MediaFormat::Mp4);
    }

    // Check compatible brands if major brand is a vendor-specific ISO BMFF variant
    if has_brand(compat_region, b"M4A ") {
        return Ok(MediaFormat::M4a);
    }
    if has_brand(compat_region, b"qt  ") {
        return Ok(MediaFormat::Mov);
    }
    if has_brand(compat_region, b"isom")
        || has_brand(compat_region, b"mp41")
        || has_brand(compat_region, b"mp42")
    {
        return Ok(MediaFormat::Mp4);
    }

    Err(AppError::UnsupportedMediaFormat(
        "ISO BMFF container brand is not a supported MP4, MOV, or M4A format.".to_string(),
    ))
}

fn has_brand(compat_region: &[u8], brand: &[u8; 4]) -> bool {
    compat_region
        .as_chunks::<4>()
        .0
        .iter()
        .any(|chunk| chunk == brand)
}

fn is_valid_aac_adts_header(bytes: &[u8]) -> bool {
    if bytes.len() < 7 {
        return false;
    }
    let sync_and_layer = bytes[0] == 0xFF && (bytes[1] & 0xF6) == 0xF0;
    if !sync_and_layer {
        return false;
    }
    let sample_rate_idx = (bytes[2] >> 2) & 0x0F;
    let profile = (bytes[2] >> 6) & 0x03;
    sample_rate_idx < 13 && profile < 3
}

fn is_valid_mp3_frame_header(bytes: &[u8]) -> bool {
    if bytes.len() < 4 {
        return false;
    }
    if bytes[0] != 0xFF || (bytes[1] & 0xE0) != 0xE0 {
        return false;
    }
    let mpeg_version = (bytes[1] >> 3) & 0x03;
    let layer = (bytes[1] >> 1) & 0x03;
    let bitrate_idx = (bytes[2] >> 4) & 0x0F;
    let sample_rate_idx = (bytes[2] >> 2) & 0x03;
    // Reject reserved values (version=01, layer=00, bitrate=1111, sample_rate=11)
    mpeg_version != 0x01 && layer != 0x00 && bitrate_idx != 0x0F && sample_rate_idx != 0x03
}

fn detect_disguised_non_media(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"%PDF-") {
        return Some("a PDF document");
    }
    if bytes.starts_with(b"PK\x03\x04") {
        return Some("a ZIP archive");
    }
    if bytes.starts_with(b"\x1F\x8B") {
        return Some("a GZIP archive");
    }
    if bytes.starts_with(b"\x7FELF")
        || bytes.starts_with(b"\xCF\xFA\xED\xFE")
        || bytes.starts_with(b"\xFE\xED\xFA\xCF")
        || bytes.starts_with(b"\xCE\xFA\xED\xFE")
        || bytes.starts_with(b"\xCA\xFE\xBA\xBE")
        || bytes.starts_with(b"MZ")
    {
        return Some("an executable binary");
    }
    if bytes.starts_with(b"#!") {
        return Some("a script file");
    }

    // Trim leading UTF-8 BOM / ASCII whitespace to catch HTML/XML/JSON webpages disguised as media
    let trimmed = trim_leading_whitespace(bytes);
    let prefix_len = trimmed.len().min(32);
    let prefix_lower: Vec<u8> = trimmed[..prefix_len]
        .iter()
        .map(u8::to_ascii_lowercase)
        .collect();

    if prefix_lower.starts_with(b"<!doctype")
        || prefix_lower.starts_with(b"<html")
        || prefix_lower.starts_with(b"<head")
        || prefix_lower.starts_with(b"<body")
        || prefix_lower.starts_with(b"<script")
    {
        return Some("an HTML webpage");
    }
    if prefix_lower.starts_with(b"<?xml") || prefix_lower.starts_with(b"<svg") {
        return Some("an XML/SVG document");
    }
    if prefix_lower.starts_with(b"{") && prefix_lower.iter().all(|b| b.is_ascii()) {
        return Some("a JSON text payload");
    }

    None
}

fn trim_leading_whitespace(mut bytes: &[u8]) -> &[u8] {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes = &bytes[3..];
    }
    while let Some((&first, rest)) = bytes.split_first() {
        if first.is_ascii_whitespace() {
            bytes = rest;
        } else {
            break;
        }
    }
    bytes
}

fn contains_ascii_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    haystack
        .windows(needle.len())
        .any(|window| window.eq_ignore_ascii_case(needle))
}
