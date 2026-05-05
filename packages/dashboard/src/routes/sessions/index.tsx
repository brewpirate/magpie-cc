import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useMemo, useRef, useState } from 'react'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useSessions } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'

type Range = 'today' | '24h' | '7d' | '30d'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

export const Route = createFileRoute('/sessions/')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as const),
  }),
  component: SessionsListPage,
})

function fmtK(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`
  return String(n)
}
function relTime(ts: string | null) {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s ago`
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return `${Math.floor(d / 86_400_000)}d ago`
}
function stopReasonColor(r: string | null) {
  if (!r) return 'text-muted-foreground'
  if (r === 'end_turn') return 'text-status-green'
  if (r === 'max_tokens') return 'text-status-amber'
  if (r.includes('error')) return 'text-status-red'
  return 'text-muted-foreground'
}

function SessionsListPage() {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/sessions/' })
  const [errorsOnly, setErrorsOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const limit = 50

  // Reset page when range changes (derived state during render — avoids stale effect deps)
  const prevRangeRef = useRef(range)
  if (prevRangeRef.current !== range) {
    prevRangeRef.current = range
    setPage(1)
  }

  const params = useMemo<Record<string, string>>(() => {
    const p: Record<string, string> = {
      range,
      page: String(page),
      limit: String(limit),
    }
    if (errorsOnly) p.has_errors = 'true'
    return p
  }, [range, errorsOnly, page])

  const { data, isLoading } = useSessions(params)
  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0

  const filtered = useMemo(() => {
    if (!search.trim()) return sessions
    const q = search.trim().toLowerCase()
    return sessions.filter(
      (s) =>
        (s.title ?? '').toLowerCase().includes(q) ||
        (s.cwd ?? '').toLowerCase().includes(q) ||
        s.session_id.toLowerCase().includes(q),
    )
  }, [sessions, search])

  const totalPages = Math.max(1, Math.ceil(total / limit))

  let sessionListBody: React.ReactNode
  if (isLoading) {
    sessionListBody = <SkeletonCard />
  } else if (filtered.length === 0) {
    sessionListBody = <EmptyState message="No sessions match these filters" />
  } else {
    sessionListBody = (
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-border border-b text-muted-foreground">
              <th className="py-2 text-left font-mono font-normal">
                Title / CWD
              </th>
              <th className="py-2 text-right font-mono font-normal">Tokens</th>
              <th className="hidden py-2 text-right font-mono font-normal sm:table-cell">
                Model
              </th>
              <th className="py-2 text-right font-mono font-normal">Result</th>
              <th className="py-2 text-right font-mono font-normal">When</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((s: Session) => (
              <tr
                key={s.session_id}
                className="group border-border/40 border-b transition-colors hover:bg-muted/40"
              >
                <td className="max-w-xl py-2 pr-4">
                  <Link
                    to="/sessions/$id"
                    params={{ id: s.session_id }}
                    className="block transition-colors hover:text-primary"
                  >
                    <p className="truncate text-foreground group-hover:text-primary">
                      {s.title ?? `session:${s.session_id.slice(0, 8)}`}
                    </p>
                    {s.cwd && (
                      <p className="truncate font-mono text-muted-foreground">
                        {s.cwd.replace(/^\/(?:home|Users)\/[^/]+/, '~')}
                      </p>
                    )}
                  </Link>
                </td>
                <td className="text-right font-mono text-foreground tabular-nums">
                  {fmtK(s.total_tokens)}
                </td>
                <td className="hidden text-right font-mono text-muted-foreground sm:table-cell">
                  {s.model?.replace('claude-', '') ?? '—'}
                </td>
                <td
                  className={`text-right font-mono ${stopReasonColor(s.stop_reason)}`}
                >
                  {s.error_count > 0
                    ? `${s.error_count} err`
                    : (s.stop_reason ?? '—')}
                </td>
                <td className="text-right font-mono text-muted-foreground">
                  {relTime(s.started_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-mono text-lg text-foreground">Sessions</h1>
        <span className="font-mono text-muted-foreground text-xs">
          {total.toLocaleString()} total
        </span>
      </div>

      <WindowControlBar
        value={{ range }}
        onChange={(next) => {
          if ('range' in next) {
            navigate({ search: { range: next.range } }).catch(() => {})
          }
        }}
        showCwd={false}
        showCustom={false}
      />

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setErrorsOnly((v) => !v)
              setPage(1)
            }}
            className={`rounded-lg border px-3 py-1 font-mono text-xs ${errorsOnly ? 'border-status-red bg-status-red/5 text-status-red' : 'border-border text-muted-foreground hover:text-foreground'}`}
          >
            Errors only
          </button>
          <input
            type="search"
            placeholder="Search title / cwd / id…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ml-auto min-w-[16rem] max-w-md flex-1 rounded-lg border border-border bg-muted px-3 py-1 font-mono text-foreground text-xs placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <CardHeader>
          <CardTitle className="sr-only">Session list</CardTitle>
        </CardHeader>

        {sessionListBody}

        {totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between border-border border-t pt-2">
            <button
              type="button"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="font-mono text-muted-foreground text-xs hover:text-foreground disabled:opacity-30"
            >
              ← prev
            </button>
            <span className="font-mono text-muted-foreground text-xs">
              page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="font-mono text-muted-foreground text-xs hover:text-foreground disabled:opacity-30"
            >
              next →
            </button>
          </div>
        )}
      </Card>
    </div>
  )
}
