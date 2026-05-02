import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Terminal, Activity, Wrench, Command, Settings, SquareTerminal,
  MessagesSquare, BookOpen, Plus, Coins, SlidersHorizontal,
} from "lucide-react";
import { SettingsDrawer } from "./SettingsDrawer";
import { MOD_KEY } from "@/lib/platform";

const NAV_ITEMS = [
  { to: "/" as const, label: "Command", icon: Terminal },
  { to: "/tokens" as const, label: "Tokens", icon: Coins },
  { to: "/activity" as const, label: "Activity", icon: Activity },
  { to: "/sessions" as const, label: "Sessions", icon: MessagesSquare },
  { to: "/diary" as const, label: "Diary", icon: BookOpen },
  { to: "/skills" as const, label: "Skills & MCP", icon: Wrench },
  { to: "/terminal" as const, label: "Terminal", icon: SquareTerminal },
  { to: "/settings" as const, label: "Settings", icon: SlidersHorizontal },
];

export function Nav({
  onOpenPalette,
  onOpenCapture,
}: {
  onOpenPalette: () => void;
  onOpenCapture: () => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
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
          <div className="flex items-center gap-2">
            <button
              onClick={onOpenCapture}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-accent hover:bg-accent/10 transition-colors border border-accent/40"
              aria-label={`Quick capture (${MOD_KEY}+D)`}
              title={`Quick capture (${MOD_KEY}+D)`}
            >
              <Plus size={12} />
              <span className="font-mono hidden sm:inline">{MOD_KEY}+D</span>
            </button>
            <button
              onClick={onOpenPalette}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs text-text-dim hover:text-text hover:bg-surface-2 transition-colors border border-border"
              aria-label="Open command palette"
            >
              <Command size={12} />
              <span className="font-mono">{MOD_KEY}+K</span>
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              className="p-1.5 rounded-lg text-text-dim hover:text-text hover:bg-surface-2 transition-colors"
              aria-label="Open settings"
            >
              <Settings size={14} />
            </button>
          </div>
        </div>
      </header>
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}
