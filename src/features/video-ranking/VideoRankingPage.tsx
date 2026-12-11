import { History, Plus, Save, Sparkles } from "lucide-react";
import { GeneralSettingsSection } from "./GeneralSettingsSection";
import { PlaybackOrderSection } from "./PlaybackOrderSection";
import { RankingClipCard } from "./RankingClipCard";
import { RankingPreviewPanel } from "./RankingPreviewPanel";
import { RankingTitleSection } from "./RankingTitleSection";

export function VideoRankingPage() {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-app)] lg:flex-row">
      {/* Central Scrollable Editor Column (Screenshots 2-5 as one continuous interface) */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar matching Screenshots 2-5 */}
        <header className="flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] px-5">
          <h1 className="text-[14px] leading-5 font-semibold text-[var(--text-primary)]">
            Video Ranking
          </h1>

          <button
            type="button"
            disabled
            title="Project history activates once hybrid SQLite storage is implemented"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5 text-[11.5px] font-medium text-[var(--accent-primary-bright)] opacity-75 cursor-not-allowed"
          >
            <History className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span>Recently Created</span>
          </button>
        </header>

        {/* Continuous Scrollable Editor Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mx-auto flex max-w-[780px] flex-col gap-4 pb-8">
            {/* 1. Video Ranking Title & Formatting Toolbar */}
            <RankingTitleSection />

            {/* 2. General Setting */}
            <GeneralSettingsSection />

            {/* 3. Playback Order */}
            <PlaybackOrderSection />

            {/* 4. Individual Ranking Clip Cards */}
            <div className="flex flex-col gap-4">
              <RankingClipCard rankNumber={1} defaultExpanded />
              <RankingClipCard rankNumber={2} defaultExpanded={false} />
            </div>

            {/* 5. Add More Video (Full-width dashed action bar matching Screenshot 5) */}
            <button
              type="button"
              disabled
              title="Adding clips activates once local media import is implemented"
              className="flex w-full items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--border-dashed)] bg-[var(--bg-panel)]/70 py-3.5 text-[12.5px] font-medium text-[var(--accent-primary-bright)] opacity-70 cursor-not-allowed"
            >
              <Plus className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
              <span>Add More Video</span>
            </button>

            {/* 6. Save as Draft & 7. Generate Video Ranking (Bottom Action Bar matching Screenshot 5) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled
                title="Saving drafts activates once hybrid SQLite storage is implemented"
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[var(--accent-primary)] px-4 text-[12.5px] font-semibold text-white opacity-60 cursor-not-allowed"
              >
                <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Save as Draft</span>
              </button>

              <button
                type="button"
                disabled
                title="Video export activates once the local FFmpeg render pipeline is implemented"
                style={{ background: "var(--accent-gradient)" }}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] px-5 text-[12.5px] font-semibold text-white shadow-lg opacity-60 cursor-not-allowed"
              >
                <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Generate Video Ranking</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed Right-Side Live Preview Panel */}
      <RankingPreviewPanel />
    </div>
  );
}
