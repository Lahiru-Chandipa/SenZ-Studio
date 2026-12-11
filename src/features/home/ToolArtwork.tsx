import type { AppRouteId } from "../../app/navigation";

interface ToolArtworkProps {
  toolId: AppRouteId;
}

export function ToolArtwork({ toolId }: ToolArtworkProps) {
  switch (toolId) {
    case "video-ranking":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#131726]"
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 22% 30%, rgba(59,91,255,0.22), transparent 55%), radial-gradient(circle at 82% 70%, rgba(245,158,11,0.16), transparent 55%)",
            }}
          />

          {/* Connecting flow lines from 3 input clips to vertical ranked output */}
          <svg
            viewBox="0 0 360 190"
            className="pointer-events-none absolute inset-0 h-full w-full"
            fill="none"
          >
            <path
              d="M172 64 C205 64, 206 95, 232 95"
              stroke="rgba(91,130,255,0.55)"
              strokeWidth="1.4"
            />
            <path
              d="M172 95 L232 95"
              stroke="rgba(91,130,255,0.75)"
              strokeWidth="1.4"
            />
            <path
              d="M172 126 C205 126, 206 95, 232 95"
              stroke="rgba(91,130,255,0.55)"
              strokeWidth="1.4"
            />
          </svg>

          <div className="relative flex h-full w-full items-center justify-between px-4 py-3">
            {/* Left stacked source clips */}
            <div className="flex items-center">
              <div className="z-30 h-[116px] w-[58px] overflow-hidden rounded-[6px] border border-white/15 bg-gradient-to-b from-[#1e3a8a] via-[#172554] to-[#0f172a] p-1.5 shadow-lg">
                <div className="h-full w-full rounded-[4px] bg-gradient-to-tr from-[#2563eb]/50 to-[#38bdf8]/30 p-1.5 flex flex-col justify-between">
                  <span className="h-3 w-3 rounded-full bg-white/80" />
                  <div className="space-y-1">
                    <div className="h-1.5 w-8 rounded bg-white/75" />
                    <div className="h-1 w-5 rounded bg-white/45" />
                  </div>
                </div>
              </div>
              <div className="-ml-3 z-20 h-[106px] w-[54px] overflow-hidden rounded-[6px] border border-white/12 bg-gradient-to-b from-[#312e81] via-[#1e1b4b] to-[#0f172a] p-1.5 shadow-lg">
                <div className="h-full w-full rounded-[4px] bg-gradient-to-tr from-[#6366f1]/45 to-[#a855f7]/35 p-1.5 flex flex-col justify-end gap-1">
                  <div className="h-1.5 w-7 rounded bg-white/65" />
                  <div className="h-1 w-4 rounded bg-white/35" />
                </div>
              </div>
              <div className="-ml-3 z-10 h-[94px] w-[50px] overflow-hidden rounded-[6px] border border-white/10 bg-gradient-to-b from-[#064e3b] via-[#065f46] to-[#0b1320] p-1.5 shadow-lg">
                <div className="h-full w-full rounded-[4px] bg-gradient-to-tr from-[#10b981]/40 to-[#34d399]/25" />
              </div>
            </div>

            {/* Right tall 9:16 final ranking preview card */}
            <div className="flex h-[142px] w-[88px] flex-col overflow-hidden rounded-[8px] border border-white/15 bg-[#090c14] shadow-2xl">
              <div className="bg-[#090c14] px-2 pt-2 pb-1.5 text-center">
                <div className="text-[7px] leading-[9px] font-extrabold tracking-tight text-white">
                  Ranking The Best
                </div>
                <div className="text-[7px] leading-[9px] font-extrabold text-[#f59e0b]">
                  Top 3 Highlights
                </div>
              </div>
              <div className="relative flex-1 bg-gradient-to-br from-[#1d4ed8]/60 via-[#0f172a] to-[#0284c7]/40 p-1.5">
                <div className="flex flex-col gap-1">
                  <span className="font-mono-code w-fit rounded bg-black/55 px-1 text-[8px] font-black text-[#ef4444]">
                    1.
                  </span>
                  <span className="font-mono-code w-fit rounded bg-black/55 px-1 text-[8px] font-black text-[#f59e0b]">
                    2.
                  </span>
                  <span className="font-mono-code w-fit rounded bg-black/55 px-1 text-[8px] font-black text-[#facc15]">
                    3.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      );

    case "auto-clipping":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#121624]"
        >
          <svg
            viewBox="0 0 360 190"
            className="pointer-events-none absolute inset-0 h-full w-full"
            fill="none"
          >
            <path
              d="M72 86 C72 44, 175 44, 232 44"
              stroke="rgba(91,130,255,0.55)"
              strokeWidth="1.4"
            />
          </svg>
          <div className="relative flex h-full w-full items-center justify-between px-4 py-3">
            {/* Horizontal filmstrip */}
            <div className="flex items-center gap-1 rounded-[7px] border border-white/12 bg-[#0b0e18] p-1.5 shadow-lg">
              <div className="h-[64px] w-[42px] rounded-[4px] bg-gradient-to-br from-[#334155] to-[#0f172a]" />
              <div className="h-[64px] w-[42px] rounded-[4px] border border-[#3b5bff]/70 bg-gradient-to-br from-[#1d4ed8]/65 to-[#1e293b]" />
              <div className="h-[64px] w-[42px] rounded-[4px] bg-gradient-to-br from-[#475569] to-[#0f172a]" />
              <div className="h-[64px] w-[36px] rounded-[4px] bg-gradient-to-br from-[#1e293b] to-[#0f172a]" />
            </div>

            {/* Cropped vertical highlight output */}
            <div className="flex h-[142px] w-[84px] flex-col justify-between overflow-hidden rounded-[8px] border border-white/15 bg-gradient-to-b from-[#1e293b] via-[#0f172a] to-[#090c14] p-2 shadow-2xl">
              <div className="flex items-center justify-between">
                <span className="rounded bg-[#3b5bff]/85 px-1.5 py-0.5 text-[7px] font-bold text-white">
                  CLIP
                </span>
                <span className="font-mono-code text-[7px] text-white/70">0:14</span>
              </div>
              <div className="rounded bg-black/65 px-1.5 py-1 text-center text-[7px] leading-[9px] font-bold text-white">
                Key Highlight Cut
              </div>
            </div>
          </div>
        </div>
      );

    case "ai-video-generator":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#0f1322]"
        >
          <div className="flex h-full w-full items-center justify-center gap-2 px-2 py-2.5">
            <div className="h-[112px] w-10 rounded-[6px] bg-gradient-to-b from-[#1e293b] to-[#0b0e18] opacity-55" />
            <div className="relative flex h-full flex-1 flex-col justify-between overflow-hidden rounded-[8px] border border-white/15 bg-[#120f24] p-3 shadow-2xl">
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(circle at 30% 25%, rgba(139,92,246,0.55), transparent 58%), radial-gradient(circle at 75% 75%, rgba(244,63,94,0.45), transparent 55%)",
                }}
              />
              <div className="relative flex items-center justify-between">
                <span className="rounded-full border border-white/15 bg-black/40 px-2 py-0.5 text-[8px] font-semibold text-white/90">
                  Scene 01
                </span>
                <span className="h-2 w-2 rounded-full bg-[#a855f7]" />
              </div>
              <div className="relative space-y-1">
                <div className="h-1.5 w-24 rounded bg-white/80" />
                <div className="h-1.5 w-16 rounded bg-white/40" />
              </div>
            </div>
            <div className="h-[112px] w-10 rounded-[6px] bg-gradient-to-b from-[#1e293b] to-[#0b0e18] opacity-55" />
          </div>
        </div>
      );

    case "full-video-editor":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#141724]"
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(125deg, #27201a 0%, #151926 52%, #1d2842 100%)",
            }}
          />
          {/* Floating NLE timeline panel on lower-right matching reference */}
          <div className="absolute right-3 bottom-3 left-14 rounded-[8px] border border-white/15 bg-[#0b0e18]/92 p-2.5 shadow-2xl">
            <div className="mb-1.5 flex items-center justify-between font-mono-code text-[8px] text-[var(--text-muted)]">
              <span>00s</span>
              <span>10s</span>
              <span>20s</span>
              <span>30s</span>
            </div>
            <div className="relative space-y-1.5">
              <div className="grid grid-cols-4 gap-1">
                <div className="h-7 rounded-[3px] bg-gradient-to-r from-[#3b5bff]/65 to-[#1d4ed8]/65" />
                <div className="h-7 rounded-[3px] bg-gradient-to-r from-[#4f46e5]/55 to-[#3b5bff]/55" />
                <div className="h-7 rounded-[3px] bg-gradient-to-r from-[#2563eb]/65 to-[#0284c7]/55" />
                <div className="h-7 rounded-[3px] bg-gradient-to-r from-[#1e3a8a]/75 to-[#1e293b]" />
              </div>
              <div className="h-2.5 w-4/5 rounded-[2px] bg-[#10b981]/35 border border-[#10b981]/40" />
              <div className="absolute -top-2 bottom-0 left-[46%] w-[1.5px] bg-[#10b981]" />
            </div>
          </div>
        </div>
      );

    case "image-tools":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#111524] p-2.5"
        >
          <div className="grid h-full w-full grid-cols-12 gap-2">
            <div className="col-span-4 flex flex-col gap-2">
              <div className="flex-1 rounded-[6px] bg-gradient-to-br from-[#0ea5e9]/45 to-[#1e3a8a]/65 border border-white/10" />
              <div className="h-8 rounded-[6px] bg-gradient-to-r from-[#f59e0b]/45 to-[#ea580c]/45 border border-white/10" />
            </div>
            <div className="col-span-5 relative rounded-[6px] border border-dashed border-[#06b6d4]/60 bg-gradient-to-br from-[#1e293b] to-[#0f172a] p-2">
              <div className="grid h-full w-full grid-cols-3 grid-rows-3 opacity-35">
                <div className="border-r border-b border-white/30" />
                <div className="border-r border-b border-white/30" />
                <div className="border-b border-white/30" />
                <div className="border-r border-b border-white/30" />
                <div className="border-r border-b border-white/30" />
                <div className="border-b border-white/30" />
                <div className="border-r border-white/30" />
                <div className="border-r border-white/30" />
                <div />
              </div>
            </div>
            <div className="col-span-3 flex flex-col gap-2">
              <div className="h-12 rounded-[6px] bg-gradient-to-br from-[#8b5cf6]/50 to-[#312e81]/60 border border-white/10" />
              <div className="flex-1 rounded-[6px] bg-gradient-to-br from-[#10b981]/40 to-[#064e3b]/60 border border-white/10" />
            </div>
          </div>
        </div>
      );

    case "voiceover-tools":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#111524] px-5 py-4"
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 50%, rgba(16,185,129,0.2), transparent 60%)",
            }}
          />
          <div className="relative flex h-full flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="rounded-full border border-[#10b981]/35 bg-[#10b981]/15 px-2 py-0.5 text-[9px] font-semibold text-[#34d399]">
                Studio Audio
              </span>
              <span className="font-mono-code text-[9px] text-[var(--text-muted)]">-6.0 dB</span>
            </div>
            <div className="flex h-16 items-center justify-center gap-1.5">
              {[22, 46, 70, 95, 62, 84, 100, 74, 52, 88, 60, 38, 72, 48, 28, 64, 42, 24].map(
                (height, idx) => (
                  <span
                    key={idx}
                    className="w-1.5 rounded-full bg-gradient-to-t from-[#059669] to-[#34d399]"
                    style={{ height: `${height}%` }}
                  />
                ),
              )}
            </div>
          </div>
        </div>
      );

    case "split-screen":
      return (
        <div
          aria-hidden="true"
          className="relative aspect-[16/8.6] w-full overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[#111524]"
        >
          <div className="grid h-full w-full grid-cols-2">
            <div className="bg-gradient-to-br from-[#f59e0b]/35 via-[#1e293b] to-[#0f172a] p-3 flex flex-col justify-end">
              <span className="font-mono-code w-fit rounded bg-black/50 px-1.5 py-0.5 text-[8px] text-white/80">
                CLIP A
              </span>
            </div>
            <div className="bg-gradient-to-bl from-[#3b5bff]/40 via-[#172554] to-[#090c14] p-3 flex flex-col items-end justify-end">
              <span className="font-mono-code w-fit rounded bg-black/50 px-1.5 py-0.5 text-[8px] text-white/80">
                CLIP B
              </span>
            </div>
          </div>
          {/* Vertical split divider & central blue handle matching bottom-center reference */}
          <div className="absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/75" />
          <div className="absolute top-1/2 left-1/2 flex h-6 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[10px] font-bold text-white shadow-lg">
            ‹›
          </div>
        </div>
      );

    default:
      return (
        <div
          aria-hidden="true"
          className="aspect-[16/8.6] w-full rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-panel)]"
        />
      );
  }
}
