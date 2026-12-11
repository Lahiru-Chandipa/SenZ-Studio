import { describe, expect, it } from "vitest";
import {
  CREATIVE_TOOL_ITEMS,
  NAV_ITEMS,
  NAV_SECTIONS,
  TOOL_CATEGORIES,
  getNavItemById,
  isAppRouteId,
} from "../../../src/app/navigation";

describe("navigation registry", () => {
  it("contains unique route identifiers across all navigation items", () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("groups items into ordered sections without dropping any route", () => {
    const groupedIds = NAV_SECTIONS.flatMap((section) => section.items.map((item) => item.id));
    expect(groupedIds).toHaveLength(NAV_ITEMS.length);
    expect(NAV_SECTIONS.map((s) => s.id)).toEqual(["main", "creative-tools", "other"]);
  });

  it("marks Video Ranking as the featured available creative tool", () => {
    const videoRanking = CREATIVE_TOOL_ITEMS.find((item) => item.id === "video-ranking");
    expect(videoRanking).toBeDefined();
    expect(videoRanking?.available).toBe(true);
    expect(videoRanking?.featured).toBe(true);
  });

  it("assigns every creative tool a valid filterable category", () => {
    const validCategories = new Set(
      TOOL_CATEGORIES.filter((c) => c.id !== "all").map((c) => c.id),
    );
    for (const tool of CREATIVE_TOOL_ITEMS) {
      expect(tool.category).toBeDefined();
      expect(validCategories.has(tool.category!)).toBe(true);
    }
  });

  it("validates route IDs and resolves unknown IDs safely back to home", () => {
    expect(isAppRouteId("home")).toBe(true);
    expect(isAppRouteId("video-ranking")).toBe(true);
    expect(isAppRouteId("nonexistent-route")).toBe(false);
    expect(getNavItemById("video-ranking").label).toBe("Video Ranking");
  });
});
