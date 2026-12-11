import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  Redo2,
  Smile,
  Undo2,
} from "lucide-react";
import { SliderBar } from "../../components/ui/SliderBar";
import { ToggleSwitch } from "../../components/ui/ToggleSwitch";

interface RankingTitleSectionProps {
  title: string;
  onTitleChange: (next: string) => void;
  disabled?: boolean;
}

export function RankingTitleSection({
  title,
  onTitleChange,
  disabled = false,
}: RankingTitleSectionProps) {
  return (
    <section
      aria-labelledby="ranking-title-heading"
      className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4"
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-3">
        <h2
          id="ranking-title-heading"
          className="text-[12.5px] leading-4 font-semibold text-[var(--text-primary)]"
        >
          Video Ranking Title
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">Drag Title</span>
          <ToggleSwitch checked={false} disabled ariaLabel="Drag Title (unavailable)" />
        </div>
      </div>

      {/* Formatting toolbar row matching Screenshots 2 & 3 */}
      <div
        aria-label="Title formatting controls (placeholder)"
        className="mt-3 flex flex-wrap items-center gap-2"
      >
        {/* Font family + Font size pill */}
        <div className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1 py-0.5 text-[11px] text-[var(--text-primary)]">
          <button
            type="button"
            disabled
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-bold cursor-not-allowed opacity-85"
          >
            <span>Archivo Black</span>
            <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
          </button>
          <span className="h-3.5 w-px bg-[var(--border-strong)]" aria-hidden="true" />
          <button
            type="button"
            disabled
            className="font-mono-code inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] cursor-not-allowed opacity-85"
          >
            <span>28px</span>
            <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" aria-hidden="true" />
          </button>
        </div>

        {/* Bold & Italic pill */}
        <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
          <button
            type="button"
            disabled
            aria-label="Bold (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full font-bold cursor-not-allowed opacity-85"
          >
            B
          </button>
          <button
            type="button"
            disabled
            aria-label="Italic (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full italic font-serif cursor-not-allowed opacity-85"
          >
            I
          </button>
        </div>

        {/* Alignment pill */}
        <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[var(--text-secondary)]">
          <button
            type="button"
            disabled
            aria-label="Align left (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full cursor-not-allowed opacity-85"
          >
            <AlignLeft className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled
            aria-label="Align center (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full cursor-not-allowed opacity-85"
          >
            <AlignCenter className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled
            aria-label="Align right (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full cursor-not-allowed opacity-85"
          >
            <AlignRight className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        {/* Color swatch + Highlight T + Emoji pill */}
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1">
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 rounded-full border border-white/60 bg-transparent"
          />
          <span
            aria-hidden="true"
            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] bg-white text-[9px] font-bold text-[#0b0e18]"
          >
            T
          </span>
          <Smile
            className="h-3.5 w-3.5 text-[var(--track-ranking)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </div>

        {/* Undo / Redo pill */}
        <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-input)] px-1.5 py-0.5 text-[var(--text-secondary)]">
          <button
            type="button"
            disabled
            aria-label="Undo title edit (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full cursor-not-allowed opacity-75"
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled
            aria-label="Redo title edit (unavailable)"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full cursor-not-allowed opacity-75"
          >
            <Redo2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Large Title Input Area */}
      <div className="mt-4 border-b border-[var(--border-subtle)] pb-3">
        <input
          type="text"
          aria-label="Video Ranking Title"
          value={title}
          disabled={disabled}
          onChange={(event) => onTitleChange(event.target.value)}
          placeholder="Enter ranking title..."
          maxLength={200}
          className="w-full bg-transparent text-[20px] leading-7 font-bold tracking-[-0.01em] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-60"
        />
      </div>

      {/* Title Stroke slider row */}
      <div className="mt-3.5">
        <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
          Title Stroke
        </span>
        <div className="mt-2 flex max-w-[330px] items-center gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2">
          <span
            aria-hidden="true"
            className="h-4 w-4 shrink-0 rounded-full border border-white/55 bg-transparent"
          />
          <SliderBar percent={14} ariaLabel="Title stroke width (placeholder)" />
        </div>
      </div>
    </section>
  );
}
