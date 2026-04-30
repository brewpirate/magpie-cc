import React from "react";
import { cn } from "./utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md";
}

export function Button({ variant = "secondary", size = "md", className, children, ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-1.5 font-medium rounded-lg transition-all active:scale-95",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        size === "sm" ? "text-xs px-2.5 py-1.5" : "text-sm px-4 py-2",
        variant === "primary" && "bg-accent-gradient text-white shadow hover:translate-y-[-1px] hover:shadow-md",
        variant === "secondary" && "bg-surface-2 text-text border border-border hover:bg-border hover:translate-y-[-1px]",
        variant === "ghost" && "text-text-dim hover:text-text hover:bg-surface-2",
        variant === "danger" && "bg-status-red/15 text-status-red border border-status-red/25 hover:bg-status-red/25",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}
