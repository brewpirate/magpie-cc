import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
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

/**
 * Live-streaming OTEL event feed via Server-Sent Events from /api/firehose.
 * Shows the 100 most recent events with connection status indicator.
 */
export function OtelFirehose(): React.ReactElement {
  const [events, setEvents] = useState<OtelEvent[]>([])
  const [connected, setConnected] = useState(false)
  const esRef = useRef<EventSource | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const es = new EventSource('/api/firehose')
    esRef.current = es

    es.onopen = (): void => setConnected(true)
    es.onerror = (): void => setConnected(false)
    es.addEventListener('message', (e) => {
      try {
        const event = JSON.parse(e.data) as OtelEvent
        setEvents((prev) => {
          if (prev.some((existing) => existing.id === event.id)) return prev
          return [event, ...prev].slice(0, 100)
        })
      } catch {
        /* ignore */
      }
    })

    return (): void => es.close()
  }, [])

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>OTEL Firehose</CardTitle>
          <div
            className={`flex items-center gap-1.5 font-mono text-xs ${connected ? 'text-status-green' : 'text-muted-foreground'}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${connected ? 'animate-pulse bg-status-green' : 'bg-muted-foreground'}`}
            />
            {connected ? 'live' : 'connecting'}
          </div>
        </div>
      </CardHeader>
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
    </Card>
  )
}
