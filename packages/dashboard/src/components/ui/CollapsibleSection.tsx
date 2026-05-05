import { AnimatePresence, motion } from 'framer-motion'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

interface CollapsibleSectionProps {
  id: string
  title: string
  subtitle?: string
  summary?: string
  defaultOpen?: boolean
  children: React.ReactNode
}

export function CollapsibleSection({
  id,
  title,
  subtitle,
  summary,
  defaultOpen = true,
  children,
}: CollapsibleSectionProps) {
  const storageKey = `cc:section:${id}`
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(storageKey)
      return stored !== null ? stored === 'true' : defaultOpen
    } catch {
      return defaultOpen
    }
  })

  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      localStorage.setItem(storageKey, String(next))
    } catch {}
  }

  return (
    <section className="mb-6">
      <button
        type="button"
        onClick={toggle}
        className="group flex w-full items-center gap-3 py-2"
        aria-expanded={open}
        aria-controls={`section-content-${id}`}
      >
        <motion.span
          animate={{ rotate: open ? 90 : 0 }}
          transition={{ duration: 0.22 }}
        >
          <ChevronRight
            size={14}
            className="text-muted-foreground transition-colors group-hover:text-muted-foreground"
          />
        </motion.span>
        <span className="kicker">{title}</span>
        {subtitle && (
          <span className="text-muted-foreground text-xs">{subtitle}</span>
        )}
        {!open && summary && (
          <span className="ml-auto font-mono text-muted-foreground text-xs">
            {summary}
          </span>
        )}
        <span className="ml-2 flex-1 border-border border-t" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={`section-content-${id}`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="pt-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
