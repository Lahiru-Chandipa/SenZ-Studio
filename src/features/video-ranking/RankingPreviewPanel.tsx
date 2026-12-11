import { Clapperboard, HelpCircle, Maximize, Play, Volume2 } from "lucide-react";
import { formatAspectLabel } from "../../lib/schemas/project";

interface RankingPreviewPanelProps {
  width?: number;
  height?: number;
  fpsLabel?: string;
}

export function RankingPreviewPanel({
  width = 1080,
  height = 1920,
  fpsLabel = "30 fps",
}: RankingPreviewPanelProps) {
  return (
    <aside
      aria-label="Preview panel"
      className="flex h-full w-full flex-col border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] lg:w-[350px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[396px]"
    >
      {/* Top Preview Header matching Screenshots 2-5 */}
      <div className="flex h-[52px] shrink-0 items-center justify-between px-4">
        <span
          title="Live composition preview will activate once local media playback is implemented"
          className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)]"
          aria-hidden="true"
        >
          <HelpCircle className="h-4 w-4" strokeWidth={1.6} />
        </span>
        <h2 className="text-[13px] leading-4 font-semibold text-[var(--text-primary)]">Preview</h2>
        <span className="w-7" aria-hidden="true" />
      </div>

      {/* Tall Rounded 9:16 Preview Stage matching Screenshots 2-5 */}
      <div className="flex min-h-0 flex-1 items-center justify-center px-5 pt-1 pb-5">
        <div className="relative flex h-full max-h-[720px] aspect-[9/16] max-w-full flex-col justify-between overflow-hidden rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-preview-frame)] shadow-2xl">
          {/* Honest Empty State (no fake working video preview) */}
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-white/12 bg-black/25">
              <Clapperboard
                className="h-5 w-5 text-[var(--text-secondary)]"
                strokeWidth={1.6}
                aria-hidden="true"
              />
            </div>
            <p className="mt-3.5 text-[13px] font-semibold text-[var(--text-primary)]">
              Preview Empty
            </p>
            <p className="mt-1 text-[11.5px] leading-4 text-[var(--text-secondary)]">
              Import local clips to preview your ranking video and SVG overlays here.
            </p>
            <span className="font-mono-code mt-3.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[10px] text-[var(--text-secondary)]">
              {formatAspectLabel(width, height)} · {width} × {height} · {fpsLabel}
            </span>
          </div>

          {/* Embedded Bottom Transport Bar matching Screenshots 2-5 */}
          <div className="shrink-0 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-3.5 pt-4 pb-3">
            <div className="flex items-center justify-between text-[var(--text-primary)]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled
                  aria-label="Play preview (unavailable)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded opacity-55 cursor-not-allowed"
                >
                  <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled
                  aria-label="Toggle preview audio (unavailable)"
                  className="inline-flex h-6 w-6 items-center justify-center rounded opacity-55 cursor-not-allowed"
                >
                  <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                </button>
                <span className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                  0:00 / 0:00
                </span>
              </div>

              <button
                type="button"
                disabled
                aria-label="Fullscreen preview (unavailable)"
                className="inline-flex h-6 w-6 items-center justify-center rounded opacity-55 cursor-not-allowed"
              >
                <Maximize className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-white/25">
              <div className="h-full w-0 rounded-full bg-white" />
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
