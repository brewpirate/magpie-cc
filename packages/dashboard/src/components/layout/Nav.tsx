import { Link } from '@tanstack/react-router'
import {
  Activity,
  BookOpen,
  ClipboardList,
  Coins,
  Command,
  FolderOpen,
  MessagesSquare,
  Plus,
  Settings,
  SlidersHorizontal,
  SquareTerminal,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useState } from 'react'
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

export function Nav({
  onOpenPalette,
  onOpenCapture,
}: {
  onOpenPalette: () => void
  onOpenCapture: () => void
}) {
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <>
      <header className="sticky top-0 z-40 border-border border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-screen-2xl items-center justify-between px-6">
          <div className="flex items-center gap-6">
            <span className="font-mono font-semibold text-primary text-xs uppercase tracking-widest">
              CC
            </span>
            <nav className="flex items-center gap-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <Link
                  key={to}
                  to={to}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  activeProps={{
                    className:
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-foreground bg-muted',
                  }}
                >
                  <Icon size={14} />
                  {label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenCapture}
              className="flex items-center gap-1.5 rounded-lg border border-primary/40 px-2.5 py-1.5 text-primary text-xs transition-colors hover:bg-primary/10"
              aria-label={`Quick capture (${MOD_KEY}+D)`}
              title={`Quick capture (${MOD_KEY}+D)`}
            >
              <Plus size={12} />
              <span className="hidden font-mono sm:inline">{MOD_KEY}+D</span>
            </button>
            <button
              type="button"
              onClick={onOpenPalette}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Open command palette"
            >
              <Command size={12} />
              <span className="font-mono">{MOD_KEY}+K</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Open settings"
            >
              <Settings size={14} />
            </button>
          </div>
        </div>
      </header>
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  )
}
