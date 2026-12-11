import { useMemo, useState } from "react";
import {
  CREATIVE_TOOL_ITEMS,
  TOOL_CATEGORIES,
  type AppRouteId,
  type ToolCategory,
} from "../../app/navigation";
import { ToolCard } from "./ToolCard";

interface HomePageProps {
  onNavigate: (route: AppRouteId) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const [selectedCategory, setSelectedCategory] = useState<ToolCategory>("all");

  const filteredTools = useMemo(() => {
    if (selectedCategory === "all") {
      return CREATIVE_TOOL_ITEMS;
    }
    return CREATIVE_TOOL_ITEMS.filter((tool) => tool.category === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="relative flex h-full flex-col overflow-y-auto bg-[var(--bg-app)]">
      {/* Subtle atmospheric dark orbital arc & top-center radial glow matching reference */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[260px] overflow-hidden"
      >
        <div
          className="absolute -top-32 left-1/2 h-[320px] w-[760px] -translate-x-1/2 rounded-full opacity-35"
          style={{
            background: "radial-gradient(circle, rgba(59,91,255,0.28) 0%, transparent 70%)",
          }}
        />
        <svg
          viewBox="0 0 1000 180"
          className="absolute top-0 left-1/2 w-[780px] -translate-x-1/2 opacity-20"
          fill="none"
        >
          <ellipse
            cx="500"
            cy="-160"
            rx="380"
            ry="260"
            stroke="rgba(148,163,184,0.45)"
            strokeWidth="1.2"
            strokeDasharray="6 6"
          />
        </svg>
      </div>

      <div className="relative mx-auto flex w-full max-w-[1220px] flex-col px-7 pt-6 pb-10">
        {/* Heading matching Screenshot 1 */}
        <h1 className="text-[16px] leading-6 font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Creative Tools
        </h1>

        {/* Rounded Category Filter Pill Bar matching Screenshot 1 */}
        <div
          role="tablist"
          aria-label="Filter creative tools by category"
          className="mt-4 inline-flex w-fit items-center gap-1 rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-sidebar)] p-1"
        >
          {TOOL_CATEGORIES.map((category) => {
            const isSelected = selectedCategory === category.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedCategory(category.id)}
                className={[
                  "rounded-[8px] px-3.5 py-1.5 text-[12px] leading-4 font-medium transition-colors duration-150",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
                  isSelected
                    ? "bg-[var(--accent-primary)] text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                ].join(" ")}
              >
                {category.label}
              </button>
            );
          })}
        </div>

        {/* 3-Column Wide Artwork Creative Tool Grid matching Screenshot 1 */}
        <div className="mt-7 grid grid-cols-1 gap-x-6 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
          {filteredTools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} onOpen={() => onNavigate(tool.id)} />
          ))}
        </div>
      </div>
    </div>
  );
}
