import type { NavItemDefinition } from "../../app/navigation";
import { ToolArtwork } from "./ToolArtwork";

interface ToolCardProps {
  tool: NavItemDefinition;
  onOpen: () => void;
}

export function ToolCard({ tool, onOpen }: ToolCardProps) {
  const prefix = tool.cardTitlePrefix ?? tool.label.toUpperCase();
  const accent = tool.cardTitleAccent;

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${tool.label}${tool.available ? "" : " (Coming Soon)"}`}
      className="group flex w-full flex-col text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--border-focus)] rounded-[12px]"
    >
      <div className="w-full overflow-hidden rounded-[12px] transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:ring-1 group-hover:ring-[var(--accent-primary-border)]">
        <ToolArtwork toolId={tool.id} />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <h2 className="text-[13px] leading-4 font-bold tracking-[0.02em] text-[var(--text-primary)] uppercase">
          <span>{prefix}</span>
          {accent ? (
            <>
              {" "}
              <span className="text-[var(--accent-primary-bright)]">{accent}</span>
            </>
          ) : null}
        </h2>

        {tool.available ? (
          <span className="rounded-full border border-[var(--accent-primary-border)] bg-[var(--accent-primary-subtle)] px-2 py-0.5 text-[10px] leading-none font-semibold text-[var(--accent-primary-bright)]">
            Available
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 text-[12px] leading-[17px] text-[var(--text-secondary)]">
        {tool.shortDescription}
      </p>
    </button>
  );
}
