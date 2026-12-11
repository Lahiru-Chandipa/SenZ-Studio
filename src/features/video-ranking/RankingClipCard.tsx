import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Maximize,
  MoreVertical,
  Play,
  Trash2,
  Volume2,
} from "lucide-react";
import { SliderBar } from "../../components/ui/SliderBar";
import { formatDurationSecondsUs, formatTimecodeUs } from "../../lib/schemas/media";
import { ClipImportSection, type ClipSelectedMedia } from "./ClipImportSection";

type ClipConfigTabId =
  | "video-title"
  | "number-appearance"
  | "size-position"
  | "voiceover"
  | "animation-transition"
  | "sound-effect";

const CLIP_CONFIG_TABS: readonly { id: ClipConfigTabId; label: string }[] = [
  { id: "video-title", label: "Video Title" },
  { id: "number-appearance", label: "Number Appearance" },
  { id: "size-position", label: "Size & Position" },
  { id: "voiceover", label: "Voiceover" },
  { id: "animation-transition", label: "Animation & Transition" },
  { id: "sound-effect", label: "Sound Effect" },
];

const TIMELINE_TICKS = ["0.0s", "1.0s", "2.0s", "3.0s", "4.0s", "5.0s", "6.0s", "7.0s"] as const;

const POSITION_SLIDERS = ["Top", "Right", "Left", "Bottom"] as const;

interface RankingClipCardProps {
  rankNumber: number;
  defaultExpanded?: boolean;
}

