import { PanelLeft } from "lucide-react";
import { NAV_SECTIONS, type AppRouteId, type NavItemDefinition } from "./navigation";

interface SidebarProps {
  activeRoute: AppRouteId;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (route: AppRouteId) => void;
}

function SidebarNavItem({
  item,
  isActive,
  collapsed,
  onSelect,
}: {
  item: NavItemDefinition;
  isActive: boolean;
  collapsed: boolean;
  onSelect: () => void;
}) {
  const Icon = item.icon;
  const isFeaturedTool = Boolean(item.featured);

  return (
    <button
      type="button"
      onClick={onSelect}
      title={collapsed ? item.label : undefined}
      aria-label={collapsed ? item.label : undefined}
      aria-current={isActive ? "page" : undefined}
      className={[
        "group relative flex w-full items-center rounded-[8px] text-left text-[12.5px] font-medium transition-colors duration-150",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]",
        collapsed ? "justify-center px-2 py-2.5" : "justify-between gap-2 px-3 py-2",
        isActive
          ? "bg-[var(--bg-active)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]"
          : isFeaturedTool
            ? "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
      ].join(" ")}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Icon
          className={[
            "h-[15px] w-[15px] shrink-0 transition-colors",
            isActive
              ? "text-[var(--text-primary)]"
              : isFeaturedTool
                ? "text-[var(--accent-primary-bright)]"
                : "text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]",
          ].join(" ")}
          strokeWidth={1.65}
          aria-hidden="true"
        />
        {!collapsed ? <span className="truncate">{item.label}</span> : null}
      </span>

      {!collapsed && isFeaturedTool ? (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary-bright)]"
          aria-label="Available tool"
          title="First available tool"
        />
      ) : null}
    </button>
  );
}

export function Sidebar({
  activeRoute,
  collapsed,
  onToggleCollapsed,
  onNavigate,
}: SidebarProps) {
  return (
    <aside
      aria-label="Application sidebar"
      className={[
        "flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] transition-[width] duration-150",
        collapsed ? "w-[64px]" : "w-[216px]",
      ].join(" ")}
    >
      {/* Top Brand Header + Collapse Control (matches reference top bar) */}
      <div
        className={[
          "flex h-14 shrink-0 items-center px-3.5",
          collapsed ? "justify-center" : "justify-between",
        ].join(" ")}
      >
        {!collapsed ? (
          <button
            type="button"
            onClick={() => onNavigate("home")}
            aria-label="SenZ Studio Home"
            className="flex min-w-0 items-center gap-2 rounded-[6px] py-1 pr-2 text-left transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
          >
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px]"
              style={{ background: "var(--accent-gradient)" }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
                <path
                  d="M4.5 6.5L12 18.5L19.5 6.5H15.6L12 12.6L8.4 6.5H4.5Z"
                  fill="#FFFFFF"
                />
                <circle cx="12" cy="5.5" r="1.6" fill="#FFFFFF" />
              </svg>
            </span>
            <span className="truncate text-[15px] leading-5 font-bold tracking-[-0.02em] text-[var(--text-primary)]">
              SenZ Studio
            </span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
        >
          <PanelLeft className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>

      {/* Navigation Sections */}
      <nav
        aria-label="Primary navigation"
        className="flex flex-1 flex-col gap-5 overflow-y-auto px-2.5 pt-2 pb-4"
      >
        {NAV_SECTIONS.map((section) => {
          const isBottomSection = section.id === "other";
          return (
            <div
              key={section.id}
              className={["flex flex-col gap-0.5", isBottomSection ? "mt-auto pt-4" : ""].join(" ")}
            >
              {section.title && !collapsed ? (
                <p className="px-3 pb-1.5 text-[11px] leading-3.5 font-medium text-[var(--text-muted)]">
                  {section.title}
                </p>
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {section.items.map((item) => (
                  <li key={item.id}>
                    <SidebarNavItem
                      item={item}
                      isActive={activeRoute === item.id}
                      collapsed={collapsed}
                      onSelect={() => onNavigate(item.id)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
