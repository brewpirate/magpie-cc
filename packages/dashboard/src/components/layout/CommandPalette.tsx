import { useNavigate } from '@tanstack/react-router'
import { AnimatePresence, motion } from 'framer-motion'
import { Activity, Search, Terminal, Wrench, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

interface PaletteItem {
  id: string
  label: string
  group: string
  action: () => void
  icon: React.ReactNode
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  const allItems: PaletteItem[] = [
    {
      id: 'home',
      label: 'Command page',
      group: 'Navigation',
      icon: <Terminal size={14} />,
      action: () => {
        navigate({ to: '/', search: { range: '7d' } })
        onClose()
      },
    },
    {
      id: 'activity',
      label: 'Activity page',
      group: 'Navigation',
      icon: <Activity size={14} />,
      action: () => {
        navigate({ to: '/activity', search: { range: '7d' } })
        onClose()
      },
    },
    {
      id: 'skills',
      label: 'Skills & MCP page',
      group: 'Navigation',
      icon: <Wrench size={14} />,
      action: () => {
        navigate({ to: '/skills' })
        onClose()
      },
    },
  ]

  const filtered = query
    ? allItems.filter((i) =>
        i.label.toLowerCase().includes(query.toLowerCase()),
      )
    : allItems

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 50)
      setQuery('')
    }
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-24"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.15 }}
            data-testid="command-palette"
          >
            <div className="flex items-center gap-3 border-border border-b px-4 py-3">
              <Search size={16} className="shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages…"
                className="flex-1 bg-transparent text-sm text-foreground placeholder-muted-foreground outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <X size={14} />
              </button>
            </div>
            <ul className="max-h-80 overflow-y-auto py-2">
              {filtered.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={item.action}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <span className="text-muted-foreground">{item.icon}</span>
                    <span>{item.label}</span>
                    <span className="ml-auto text-muted-foreground text-xs">
                      {item.group}
                    </span>
                  </button>
                </li>
              ))}
              {filtered.length === 0 && (
                <li className="px-4 py-6 text-center text-sm text-muted-foreground">
                  No results
                </li>
              )}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
