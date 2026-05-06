import { useNavigate } from '@tanstack/react-router'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Command } from 'cmdk'
import { Activity, Terminal, Wrench } from 'lucide-react'

const ITEM_CLASS =
  'flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm text-muted-foreground aria-selected:bg-muted aria-selected:text-foreground'

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose()
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-24 z-50 w-full max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-card shadow-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
          data-testid="command-palette"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="sr-only">
            Command palette
          </DialogPrimitive.Title>
          <Command className="flex flex-col" loop>
            <div className="flex items-center border-border border-b px-4">
              <Command.Input
                placeholder="Search pages…"
                className="flex-1 bg-transparent py-3 text-sm text-foreground placeholder:text-muted-foreground outline-none"
              />
            </div>
            <Command.List className="max-h-80 overflow-y-auto py-2">
              <Command.Empty className="px-4 py-6 text-center text-sm text-muted-foreground">
                No results
              </Command.Empty>
              <Command.Group
                heading="Navigation"
                className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                <Command.Item
                  onSelect={() => {
                    navigate({ to: '/', search: { range: '7d' } })
                    onClose()
                  }}
                  className={ITEM_CLASS}
                >
                  <Terminal size={14} className="shrink-0" />
                  Main page
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    navigate({
                      to: '/activity',
                      search: { range: '7d', tab: 'session' },
                    })
                    onClose()
                  }}
                  className={ITEM_CLASS}
                >
                  <Activity size={14} className="shrink-0" />
                  Activity page
                </Command.Item>
                <Command.Item
                  onSelect={() => {
                    navigate({ to: '/skills' })
                    onClose()
                  }}
                  className={ITEM_CLASS}
                >
                  <Wrench size={14} className="shrink-0" />
                  Skills &amp; MCP page
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
