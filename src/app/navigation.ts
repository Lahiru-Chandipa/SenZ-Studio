import type { LucideIcon } from "lucide-react";
import {
  Columns2,
  Film,
  FolderOpen,
  HelpCircle,
  Home,
  Image,
  Mic,
  Scissors,
  Settings,
  Sparkles,
  Trophy,
} from "lucide-react";

export type AppRouteId =
  | "home"
  | "library"
  | "video-ranking"
  | "auto-clipping"
  | "full-video-editor"
  | "ai-video-generator"
  | "image-tools"
  | "voiceover-tools"
  | "split-screen"
  | "settings"
  | "help";

export type NavSectionId = "main" | "creative-tools" | "other";

export type ToolCategory = "all" | "video" | "images" | "other";

export interface NavItemDefinition {
  id: AppRouteId;
  label: string;
  section: NavSectionId;
  order: number;
  icon: LucideIcon;
  available: boolean;
  featured?: boolean;
  category?: Exclude<ToolCategory, "all">;
  /** Two-tone card headline matching reference dashboard style */
  cardTitlePrefix?: string;
  cardTitleAccent?: string;
  shortDescription: string;
  comingSoonDescription?: string;
}

export interface NavSectionConfig {
  id: NavSectionId;
  title?: string;
  order: number;
}

export interface NavSectionDefinition extends NavSectionConfig {
  items: readonly NavItemDefinition[];
}

/**
 * Single data-driven source of truth for navigation sections, tool ordering,
 * dashboard cards, and categories. Reordering items or sections only requires
 * editing this configuration.
 */
export const NAV_SECTION_CONFIGS: readonly NavSectionConfig[] = [
  { id: "main", order: 1 },
  { id: "creative-tools", title: "All Tools", order: 2 },
  { id: "other", title: "Others", order: 3 },
];

export const TOOL_CATEGORIES: readonly { id: ToolCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "video", label: "Video" },
  { id: "images", label: "Images" },
  { id: "other", label: "Other" },
];

