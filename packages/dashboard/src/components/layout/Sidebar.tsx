import { Link } from '@tanstack/react-router'
import {
  Activity,
  BookOpen,
  ClipboardList,
  Coins,
  Command,
  FolderOpen,
  MessagesSquare,
  Moon,
  Plus,
  Settings,
  SlidersHorizontal,
  SquareTerminal,
  Sun,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useState } from 'react'
import { useTheme } from '@/hooks/useTheme'
import { MOD_KEY } from '@/lib/platform'
import { SettingsDrawer } from './SettingsDrawer'

const NAV_ITEMS = [
  { to: '/' as const, label: 'Main', icon: Terminal },
  { to: '/tasks' as const, label: 'Tasks', icon: ClipboardList },
  { to: '/tokens' as const, label: 'Tokens', icon: Coins },
  { to: '/activity' as const, label: 'Activity', icon: Activity },
  { to: '/sessions' as const, label: 'Sessions', icon: MessagesSquare },
  { to: '/diary' as const, label: 'Diary', icon: BookOpen },
  { to: '/projects' as const, label: 'Projects', icon: FolderOpen },
  { to: '/skills' as const, label: 'Skills & MCP', icon: Wrench },
  { to: '/terminal' as const, label: 'Terminal', icon: SquareTerminal },
  {
    to: '/cc-settings' as const,
    label: 'Claude Settings',
    icon: SlidersHorizontal,
  },
  { to: '/config' as const, label: 'Config', icon: Settings },
]

export function Sidebar({
  onOpenPalette,
  onOpenCapture,
}: {
  onOpenPalette: () => void
  onOpenCapture: () => void
}) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { theme, toggleTheme } = useTheme()

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-40 flex w-[200px] flex-col border-sidebar-border border-r bg-sidebar">
        {/* Brand */}
        <div className="flex h-12 shrink-0 items-center border-sidebar-border border-b px-4">
          <span className="font-mono font-semibold text-sidebar-primary text-xs uppercase tracking-widest">
            MAGPIE
          </span>
        </div>

        {/* Nav items */}
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              activeProps={{
                className:
                  'flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm bg-sidebar-accent text-sidebar-accent-foreground',
              }}
            >
              <Icon size={14} className="shrink-0" />
              {label}
            </Link>
          ))}
        </nav>

        {/* Actions */}
        <div className="shrink-0 space-y-1 border-sidebar-border border-t p-2">
          <button
            type="button"
            onClick={onOpenCapture}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            title={`Quick capture (${MOD_KEY}+D)`}
          >
            <Plus size={14} className="shrink-0" />
            <span className="font-mono text-xs">
              Quick capture <span className="opacity-50">{MOD_KEY}+D</span>
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenPalette}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            title="Open command palette"
          >
            <Command size={14} className="shrink-0" />
            <span className="font-mono text-xs">
              Command <span className="opacity-50">{MOD_KEY}+K</span>
            </span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? (
              <Sun size={14} className="shrink-0" />
            ) : (
              <Moon size={14} className="shrink-0" />
            )}
            <span className="font-mono text-xs">
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            title="Open settings"
          >
            <Settings size={14} className="shrink-0" />
            <span className="font-mono text-xs">Settings</span>
          </button>
        </div>
      </aside>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  )
}
