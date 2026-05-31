import type * as React from 'react'
import * as SheetPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { mergeClassNames } from './utils'

/**
 * Props for {@link Sheet}. `onClose` fires on overlay click / Escape / the close
 * button so the consumer owns the open-state; `width` overrides the 460px default
 * for wider composer surfaces.
 */
interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  width?: string
  children: React.ReactNode
}

/**
 * Right-edge slide-in panel for composer / editor surfaces (new schedule,
 * new tag, edit settings). Default width 460px; passes `open`/`onClose`
 * through to the consumer. For modal-style center overlays use
 * {@link Modal} instead.
 */
export function Sheet({
  open,
  onClose,
  title,
  width = '460px',
  children,
}: SheetProps): React.ReactElement {
  return (
    <SheetPrimitive.Root
      open={open}
      onOpenChange={(isOpen: boolean) => {
        if (!isOpen) onClose()
      }}
    >
      <SheetPrimitive.Portal>
        <SheetPrimitive.Overlay className="data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50 backdrop-blur-sm data-[state=closed]:animate-out data-[state=open]:animate-in" />
        <SheetPrimitive.Content
          aria-describedby={undefined}
          style={{ width }}
          className={mergeClassNames(
            'fixed inset-y-0 right-0 z-50 flex h-full flex-col border-border border-l bg-card',
            'transition ease-in-out',
            'data-[state=closed]:animate-out data-[state=open]:animate-in',
            'data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right',
            'data-[state=closed]:duration-300 data-[state=open]:duration-500',
          )}
        >
          <div className="flex shrink-0 items-center justify-between border-border border-b px-6 py-4">
            <SheetPrimitive.Title className="font-semibold text-foreground text-sm">
              {title}
            </SheetPrimitive.Title>
            <SheetPrimitive.Close className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50">
              <X size={16} />
              <span className="sr-only">Close</span>
            </SheetPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
        </SheetPrimitive.Content>
      </SheetPrimitive.Portal>
    </SheetPrimitive.Root>
  )
}
