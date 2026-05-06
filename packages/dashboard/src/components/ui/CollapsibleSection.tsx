import * as CollapsiblePrimitive from '@radix-ui/react-collapsible'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { cn } from './utils'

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

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    try {
      localStorage.setItem(storageKey, String(next))
    } catch {}
  }

  return (
    <CollapsiblePrimitive.Root
      open={open}
      onOpenChange={handleOpenChange}
      className="mb-6"
    >
      <CollapsiblePrimitive.Trigger className="group flex w-full items-center gap-3 py-2">
        <ChevronRight
          size={14}
          className={cn(
            'text-muted-foreground transition-transform duration-200',
            open && 'rotate-90',
          )}
        />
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
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Content className="overflow-hidden data-[state=open]:animate-collapsible-down data-[state=closed]:animate-collapsible-up">
        <div className="pt-2">{children}</div>
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  )
}
