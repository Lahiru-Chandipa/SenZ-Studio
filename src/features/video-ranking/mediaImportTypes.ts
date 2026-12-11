/**
 * Frontend representation of SenZ Studio's provider-based URL import capabilities
 * and job lifecycle states.
 *
 * Pure client-side URL classification only — performs zero network requests and
 * never treats a pasted URL as an imported video. Authoritative validation,
 * SSRF protection, downloading, and FFprobe verification belong to the Rust
 * MediaImportService (planned for Milestone 2).
 */

export type MediaProviderId =
  | "direct_media_url"
  | "youtube"
  | "tiktok"
  | "instagram"
  | "unknown";

export interface ProviderCapabilities {
  id: MediaProviderId;
  displayName: string;
  canRecognizeUrl: boolean;
  supportsMetadata: boolean;
  supportsThumbnail: boolean;
  supportsAuthorizedMedia: boolean;
  supportsDownload: boolean;
  requiresAuthorization: boolean;
  unsupportedReason?: string;
}

export type UrlClassificationStatus =
  | "empty"
  | "invalid_syntax"
  | "blocked_protocol_or_host"
  | "direct_media_ready_for_backend"
  | "platform_unsupported"
  | "auth_required"
  | "unsupported_source";

export interface UrlClassification {
  status: UrlClassificationStatus;
  provider: ProviderCapabilities | null;
  message: string;
  suggestLocalImport: boolean;
}

export type ImportJobPhase =
  | "idle"
  | "queued"
  | "validating"
  | "downloading"
  | "verifying"
  | "probing"
  | "completed"
  | "cancelled"
  | "unsupported"
  | "auth_required"
  | "failed";

export interface ImportJobUiState {
  phase: ImportJobPhase;
  providerName?: string;
  progressPercent?: number;
  statusMessage?: string;
  canCancel: boolean;
}

export const IDLE_IMPORT_JOB_STATE: ImportJobUiState = {
  phase: "idle",
  canCancel: false,
};

export const PROVIDER_CATALOG: Record<MediaProviderId, ProviderCapabilities> = {
  direct_media_url: {
    id: "direct_media_url",
    displayName: "Direct Media URL",
    canRecognizeUrl: true,
    supportsMetadata: true,
    supportsThumbnail: true,
    supportsAuthorizedMedia: true,
    supportsDownload: true,
    requiresAuthorization: false,
  },
  youtube: {
    id: "youtube",
    displayName: "YouTube",
    canRecognizeUrl: true,
    supportsMetadata: false,
    supportsThumbnail: false,
    supportsAuthorizedMedia: false,
    supportsDownload: false,
    requiresAuthorization: true,
    unsupportedReason:
      "YouTube URLs are recognized, but downloading is not supported without an official authorized integration. Import a local video file you have rights to use instead.",
  },
  tiktok: {
    id: "tiktok",
    displayName: "TikTok",
    canRecognizeUrl: true,
    supportsMetadata: false,
    supportsThumbnail: false,
    supportsAuthorizedMedia: false,
    supportsDownload: false,
    requiresAuthorization: true,
    unsupportedReason:
      "TikTok URLs are recognized, but direct downloading is not supported. Use local file import for media you own or have rights to edit.",
  },
  instagram: {
    id: "instagram",
    displayName: "Instagram",
    canRecognizeUrl: true,
    supportsMetadata: false,
    supportsThumbnail: false,
    supportsAuthorizedMedia: false,
    supportsDownload: false,
    requiresAuthorization: true,
    unsupportedReason:
      "Instagram URLs are recognized, but direct downloading is not supported. Use local file import for media you own or have rights to edit.",
  },
  unknown: {
    id: "unknown",
    displayName: "Unrecognized Source",
    canRecognizeUrl: false,
    supportsMetadata: false,
    supportsThumbnail: false,
    supportsAuthorizedMedia: false,
    supportsDownload: false,
    requiresAuthorization: false,
    unsupportedReason:
      "This URL does not point to a recognized direct media file or an authorized provider. Provide a direct HTTPS media URL or import a local file.",
  },
};

const DIRECT_MEDIA_EXTENSIONS = [
  ".mp4",
  ".mov",
  ".webm",
  ".mkv",
  ".m4v",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".flac",
] as const;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "::1" ||
    host === "0.0.0.0"
  ) {
    return true;
  }

  // Block obvious private IPv4 literals (authoritative DNS/IP blocking runs in Rust)
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host)) {
    return true;
  }
  if (/^192\.168\./.test(host)) {
    return true;
  }
  const match172 = /^172\.(\d{1,3})\./.exec(host);
  if (match172 && match172[1]) {
    const secondOctet = Number.parseInt(match172[1], 10);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }

  return false;
}

function matchesDomain(hostname: string, rootDomain: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === rootDomain || lower.endsWith(`.${rootDomain}`);
}

/**
 * Purely local URL classification for immediate UI feedback.
 * Does NOT fetch remote URLs or guarantee downloadability.
 */
export function classifyMediaUrl(rawInput: string): UrlClassification {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      status: "empty",
      provider: null,
      message: "Paste a direct HTTPS media file URL, or import a local file below.",
      suggestLocalImport: false,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      status: "invalid_syntax",
      provider: null,
      message: "Enter a valid HTTPS URL (for example, https://example.com/clip.mp4).",
      suggestLocalImport: false,
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      status: "blocked_protocol_or_host",
      provider: null,
      message: "Only HTTPS URLs are permitted for URL importing. Use local file import for files on this Mac.",
      suggestLocalImport: true,
    };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      status: "blocked_protocol_or_host",
      provider: null,
      message: "Private network and loopback addresses are blocked for security. Use local file import instead.",
      suggestLocalImport: true,
    };
  }

  if (matchesDomain(parsed.hostname, "youtube.com") || matchesDomain(parsed.hostname, "youtu.be")) {
    const provider = PROVIDER_CATALOG.youtube;
    return {
      status: "platform_unsupported",
      provider,
      message: provider.unsupportedReason ?? "YouTube downloading is not supported.",
      suggestLocalImport: true,
    };
  }

  if (matchesDomain(parsed.hostname, "tiktok.com")) {
    const provider = PROVIDER_CATALOG.tiktok;
    return {
      status: "platform_unsupported",
      provider,
      message: provider.unsupportedReason ?? "TikTok downloading is not supported.",
      suggestLocalImport: true,
    };
  }

  if (matchesDomain(parsed.hostname, "instagram.com")) {
    const provider = PROVIDER_CATALOG.instagram;
    return {
      status: "platform_unsupported",
      provider,
      message: provider.unsupportedReason ?? "Instagram downloading is not supported.",
      suggestLocalImport: true,
    };
  }

  const lowerPath = parsed.pathname.toLowerCase();
  const isDirectMedia = DIRECT_MEDIA_EXTENSIONS.some((ext) => lowerPath.endsWith(ext));

  if (isDirectMedia) {
    return {
      status: "direct_media_ready_for_backend",
      provider: PROVIDER_CATALOG.direct_media_url,
      message:
        "Direct HTTPS media URL recognized. Backend MediaDownloadManager & FFprobe verification will activate in Milestone 2 — no download is performed yet.",
      suggestLocalImport: false,
    };
  }

  return {
    status: "unsupported_source",
    provider: PROVIDER_CATALOG.unknown,
    message:
      PROVIDER_CATALOG.unknown.unsupportedReason ??
      "Unsupported URL source. Use a direct HTTPS media file URL or import a local file.",
    suggestLocalImport: true,
  };
}
