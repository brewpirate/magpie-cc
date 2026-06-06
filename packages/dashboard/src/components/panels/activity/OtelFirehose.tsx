import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { EmptyState } from '@/components/ui/Skeleton'
import type { OtelEvent } from '@/lib/api'
import { projectFolder, shortId } from '@/lib/format'

/**
 * Maps OTEL event types to status text colours so each line in the firehose is
 * colour-coded by kind. Event types not listed here fall back to default text,
 * which is why this is a lookup table rather than an exhaustive enum.
 */
const EVENT_COLORS: Record<string, string> = {
  tool_use: 'text-primary',
  tool_result: 'text-status-green',
  api_error: 'text-status-red',
  rate_limited: 'text-status-amber',
}

/** How many recent events the firehose keeps in memory at once. */
const FIREHOSE_BUFFER_SIZE = 100

/**
 * Live-status indicator rendered in {@link MagpieCard}'s actions slot
 * — animated dot + "live" / "connecting" label that mirrors the
 * EventSource connection state. Lives in the chrome rather than the
 * body so an operator can see the connection state at a glance.
 */
function ConnectionIndicator({
  connected,
}: {
  connected: boolean
}): React.ReactElement {
  return (
    <div
      className={`flex items-center gap-1.5 font-mono text-xs ${connected ? 'text-status-green' : 'text-muted-foreground'}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${connected ? 'animate-pulse bg-status-green' : 'bg-muted-foreground'}`}
      />
      {connected ? 'live' : 'connecting'}
    </div>
  )
}

/**
 * Activity-page panel streaming OTEL events live from `/api/firehose`
 * over Server-Sent Events. Holds the {@link FIREHOSE_BUFFER_SIZE} most
 * recent events in memory and colour-codes each by `event_name`.
 * Lifecycle stays inline because the data source is an EventSource
 * (not a TanStack Query), so {@link MagpieQueryCard} doesn't apply.
 */
export function OtelFirehose(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const [events, setEvents] = useState<OtelEvent[]>([])
  const [connected, setConnected] = useState(false)
  const esRef = useRef<EventSource | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const es = new EventSource('/api/firehose')
    esRef.current = es

    es.onopen = (): void => setConnected(true)
    es.onerror = (): void => setConnected(false)
    es.addEventListener('message', (messageEvent) => {
      try {
        const event = JSON.parse(messageEvent.data) as OtelEvent
        setEvents((prev) => {
          if (prev.some((existing) => existing.id === event.id)) return prev
          return [event, ...prev].slice(0, FIREHOSE_BUFFER_SIZE)
        })
      } catch {
        /* ignore — malformed event line; SSE keeps streaming. */
      }
    })

    return (): void => es.close()
  }, [])

  return (
    <MagpieCard
      id={id}
      title="OTEL Firehose"
      actions={<ConnectionIndicator connected={connected} />}
      defaultColSpan={12}
      defaultRowSpan={4}
      {...gridProps}
    >
      {events.length === 0 ? (
        <EmptyState
          message="Waiting for events"
          detail="OTEL events stream in as Claude Code runs."
        />
      ) : (
        <div
          ref={listRef}
          className="max-h-72 space-y-0.5 overflow-y-auto font-mono text-xs"
        >
          {events.map((event) => (
            <div
              key={event.id}
              className="flex items-center gap-2 border-border/20 border-b py-0.5"
            >
              <span className="shrink-0 text-muted-foreground">
                {new Date(event.timestamp).toLocaleTimeString()}
              </span>
              <span
                className={
                  EVENT_COLORS[event.event_name] ?? 'text-muted-foreground'
                }
              >
                {event.event_name}
              </span>
              {event.tool_name && (
                <span className="text-muted-foreground">{event.tool_name}</span>
              )}
              {event.cwd && (
                <span className="text-muted-foreground/60">
                  {projectFolder(event.cwd)}
                </span>
              )}
              {event.session_id && (
                <span className="text-muted-foreground/40">
                  {shortId(event.session_id)}
                </span>
              )}
              {event.error_message && (
                <span className="ml-auto truncate text-status-red">
                  {event.error_message}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </MagpieCard>
  )
}
