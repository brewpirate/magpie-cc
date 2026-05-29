import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useInbox } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { relTime } from '@/lib/format'

/** Local shape for an inbox message (an INBOX:-marked note surfaced from a Claude session) as the inbox API returns it; kept inline because the card only displays and marks-read these fields and doesn't re-cross a validated server boundary that would warrant a core schema. */
interface InboxMessage {
  message_id: string
  session_id: string
  body: string
  read: number
  created_at: string
  session_title: string | null
}

/**
 * Tasks-page card displaying messages from Claude sessions marked
 * with INBOX: markers. Supports marking messages as read and
 * deleting them.
 *
 * Lifecycle stays inline because the loaded body owns the
 * `markRead` / `remove` callbacks which need access to the
 * QueryClient for invalidation — MagpieQueryCard's render-prop can't
 * thread that. Chrome (title + unread-count badge) sits in
 * {@link MagpieCard}.
 */
export function InboxCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const { data, isLoading } = useInbox(false)
  const qc = useQueryClient()
  const messages = (data?.messages ?? []) as InboxMessage[]
  const unread = data?.unread_count ?? 0

  async function markRead(messageId: string): Promise<void> {
    await api.markInboxRead(messageId)
    qc.invalidateQueries({ queryKey: ['inbox'] })
  }
  async function remove(messageId: string): Promise<void> {
    await api.deleteInboxMessage(messageId)
    qc.invalidateQueries({ queryKey: ['inbox'] })
  }

  const unreadActions = unread > 0 ? <Badge color="cyan">{unread}</Badge> : null

  return (
    <MagpieCard
      id={id}
      title="Inbox"
      actions={unreadActions}
      defaultColSpan={1}
      {...gridProps}
    >
      {isLoading && <SkeletonCard />}
      {!isLoading && messages.length === 0 && (
        <EmptyState
          message="Inbox empty"
          detail="INBOX: markers in session output appear here."
        />
      )}
      {!isLoading && messages.length > 0 && (
        <div className="space-y-1">
          {messages.map((message) => (
            <div
              key={message.message_id}
              className={`flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors ${message.read ? 'opacity-50' : 'bg-muted'}`}
            >
              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs ${message.read ? 'text-muted-foreground' : 'text-foreground'} truncate`}
                >
                  {message.body}
                </p>
                {message.session_title && (
                  <p className="mt-0.5 truncate text-muted-foreground/70 text-xs">
                    {message.session_title}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-muted-foreground text-xs">
                {relTime(message.created_at)}
              </span>
              {!message.read && (
                <button
                  type="button"
                  onClick={(): void => {
                    void markRead(message.message_id)
                  }}
                  className="shrink-0 text-muted-foreground text-xs transition-colors hover:text-foreground"
                >
                  ✓
                </button>
              )}
              <button
                type="button"
                onClick={(): void => {
                  void remove(message.message_id)
                }}
                className="shrink-0 text-muted-foreground transition-colors hover:text-status-red"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </MagpieCard>
  )
}
