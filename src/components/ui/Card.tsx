import type { ReactNode } from "react";

interface CardProps {
  surface?: "panel" | "elevated";
  className?: string;
  children: ReactNode;
}

export function Card({ surface = "panel", className = "", children }: CardProps) {
  const surfaceClass =
    surface === "elevated"
      ? "bg-[var(--bg-elevated)] border-[var(--border-strong)]"
      : "bg-[var(--bg-panel)] border-[var(--border-subtle)]";

  return (
    <div className={["rounded-[10px] border", surfaceClass, className].join(" ")}>
      {children}
    </div>
  );
}
