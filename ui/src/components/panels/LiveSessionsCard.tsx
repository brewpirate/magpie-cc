import { Link } from '@tanstack/react-router'
import { Eye } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Sheet } from '@/components/ui/Sheet'
import { EmptyState, Skeleton } from '@/components/ui/Skeleton'
import { useLiveSessions, useSessionDetails } from '@/hooks/useQueries'
import type { LiveSession } from '@/lib/api'

function relTime(ts: string | null) {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`
  return `${Math.floor(d / 60_000)}m ago`
}

function SessionDrawer({
  session,
  onClose,
}: {
  session: LiveSession
  onClose: () => void
}) {
  const { data, isLoading } = useSessionDetails(session.session_id)
  const d = data as
    | {
        session: LiveSession
        tools: Array<{
          tool_use_id: string
          tool_name: string
          ts: string
          duration_ms: number | null
          error: string | null
        }>
      }
    | undefined
  return (
    <Sheet
      open
      title={session.title ?? `Session ${session.session_id.slice(0, 8)}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <span className="kicker">CWD</span>
            <p className="mt-0.5 truncate font-mono text-text-dim">
              {session.cwd ?? '—'}
            </p>
          </div>
          <div>
            <span className="kicker">Model</span>
            <p className="mt-0.5 font-mono text-text-dim">
              {session.model ?? '—'}
            </p>
          </div>
          <div>
            <span className="kicker">Tokens</span>
            <p className="mt-0.5 font-mono text-text">
              {session.total_tokens.toLocaleString()}
            </p>
          </div>
          <div>
            <span className="kicker">Started</span>
            <p className="mt-0.5 font-mono text-text-dim">
              {relTime(session.started_at)}
            </p>
          </div>
        </div>

        <div>
          <p className="kicker mb-2">Tool Timeline</p>
          {isLoading ? (
            <Skeleton className="h-32" />
          ) : (
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {d?.tools.map((t) => (
                <div
                  key={t.tool_use_id}
                  className="flex items-center gap-2 border-border/40 border-b py-1 text-xs"
                >
                  <span className="shrink-0 font-mono text-text-subtle">
                    {new Date(t.ts).toLocaleTimeString()}
                  </span>
                  <span
                    className={`font-medium font-mono ${t.error ? 'text-status-red' : 'text-accent'}`}
                  >
                    {t.tool_name}
                  </span>
                  {t.duration_ms != null && (
                    <span className="ml-auto text-text-subtle">
                      {t.duration_ms}ms
                    </span>
                  )}
                  {t.error && (
                    <Badge color="red" className="ml-auto">
                      err
                    </Badge>
                  )}
                </div>
              ))}
              {!d?.tools.length && (
                <p className="py-2 text-text-subtle text-xs">
                  No tool calls yet
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 rounded-lg border border-border bg-surface-2 p-3 text-text-dim text-xs">
          Read-only — this session is interactive. Follow-up messaging via
          dashboard is coming in Phase 2.
        </div>
      </div>
    </Sheet>
  )
}

export function LiveSessionsCard() {
  const { data, isLoading } = useLiveSessions()
  const [selected, setSelected] = useState<LiveSession | null>(null)
  const sessions = data?.sessions ?? []

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Live Sessions</CardTitle>
        </CardHeader>
        {isLoading ? (
          <Skeleton className="h-20" />
        ) : sessions.length === 0 ? (
          <EmptyState
            message="No active sessions"
            detail="Start a Claude Code session to see it here."
          />
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => (
              <div key={s.session_id} className="flex items-stretch gap-1.5">
                <Link
                  to="/sessions/$id"
                  params={{ id: s.session_id }}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg bg-surface-2 px-3 py-2.5 transition-colors hover:bg-border"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-text">
                      {s.title ?? `Session ${s.session_id.slice(0, 8)}`}
                    </p>
                    <p className="truncate font-mono text-text-subtle text-xs">
                      {s.cwd?.replace(/^\/(?:home|Users)\/[^/]+/, '~') ?? '—'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-text-dim text-xs">
                      {s.total_tokens.toLocaleString()}t
                    </span>
                    {s.current_tool && (
                      <Badge color="cyan">{s.current_tool}</Badge>
                    )}
                  </div>
                </Link>
                <button
                  onClick={() => setSelected(s)}
                  title="Quick preview"
                  aria-label="Quick preview"
                  className="rounded-lg bg-surface-2 px-2 text-text-subtle transition-colors hover:bg-border hover:text-text"
                >
                  <Eye size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
      {selected && (
        <SessionDrawer session={selected} onClose={() => setSelected(null)} />
      )}
    </>
  )
}
