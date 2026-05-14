import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { Command } from 'cmdk'
import {
  Activity,
  Pencil,
  Tag as TagIcon,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useTags } from '@/hooks/useQueries'
import { DEFAULT_SESSION_RANGE } from '@/routes/sessions/index'

const ITEM_CLASS =
  'flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm text-muted-foreground aria-selected:bg-muted aria-selected:text-foreground'

// Match `/sessions/<uuid>` (case-insensitive) — used to detect when the
// user is currently on a session detail page so the palette can offer
// context-aware "Rename this session" / "Tag this session" commands.
const SESSION_DETAIL_RE =
  /^\/sessions\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const navigate = useNavigate()
  const pathname = useRouterState({
    select: (routerState) => routerState.location.pathname,
  })
  const sessionIdMatch = SESSION_DETAIL_RE.exec(pathname)
  const currentSessionId = sessionIdMatch?.[1] ?? null
  const { data: tagsData } = useTags()
  const tags = tagsData?.tags ?? []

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
              {currentSessionId !== null && (
                <Command.Group
                  heading="This session"
                  className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  <Command.Item
                    onSelect={() => {
                      // The hash is read by EditableTitle on mount/update
                      // to auto-enter the rename editor — keeps the palette
                      // a pure-router action without cross-component refs.
                      navigate({
                        to: '/sessions/$id',
                        params: { id: currentSessionId },
                        hash: 'rename',
                      })
                      onClose()
                    }}
                    className={ITEM_CLASS}
                  >
                    <Pencil size={14} className="shrink-0" />
                    Rename this session
                  </Command.Item>
                  <Command.Item
                    onSelect={() => {
                      navigate({
                        to: '/sessions/$id',
                        params: { id: currentSessionId },
                        hash: 'tags',
                      })
                      onClose()
                    }}
                    className={ITEM_CLASS}
                  >
                    <TagIcon size={14} className="shrink-0" />
                    Tag this session
                  </Command.Item>
                </Command.Group>
              )}
              {tags.length > 0 && (
                <Command.Group
                  heading="Find sessions by tag"
                  className="[&_[cmdk-group-heading]]:px-4 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted-foreground"
                >
                  {tags.map((tag) => (
                    <Command.Item
                      key={tag.tag_id}
                      value={`tag ${tag.name} ${tag.slug}`}
                      onSelect={() => {
                        navigate({
                          to: '/sessions',
                          search: {
                            range: DEFAULT_SESSION_RANGE,
                            tag: tag.slug,
                          },
                        })
                        onClose()
                      }}
                      className={ITEM_CLASS}
                    >
                      <TagIcon size={14} className="shrink-0" />
                      {tag.name}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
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
                <Command.Item
                  onSelect={() => {
                    navigate({ to: '/tags' })
                    onClose()
                  }}
                  className={ITEM_CLASS}
                >
                  <TagIcon size={14} className="shrink-0" />
                  Manage tags
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