export const NAV_ITEMS: readonly NavItemDefinition[] = [
  {
    id: "home",
    label: "Home",
    section: "main",
    order: 10,
    icon: Home,
    available: true,
    shortDescription: "Discover local creative tools and open your active workspace.",
  },
  {
    id: "library",
    label: "Library",
    section: "main",
    order: 20,
    icon: FolderOpen,
    available: false,
    shortDescription: "Browse local projects, saved drafts, and imported media assets.",
    comingSoonDescription:
      "The local Project & Media Library will manage your hybrid SQLite project registry, saved drafts, and external media links.",
  },
  {
    id: "video-ranking",
    label: "Video Ranking",
    section: "creative-tools",
    order: 10,
    icon: Trophy,
    available: true,
    featured: true,
    category: "video",
    cardTitlePrefix: "VIDEO",
    cardTitleAccent: "RANKING",
    shortDescription: "Combine videos and rank them — perfect for top lists and viral reviews",
  },
  {
    id: "auto-clipping",
    label: "Auto Clipping",
    section: "creative-tools",
    order: 20,
    icon: Scissors,
    available: false,
    category: "video",
    cardTitlePrefix: "AUTO",
    cardTitleAccent: "CLIPPING",
    shortDescription: "Find standout moments and cut long recordings into short vertical clips",
    comingSoonDescription:
      "Auto Clipping is planned as a local-first workflow to slice long recordings into ready-to-edit short clips on your Mac.",
  },
  {
    id: "full-video-editor",
    label: "Full Video Editor",
    section: "creative-tools",
    order: 30,
    icon: Film,
    available: false,
    category: "video",
    cardTitlePrefix: "FULL",
    cardTitleAccent: "VIDEO EDITOR",
    shortDescription: "Full-featured local timeline editor with multi-track clips and overlays",
    comingSoonDescription:
      "The Full Video Editor builds directly on SenZ Studio's modular microsecond timeline core and will arrive in a future milestone.",
  },
  {
    id: "ai-video-generator",
    label: "AI Video Generator",
    section: "creative-tools",
    order: 40,
    icon: Sparkles,
    available: false,
    category: "video",
    cardTitlePrefix: "GENERATE",
    cardTitleAccent: "AI VIDEOS",
    shortDescription: "Assemble structured video scenes from prompts, scripts, and storyboards",
    comingSoonDescription:
      "AI Video Generator is part of the planned creative suite and will be evaluated after the core offline editing workflow is complete.",
  },
  {
    id: "image-tools",
    label: "Image Tools",
    section: "creative-tools",
    order: 50,
    icon: Image,
    available: false,
    category: "images",
    cardTitlePrefix: "IMAGE",
    cardTitleAccent: "TOOLS",
    shortDescription: "Crop thumbnails, frame vertical stills, and design clean visual cards locally",
    comingSoonDescription:
      "Image Tools will provide fast local cropping, thumbnail framing, and overlay card preparation without leaving SenZ Studio.",
  },
  {
    id: "voiceover-tools",
    label: "Voiceover Tools",
    section: "creative-tools",
    order: 60,
    icon: Mic,
    available: false,
    category: "other",
    cardTitlePrefix: "VOICEOVER",
    cardTitleAccent: "TOOLS",
    shortDescription: "Record, trim, and align local narration tracks with ranking transitions",
    comingSoonDescription:
      "Voiceover Tools will bring local microphone capture, waveform trimming, and volume ducking directly into your workspace.",
  },
  {
    id: "split-screen",
    label: "Split Screen",
    section: "creative-tools",
    order: 70,
    icon: Columns2,
    available: false,
    category: "video",
    cardTitlePrefix: "SPLIT",
    cardTitleAccent: "SCREEN",
    shortDescription: "Combine side-by-side or stacked comparison videos with synced audio",
    comingSoonDescription:
      "Split Screen will let you pair dual videos in matched comparison layouts with independent local audio control.",
  },
  {
    id: "settings",
    label: "Settings",
    section: "other",
    order: 10,
    icon: Settings,
    available: false,
    shortDescription: "Configure project folders, local FFmpeg paths, and editor preferences.",
    comingSoonDescription:
      "Settings will expose your global app.db preferences, default project directory, cache management, and local FFmpeg/FFprobe paths.",
  },
  {
    id: "help",
    label: "Help",
    section: "other",
    order: 20,
    icon: HelpCircle,
    available: false,
    shortDescription: "Keyboard shortcuts, offline workflow guides, and macOS diagnostics.",
    comingSoonDescription:
      "Help will provide an offline reference for editing shortcuts, project backup recovery, and local system checks.",
  },
];

export const NAV_SECTIONS: readonly NavSectionDefinition[] = [...NAV_SECTION_CONFIGS]
  .sort((a, b) => a.order - b.order)
  .map((section) => ({
    ...section,
    items: NAV_ITEMS.filter((item) => item.section === section.id).sort(
      (a, b) => a.order - b.order,
    ),
  }));

export const CREATIVE_TOOL_ITEMS: readonly NavItemDefinition[] = NAV_ITEMS.filter(
  (item) => item.section === "creative-tools",
).sort((a, b) => a.order - b.order);

const VALID_ROUTE_IDS = new Set<string>(NAV_ITEMS.map((item) => item.id));

export function isAppRouteId(value: string): value is AppRouteId {
  return VALID_ROUTE_IDS.has(value);
}

export function getNavItemById(id: AppRouteId): NavItemDefinition {
  const found = NAV_ITEMS.find((item) => item.id === id);
  if (found) {
    return found;
  }
  return {
    id: "home",
    label: "Home",
    section: "main",
    order: 10,
    icon: Home,
    available: true,
    shortDescription: "Discover local creative tools and open your active workspace.",
  };
}
