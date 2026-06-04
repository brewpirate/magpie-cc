import type * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { mergeClassNames } from './utils'

/**
 * Props for {@link Modal}. `onClose` fires on overlay click / Escape / the close
 * button so the consumer owns open-state; `className` is merged onto the centered
 * content box for per-use width or padding tweaks.
 */
interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  children: React.ReactNode
  className?: string
}

/**
 * Centered overlay dialog with a title bar and dismissal-on-overlay-click.
 * Used for confirm prompts and small editor surfaces; for side panels
 * use {@link Sheet} instead.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  className,
}: ModalProps): React.ReactElement {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(isOpen: boolean) => {
        if (!isOpen) onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-out data-[state=open]:animate-in" />
        <DialogPrimitive.Content
          className={mergeClassNames(
            'fixed top-1/2 left-1/2 z-50 flex max-h-most-viewport w-full max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-2xl',
            className,
            'data-[state=closed]:animate-out data-[state=open]:animate-in',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
          )}
        >
          <div className="flex shrink-0 items-center justify-between border-border border-b px-6 py-4">
            <DialogPrimitive.Title className="font-semibold text-foreground text-sm">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50">
              <X size={16} />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-4">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
