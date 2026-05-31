import { errorMessage } from '@helios/core'
import { useQueryClient } from '@tanstack/react-query'
import {
  SESSION_CONVERSATION_LIMIT,
  sessionConversationQueryKey,
  useSessionConversation,
} from '@/hooks/useQueries'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useState } from 'react'
import { ConversationPane } from '@/components/panels/sessions/ConversationPane'
import {
  Timeline,
  type TimelineMode,
} from '@/components/panels/sessions/Timeline'
import { mergeClassNames } from '@/components/ui/utils'
import type { SessionEvent } from '@/lib/api'

/**
 * Connection status of the live event stream, surfaced to the user via
 * {@link LiveIndicator}. `'off'` means live-follow is disabled (the session
 * is closed); `'idle'` means connected but no recent events.
 */
type LiveState = 'connecting' | 'live' | 'idle' | 'off'

export const Route = createFileRoute('/sessions/$id_/events')({
  component: SessionEventsPage,
})

/**
 * Full per-event firehose for a session, split out from the session overview
 * page so it can be opened on demand. Same query key as the overview's data
 * fetch, so navigating between the two doesn't refetch — React Query reuses
 * the cached events. The SSE connection only opens while this page is mounted.
 */
function SessionEventsPage(): React.ReactElement {
  const { id } = Route.useParams()
  const queryClient = useQueryClient()
  const [liveState, setLiveState] = useState<LiveState>('off')
  // Brushing scopes the firehose to a slice of the timeline. Lives as page-
  // local state — URL persistence would let users share a brushed link, but
  // is out of scope for the initial split.
  const [brushRange, setBrushRange] = useState<{
    start: number
    end: number
  } | null>(null)
  const [timelineMode, setTimelineMode] = useState<TimelineMode>('counts')

  const { data, isLoading, error } = useSessionConversation(
    id,
    SESSION_CONVERSATION_LIMIT,
  )
  const queryKey = sessionConversationQueryKey(id, SESSION_CONVERSATION_LIMIT)

  useEffect(() => {
    if (!data) return
    const since = data.events.length
    const url = `/api/sessions/${id}/conversation/stream?since_index=${since}`
    const eventSource = new EventSource(url)
    setLiveState('connecting')

    eventSource.addEventListener('ready', () => setLiveState('live'))

    eventSource.addEventListener('event', (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as SessionEvent
        queryClient.setQueryData<typeof data>(queryKey, (prev) => {
          if (!prev) return prev
          if (
            prev.events.some((row) => row.event_index === parsed.event_index)
          ) {
            return prev
          }
          return {
            ...prev,
            total: prev.total + 1,
            events: [...prev.events, parsed],
          }
        })
      } catch {
        /* malformed message — ignore */
      }
    })

    eventSource.addEventListener('idle', () => {
      setLiveState('idle')
      eventSource.close()
    })

    eventSource.addEventListener('end', () => {
      setLiveState('off')
      eventSource.close()
    })

    eventSource.addEventListener('error', () => {
      if (eventSource.readyState === EventSource.CLOSED) setLiveState('off')
    })

    return (): void => {
      eventSource.close()
      setLiveState('off')
    }
  }, [id, data, data?.events.length, queryClient, queryKey])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-screen-2xl space-y-3 px-6 py-6">
        <div className="flex items-center justify-between">
          <Link
            to="/sessions/$id"
            params={{ id }}
            className="inline-flex items-center gap-1.5 font-mono text-muted-foreground text-xs hover:text-foreground"
          >
            <ArrowLeft size={12} aria-hidden />
            back to overview
          </Link>
          <div className="flex items-center gap-2 font-mono text-xs">
            <LiveIndicator state={liveState} />
            {data && (
              <span className="text-muted-foreground">
                {data.total.toLocaleString()} events
              </span>
            )}
          </div>
        </div>

        {isLoading && (
          <div className="font-mono text-muted-foreground text-sm">
            Loading conversation…
          </div>
        )}
        {error && (
          <div className="font-mono text-sm text-status-red">
            Failed to load: {errorMessage(error)}
          </div>
        )}
        {data && data.events.length === 0 && (
          <div className="font-mono text-muted-foreground text-sm">
            No events in this session.
          </div>
        )}
        {data && data.events.length > 0 && (
          <EventsBody
            sessionId={id}
            events={data.events}
            brushRange={brushRange}
            onBrushChange={setBrushRange}
            mode={timelineMode}
            onModeChange={setTimelineMode}
          />
        )}
      </div>
    </div>
  )
}

/**
 * Props for {@link EventsBody}. The brush range and mode are lifted to the
 * parent page so the timeline's brushed slice and view mode survive the
 * data-refetch / live-append cycle rather than resetting on each render.
 */
interface EventsBodyProps {
  sessionId: string
  events: readonly SessionEvent[]
  brushRange: { start: number; end: number } | null
  onBrushChange: (range: { start: number; end: number } | null) => void
  mode: TimelineMode
  onModeChange: (mode: TimelineMode) => void
}

/**
 * Timeline + brush-aware firehose. Brushing the chart narrows the
 * `ConversationPane` to a contiguous event-index slice. The pane key is
 * the slice bounds so brushing forces a fresh virtualiser pass — without
 * this, the auto-follow logic gets confused when the underlying array
 * changes shape mid-scroll.
 */
function EventsBody({
  sessionId,
  events,
  brushRange,
  onBrushChange,
  mode,
  onModeChange,
}: EventsBodyProps): React.ReactElement | null {
  const visibleEvents = useMemo(() => {
    if (!brushRange) return events
    return events.slice(brushRange.start, brushRange.end + 1)
  }, [events, brushRange])

  return (
    <>
      <Timeline
        sessionId={sessionId}
        events={events}
        brushRange={brushRange}
        onBrushChange={onBrushChange}
        mode={mode}
        onModeChange={onModeChange}
        onOpenAgent={(): void => {
          /* lanes-mode click is a no-op on this page — the overview owns
             the subagent drawer */
        }}
      />
      {brushRange && (
        <div className="flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 px-3 py-1.5 font-mono text-primary text-xs">
          <span>
            scoped to {visibleEvents.length.toLocaleString()} of{' '}
            {events.length.toLocaleString()} events
          </span>
          <button
            type="button"
            onClick={(): void => onBrushChange(null)}
            className="text-primary/80 transition-colors hover:text-primary"
          >
            reset
          </button>
        </div>
      )}
      <ConversationPane
        key={brushRange ? `${brushRange.start}-${brushRange.end}` : 'full'}
        events={visibleEvents}
      />
    </>
  )
}

/**
 * Small status pill showing the live-stream {@link LiveState} as a colored dot
 * plus label (pulsing green for live, amber for connecting). Renders nothing
 * when live-follow is off, so the header stays clean for closed sessions.
 */
function LiveIndicator({
  state,
}: {
  state: LiveState
}): React.ReactElement | null {
  if (state === 'off') return null
  let label = 'idle'
  if (state === 'connecting') label = 'connecting'
  else if (state === 'live') label = 'live'
  let dotClass = 'bg-muted-foreground/60'
  if (state === 'live') dotClass = 'bg-status-green animate-pulse'
  else if (state === 'connecting') dotClass = 'bg-status-amber animate-pulse'
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <span className={mergeClassNames('size-1.5 rounded-full', dotClass)} />
      {label}
    </span>
  )
}
