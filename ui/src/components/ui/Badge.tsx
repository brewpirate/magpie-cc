import React from "react";
import { cn } from "./utils";

type BadgeColor = "green" | "amber" | "red" | "cyan" | "purple" | "neutral" | "blue";

export function Badge({ color = "neutral", children, className }: { color?: BadgeColor; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium",
      color === "green" && "pill-green",
      color === "amber" && "pill-amber",
      color === "red" && "pill-red",
      color === "cyan" && "pill-cyan",
      color === "purple" && "pill-purple",
      color === "blue" && "bg-accent/15 text-accent border border-accent/25",
      color === "neutral" && "pill-neutral",
      className
    )}>
      {children}
    </span>
  );
}

export function StatePill({ state }: { state: string | null }) {
  if (!state) return <Badge color="neutral">idle</Badge>;
  const map: Record<string, BadgeColor> = {
    running: "cyan", done: "green", failed: "red", pending: "amber",
    awaiting_approval: "amber", cancelled: "neutral",
  };
  return <Badge color={map[state] ?? "neutral"}>{state}</Badge>;
}