export function RankingClipCard({
  rankNumber,
  defaultExpanded = true,
}: RankingClipCardProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [activeTab, setActiveTab] = useState<ClipConfigTabId>("size-position");
  const [selectedMedia, setSelectedMedia] = useState<ClipSelectedMedia | null>(null);

  const probedDurationUs = selectedMedia?.duration_us ?? null;
  const endAtDisplay = probedDurationUs !== null ? formatDurationSecondsUs(probedDurationUs) : "0.0s";
  const monitorTimecode =
    probedDurationUs !== null ? `0:00 / ${formatTimecodeUs(probedDurationUs)}` : "0:00 / 0:00";

  return (
    <article
      aria-label={`Video Rank ${rankNumber}`}
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)]"
    >
      {/* Card Header matching Screenshots 2 & 4 */}
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex items-center gap-2 rounded-[6px] py-0.5 pr-2 text-left text-[12.5px] font-semibold text-[var(--text-primary)] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
        >
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.7} aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.7} aria-hidden="true" />
          )}
          <span>Video Rank {rankNumber}</span>
        </button>

        <div className="flex items-center gap-1 text-[var(--text-muted)]">
          <button
            type="button"
            disabled
            aria-label={`Delete Video Rank ${rankNumber} (unavailable)`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] opacity-60 cursor-not-allowed"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled
            aria-label={`Move Video Rank ${rankNumber} up (unavailable)`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] opacity-60 cursor-not-allowed"
          >
            <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled
            aria-label={`Move Video Rank ${rankNumber} down (unavailable)`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] opacity-60 cursor-not-allowed"
          >
            <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.65} aria-hidden="true" />
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="space-y-4 border-t border-[var(--border-subtle)] px-4 pt-4 pb-4">
          {/* Dual Media Import Section: URL Import + Local File Import */}
          <ClipImportSection
            rankNumber={rankNumber}
            selectedMedia={selectedMedia}
            onMediaSelected={setSelectedMedia}
          />

          {/* Centered Compact Clip Monitor matching Screenshot 5 */}
          <div className="mx-auto flex aspect-[16/10] w-full max-w-[300px] flex-col justify-between overflow-hidden rounded-[8px] border border-[var(--border-subtle)] bg-[#06080f] shadow-inner">
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-4 text-center">
              <Clapperboard
                className="h-5 w-5 text-[var(--text-muted)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <span className="max-w-full truncate text-[11px] font-medium text-[var(--text-secondary)]">
                {selectedMedia ? selectedMedia.display_name : "No clip loaded"}
              </span>
              <span className="font-mono-code text-[10px] text-[var(--text-muted)]">
                {selectedMedia ? selectedMedia.summary : "Clip info · — × —"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 bg-black/55 px-2.5 py-1.5 text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                <Play className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                <span className="font-mono-code text-[10px]">{monitorTimecode}</span>
              </div>
              <div className="flex items-center gap-2">
                <Volume2 className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                <Maximize className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                <MoreVertical className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
              </div>
            </div>
          </div>

          {/* Start at / End at + Volume controls row matching Screenshot 5 */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[var(--status-success)]"
                />
                <span className="text-[var(--text-secondary)]">Start at</span>
                <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                  0.0s
                </span>
              </div>

              <div className="inline-flex items-center gap-2 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[11px]">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[var(--status-danger)]"
                />
                <span className="text-[var(--text-secondary)]">End at</span>
                <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                  {endAtDisplay}
                </span>
              </div>
            </div>

            <div className="flex min-w-[200px] items-center gap-2.5 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 text-[11px]">
              <Volume2
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                strokeWidth={1.65}
                aria-hidden="true"
              />
              <span className="shrink-0 text-[var(--text-secondary)]">Volume</span>
              <div className="w-24">
                <SliderBar percent={100} ariaLabel={`Clip ${rankNumber} volume (placeholder)`} />
              </div>
            </div>
          </div>

          {/* Trimming Timeline Strip matching Screenshot 5 */}
          <div
            aria-label={`Video Rank ${rankNumber} trimming timeline placeholder`}
            className="relative h-[74px] overflow-hidden rounded-[8px] border border-[var(--border-subtle)] bg-[#05070d]"
          >
            {/* Tick Ruler */}
            <div className="flex h-6 items-start justify-between border-b border-white/5 px-3 pt-1">
              {TIMELINE_TICKS.map((tick) => (
                <div key={tick} className="flex flex-col items-center">
                  <span className="h-1.5 w-px bg-white/15" aria-hidden="true" />
                  <span className="font-mono-code mt-0.5 text-[9.5px] text-[var(--text-muted)]">
                    {tick}
                  </span>
                </div>
              ))}
            </div>

            {/* Yellow Start Trim Marker (left) */}
            <div className="pointer-events-none absolute top-0 bottom-0 left-3 flex flex-col items-center">
              <span className="font-mono-code rounded-[3px] bg-[var(--trim-start-color)] px-1 py-0.5 text-[8.5px] leading-none font-bold text-[#090a0d]">
                IN
              </span>
              <span className="w-[2px] flex-1 bg-[var(--trim-start-color)]" />
            </div>

            {/* Red End Trim Marker (right) */}
            <div className="pointer-events-none absolute top-0 right-3 bottom-0 flex flex-col items-center">
              <span className="h-0 w-0 border-x-[4px] border-t-[6px] border-x-transparent border-t-[var(--trim-end-color)]" />
              <span className="w-[2px] flex-1 bg-[var(--trim-end-color)]" />
            </div>
          </div>

          {/* Sound Effect Cue Chip matching Screenshot 5 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
              <span>No SFX attached</span>
              <span className="font-mono-code text-[10px] text-[var(--text-muted)]">0.0s</span>
            </span>
          </div>

          {/* 6 Horizontal Clip Configuration Tabs matching Screenshot 5 */}
          <div>
            <div
              role="tablist"
              aria-label={`Video Rank ${rankNumber} settings tabs`}
              className="flex items-center gap-4 overflow-x-auto border-b border-[var(--border-subtle)]"
            >
              {CLIP_CONFIG_TABS.map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.id)}
                    className={[
                      "relative shrink-0 pb-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
                      isSelected
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    ].join(" ")}
                  >
                    {tab.label}
                    {isSelected ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--accent-primary-bright)]"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Active Tab Panel Content */}
            <div role="tabpanel" className="pt-3.5">
              {activeTab === "size-position" ? (
                <div>
                  <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                    Video Position
                  </span>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {POSITION_SLIDERS.map((edge) => (
                      <div
                        key={edge}
                        className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5"
                      >
                        <div className="mb-2 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[var(--text-primary)]">{edge}</span>
                          <span className="font-mono-code text-[var(--text-secondary)]">0</span>
                        </div>
                        <SliderBar
                          percent={6}
                          ariaLabel={`${edge} video position offset (placeholder)`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {activeTab === "video-title" ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Clip Title Overlay
                    </span>
                    <span className="mt-1 block text-[12px] text-[var(--text-muted)]">
                      Enter clip caption (editing upcoming)
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Text Styling
                    </span>
                    <span className="mt-1 block text-[12px] text-[var(--text-muted)]">
                      Shared SVG font, color & shadow controls
                    </span>
                  </div>
                </div>
              ) : null}

              {activeTab === "number-appearance" ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Rank Label
                    </span>
                    <span className="font-mono-code mt-1 block text-[13px] font-bold text-[var(--track-ranking)]">
                      {rankNumber}.
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Badge Color & Stroke
                    </span>
                    <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                      Preset palette (planned)
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Badge Size
                    </span>
                    <div className="mt-1.5">
                      <SliderBar percent={50} ariaLabel="Rank badge size (placeholder)" />
                    </div>
                  </div>
                </div>
              ) : null}

              {activeTab === "voiceover" ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Local Voiceover Track
                    </span>
                    <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                      Attach local WAV/MP3 narration (planned)
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        Voiceover Volume
                      </span>
                      <span className="font-mono-code text-[var(--text-muted)]">100%</span>
                    </div>
                    <SliderBar percent={100} ariaLabel="Voiceover volume (placeholder)" />
                  </div>
                </div>
              ) : null}

              {activeTab === "animation-transition" ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Entrance Animation
                    </span>
                    <span className="mt-1 block text-[12px] text-[var(--text-muted)]">
                      Pop / Slide / Fade presets (planned)
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Clip Transition
                    </span>
                    <span className="mt-1 block text-[12px] text-[var(--text-muted)]">
                      Crossfade / Slide / Wipe / Dip to Black
                    </span>
                  </div>
                </div>
              ) : null}

              {activeTab === "sound-effect" ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Local SFX File
                    </span>
                    <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
                      Select whoosh or impact SFX
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                      Trigger Offset
                    </span>
                    <span className="font-mono-code mt-1 block text-[12px] text-[var(--text-muted)]">
                      0.0s
                    </span>
                  </div>
                  <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--text-secondary)]">SFX Gain</span>
                      <span className="font-mono-code text-[var(--text-muted)]">80%</span>
                    </div>
                    <SliderBar percent={80} ariaLabel="Sound effect volume (placeholder)" />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </article>
  );
}
