import { Link } from "@tanstack/react-router";
import { Terminal, Activity, Wrench, Command } from "lucide-react";

const NAV_ITEMS = [
  { to: "/" as const, label: "Command", icon: Terminal },
  { to: "/activity" as const, label: "Activity", icon: Activity },
  { to: "/skills" as const, label: "Skills & MCP", icon: Wrench },
];

export function Nav({ onOpenPalette }: { onOpenPalette: () => void }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg/80 backdrop-blur-md">
      <div className="max-w-screen-2xl mx-auto px-6 h-12 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <span className="font-mono text-xs font-semibold text-accent tracking-widest uppercase">
            CC
          </span>
          <nav className="flex items-center gap-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-text-dim hover:text-text hover:bg-surface-2 transition-colors"
                activeProps={{ className: "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-text bg-surface-2" }}
              >
                <Icon size={14} />
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <button
          onClick={onOpenPalette}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-text-dim hover:text-text hover:bg-surface-2 transition-colors border border-border"
          aria-label="Open command palette"
        >
          <Command size={12} />
          <span className="font-mono">⌘K</span>
        </button>
      </div>
    </header>
  );
}
