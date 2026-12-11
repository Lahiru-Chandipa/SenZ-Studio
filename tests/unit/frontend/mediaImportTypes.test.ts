import { describe, expect, it } from "vitest";
import { PROVIDER_CATALOG, classifyMediaUrl } from "../../../src/features/video-ranking/mediaImportTypes";

describe("classifyMediaUrl (pure local URL classification)", () => {
  it("returns empty status for blank input", () => {
    const result = classifyMediaUrl("   ");
    expect(result.status).toBe("empty");
    expect(result.provider).toBeNull();
  });

  it("rejects malformed URLs", () => {
    const result = classifyMediaUrl("not a valid url");
    expect(result.status).toBe("invalid_syntax");
    expect(result.provider).toBeNull();
  });

  it("recognizes valid direct HTTPS media URLs without claiming download completed", () => {
    const mp4 = classifyMediaUrl("https://cdn.example.com/media/clip-01.mp4?token=abc");
    expect(mp4.status).toBe("direct_media_ready_for_backend");
    expect(mp4.provider?.id).toBe("direct_media_url");
    expect(mp4.provider?.supportsDownload).toBe(true);
    expect(mp4.message).toContain("Milestone 2");

    const png = classifyMediaUrl("https://assets.example.org/banner.PNG");
    expect(png.status).toBe("direct_media_ready_for_backend");
    expect(png.provider?.id).toBe("direct_media_url");
  });

  it("blocks non-HTTPS schemes including http, file, data, and javascript", () => {
    const blockedUrls = [
      "http://example.com/clip.mp4",
      "file:///Users/test/clip.mp4",
      "data:video/mp4;base64,AAAA",
      "javascript:alert(1)",
    ];

    for (const url of blockedUrls) {
      const result = classifyMediaUrl(url);
      expect(result.status).toBe("blocked_protocol_or_host");
      expect(result.suggestLocalImport).toBe(true);
    }
  });

  it("blocks loopback, localhost, RFC1918 private, and link-local SSRF targets", () => {
    const privateUrls = [
      "https://localhost/clip.mp4",
      "https://sub.localhost/clip.mp4",
      "https://127.0.0.1/clip.mp4",
      "https://10.0.0.5/clip.mp4",
      "https://172.16.0.1/clip.mp4",
      "https://172.31.255.254/clip.mp4",
      "https://192.168.1.25/clip.mp4",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/clip.mp4",
    ];

    for (const url of privateUrls) {
      const result = classifyMediaUrl(url);
      expect(result.status).toBe("blocked_protocol_or_host");
      expect(result.suggestLocalImport).toBe(true);
    }
  });

  it("recognizes restricted platforms honestly and suggests local file import", () => {
    const platformCases = [
      { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", expectedId: "youtube" },
      { url: "https://youtu.be/dQw4w9WgXcQ", expectedId: "youtube" },
      { url: "https://www.tiktok.com/@creator/video/1234567890", expectedId: "tiktok" },
      { url: "https://www.instagram.com/reel/abc123/", expectedId: "instagram" },
    ] as const;

    for (const testCase of platformCases) {
      const result = classifyMediaUrl(testCase.url);
      expect(result.status).toBe("platform_unsupported");
      expect(result.provider?.id).toBe(testCase.expectedId);
      expect(result.provider?.supportsDownload).toBe(false);
      expect(result.suggestLocalImport).toBe(true);
    }
  });

  it("marks unrecognized HTTPS webpage URLs as unsupported and suggests local import", () => {
    const result = classifyMediaUrl("https://example.com/articles/top-10-clips");
    expect(result.status).toBe("unsupported_source");
    expect(result.provider?.id).toBe("unknown");
    expect(result.suggestLocalImport).toBe(true);
  });

  it("declares explicit provider capabilities for every catalog entry", () => {
    expect(PROVIDER_CATALOG.direct_media_url.supportsDownload).toBe(true);
    expect(PROVIDER_CATALOG.youtube.supportsDownload).toBe(false);
    expect(PROVIDER_CATALOG.tiktok.supportsDownload).toBe(false);
    expect(PROVIDER_CATALOG.instagram.supportsDownload).toBe(false);
  });
});
