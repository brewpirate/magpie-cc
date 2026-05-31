import * as CollapsiblePrimitive from '@radix-ui/react-collapsible'
import { ChevronRight } from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import { collapsibleSectionOpen } from '@/lib/storage-keys'
import { mergeClassNames } from './utils'

/**
 * Props for {@link CollapsibleSection}. `id` is the localStorage key the
 * open/closed choice persists under, so it must be stable and unique per
 * section; `summary` is the compact text shown on the header line only while
 * the section is collapsed.
 */
interface CollapsibleSectionProps {
  id: string
  title: string
  subtitle?: string
  summary?: string
  defaultOpen?: boolean
  children: React.ReactNode
}

/**
 * Section header with a click-to-collapse body. Used inside panels to
 * group secondary information that the user can hide to reduce density
 * (e.g. session diagnostics on `/sessions/$id`). State persists per
 * `id` in localStorage so the user's collapse choice survives reloads.
 */
export function CollapsibleSection({
  id,
  title,
  subtitle,
  summary,
  defaultOpen = true,
  children,
}: CollapsibleSectionProps): React.ReactElement {
  const storage = useMemo(() => collapsibleSectionOpen(id), [id])
  const [open, setOpen] = useState<boolean>(() => storage.get() ?? defaultOpen)

  const handleOpenChange = (next: boolean): void => {
    setOpen(next)
    storage.set(next)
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
          className={mergeClassNames(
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
      <CollapsiblePrimitive.Content className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <div className="pt-2">{children}</div>
      </CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  )
}
