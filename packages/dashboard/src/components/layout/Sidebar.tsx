import { Link } from '@tanstack/react-router'
import {
  Activity,
  BookOpen,
  ChevronRight,
  ClipboardList,
  Coins,
  Command,
  FolderOpen,
  LayoutGrid,
  MessagesSquare,
  Moon,
  Plus,
  Settings,
  Siren,
  SlidersHorizontal,
  SquareTerminal,
  Sun,
  Tag as TagIcon,
  Terminal,
  Wrench,
} from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import { useDashboardPages, useTags } from '@/hooks/useQueries'
import { useTheme } from '@/hooks/useTheme'
import { MOD_KEY } from '@/lib/platform'
import { DEFAULT_SESSION_RANGE } from '@/routes/sessions/index'
import { SettingsDrawer } from './SettingsDrawer'

/**
 * The fixed top-level navigation entries, in the order they appear in the
 * sidebar. Declared `as const` so each `to` stays a literal route string that
 * TanStack Router can type-check against the generated route tree.
 */
const NAV_ITEMS = [
  { to: '/' as const, label: 'Main', icon: Terminal },
  { to: '/tasks' as const, label: 'Tasks', icon: ClipboardList },
  { to: '/tokens' as const, label: 'Tokens', icon: Coins },
  { to: '/activity' as const, label: 'Activity', icon: Activity },
  { to: '/sessions' as const, label: 'Sessions', icon: MessagesSquare },
  { to: '/triage' as const, label: 'Triage', icon: Siren },
  { to: '/field-notes' as const, label: 'Field Notes', icon: BookOpen },
  { to: '/projects' as const, label: 'Projects', icon: FolderOpen },
  { to: '/skills' as const, label: 'Skills & MCP', icon: Wrench },
  { to: '/terminal' as const, label: 'Terminal', icon: SquareTerminal },
  {
    to: '/cc-settings' as const,
    label: 'Claude Settings',
    icon: SlidersHorizontal,
  },
  { to: '/config' as const, label: 'Config', icon: Settings },
] as const

/**
 * Renders the collapsible "Pages" group: the header links to the `/pages`
 * index, and expanding it lists the user's server-persisted dashboard pages
 * (each a link to `/pages/$pageId`). Data-driven like {@link TagsNavSection} —
 * the list changes as pages are created/deleted, so it can't be a static
 * {@link NAV_ITEMS} entry (#338 Slice 3+4). The static `/pages` nav link was
 * folded into this section's header to avoid a duplicate entry.
 */
function PagesNavSection(): React.ReactElement {
  const [open, setOpen] = useState(false)
  const { data } = useDashboardPages()
  const pages = data ?? []

  return (
    <div className="flex flex-col">
      <div className="flex items-center">
        <button
          type="button"
          onClick={(): void => setOpen((isOpen) => !isOpen)}
          className="flex items-center gap-1 rounded px-1 py-2 text-sidebar-foreground/50 transition-colors hover:text-sidebar-accent-foreground"
          aria-label={open ? 'Collapse pages' : 'Expand pages'}
        >
          <ChevronRight
            size={10}
            className={
              open ? 'rotate-90 transition-transform' : 'transition-transform'
            }
          />
        </button>
        <Link
          to="/pages"
          className="flex flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          activeProps={{
            className:
              'flex flex-1 items-center gap-2.5 px-2 py-2 rounded-lg text-sm bg-sidebar-accent text-sidebar-accent-foreground',
          }}
        >
          <LayoutGrid size={14} className="shrink-0" />
          Pages
        </Link>
      </div>
      {open && pages.length > 0 && (
        <ul className="ml-5 flex flex-col gap-0.5 border-sidebar-border border-l pl-2">
          {pages.map((page) => (
            <li key={page.page_id}>
              <Link
                to="/pages/$pageId"
                params={{ pageId: page.page_id }}
                className="block truncate rounded px-2 py-1 font-mono text-sidebar-foreground/60 text-xs transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                {page.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {open && pages.length === 0 && (
        <p className="ml-7 py-1 pl-2 font-mono text-sidebar-foreground/40 text-xs">
          no pages yet
        </p>
      )}
    </div>
  )
}

/**
 * Renders the collapsible "Tags" group in the sidebar: a toggle plus the live
 * list of user tags fetched from the API. Lives below the fixed {@link NAV_ITEMS}
 * because its contents are data-driven and change as sessions get tagged, unlike
 * the static top-level routes.
 */
function TagsNavSection(): React.ReactElement {
  const [open, setOpen] = useState(false)
  const { data } = useTags()
  const tags = data?.tags ?? []

  return (
    <div className="flex flex-col">
      <div className="flex items-center">
        <button
          type="button"
          onClick={(): void => setOpen((isOpen) => !isOpen)}
          className="flex items-center gap-1 rounded px-1 py-2 text-sidebar-foreground/50 transition-colors hover:text-sidebar-accent-foreground"
          aria-label={open ? 'Collapse tags' : 'Expand tags'}
        >
          <ChevronRight
            size={10}
            className={
              open ? 'rotate-90 transition-transform' : 'transition-transform'
            }
          />
        </button>
        <Link
          to="/tags"
          className="flex flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-sidebar-foreground/70 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          activeProps={{
            className:
              'flex flex-1 items-center gap-2.5 px-2 py-2 rounded-lg text-sm bg-sidebar-accent text-sidebar-accent-foreground',
          }}
        >
          <TagIcon size={14} className="shrink-0" />
          Tags
        </Link>
      </div>
      {open && tags.length > 0 && (
        <ul className="ml-5 flex flex-col gap-0.5 border-sidebar-border border-l pl-2">
          {tags.map((tag) => (
            <li key={tag.tag_id}>
              <Link
                to="/sessions"
                search={{ range: DEFAULT_SESSION_RANGE, tag: tag.slug }}
                className="block truncate rounded px-2 py-1 font-mono text-sidebar-foreground/60 text-xs transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                {tag.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {open && tags.length === 0 && (
        <p className="ml-7 py-1 pl-2 font-mono text-sidebar-foreground/40 text-xs">
          no tags yet
        </p>
      )}
    </div>
  )
}

/**
 * Fixed left navigation rail. Hosts the route links plus mouse-reachable entry
 * points for the actions the keyboard shortcuts also trigger, and the theme
 * toggle and settings drawer.
 *
 * @param onOpenPalette - Opens the command palette (mirrors ⌘/Ctrl-K)
 * @param onOpenCapture - Opens the quick-capture modal (mirrors ⌘/Ctrl-D)
 */
export function Sidebar({
  onOpenPalette,
  onOpenCapture,
}: {
  onOpenPalette: () => void
  onOpenCapture: () => void
}): React.ReactElement {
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
          <PagesNavSection />
          <TagsNavSection />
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
            onClick={(): void => setSettingsOpen(true)}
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
        onClose={(): void => setSettingsOpen(false)}
      />
    </>
  )
}
