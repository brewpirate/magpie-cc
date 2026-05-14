import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { X } from 'lucide-react'
import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Input } from '@/components/ui/Input'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useSessions, useTags } from '@/hooks/useQueries'
import type { Session } from '@/lib/api'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'

type Range = 'today' | '24h' | '7d' | '30d'

const VALID_RANGES: Range[] = ['today', '24h', '7d', '30d']

/**
 * Default time window for the `/sessions` route. Exported so tag links in the
 * sidebar and `/tags` page can navigate here with a valid `range` search
 * param without each call site hardcoding the literal.
 */
export const DEFAULT_SESSION_RANGE = '7d' as const

export const Route = createFileRoute('/sessions/')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : (getPersistedRange(VALID_RANGES) ?? DEFAULT_SESSION_RANGE),
    // Comma-separated tag slugs. Multiple selected slugs use AND semantics
    // server-side (issue #113); kept as a single string in the URL so it
    // round-trips cleanly through TanStack Router's search serialiser.
    tag: typeof search.tag === 'string' ? search.tag : '',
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

function resolvedTitle(session: Session): string {
  return (
    session.user_title ??
    session.title ??
    `session:${session.session_id.slice(0, 8)}`
  )
}

function SessionsListPage() {
  const { range, tag } = Route.useSearch()
  const navigate = useNavigate({ from: '/sessions/' })

  // Mirror the active range into shared persistence so other pages stay
  // in sync.
  useEffect(() => {
    setPersistedRange(range)
  }, [range])
  const [errorsOnly, setErrorsOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const limit = 50

  const activeTagSlugs = useMemo(
    () =>
      tag
        .split(',')
        .map((slug) => slug.trim())
        .filter((slug) => slug.length > 0),
    [tag],
  )
  const { data: tagsData } = useTags()
  const allTags = tagsData?.tags ?? []

  // Reset page when filters change (derived state during render).
  const prevFiltersRef = useRef(`${range}|${tag}|${errorsOnly}`)
  const filtersKey = `${range}|${tag}|${errorsOnly}`
  if (prevFiltersRef.current !== filtersKey) {
    prevFiltersRef.current = filtersKey
    setPage(1)
  }

  const params = useMemo<Record<string, string>>(() => {
    const p: Record<string, string> = {
      range,
      page: String(page),
      limit: String(limit),
    }
    if (errorsOnly) p.has_errors = 'true'
    if (activeTagSlugs.length > 0) p.tag = activeTagSlugs.join(',')
    return p
  }, [range, errorsOnly, page, activeTagSlugs])

  const { data, isLoading } = useSessions(params)
  const sessions = data?.sessions ?? []
  const total = data?.total ?? 0

  const filtered = useMemo(() => {
    if (!search.trim()) return sessions
    const q = search.trim().toLowerCase()
    return sessions.filter(
      (session) =>
        resolvedTitle(session).toLowerCase().includes(q) ||
        (session.cwd ?? '').toLowerCase().includes(q) ||
        session.session_id.toLowerCase().includes(q) ||
        session.tags.some((tag) => tag.slug.includes(q)),
    )
  }, [sessions, search])

  const totalPages = Math.max(1, Math.ceil(total / limit))

  const setTagFilter = (slugs: string[]) => {
    navigate({
      search: (prev) => ({ ...prev, tag: slugs.join(',') }),
    }).catch(() => {})
  }
  const toggleTag = (slug: string) => {
    if (activeTagSlugs.includes(slug)) {
      setTagFilter(activeTagSlugs.filter((activeSlug) => activeSlug !== slug))
    } else {
      setTagFilter([...activeTagSlugs, slug])
    }
  }
  const clearTags = () => setTagFilter([])

  let sessionListBody: React.ReactNode
  if (isLoading) {
    sessionListBody = <SkeletonCard />
  } else if (filtered.length === 0) {
    sessionListBody = <EmptyState message="No sessions match these filters" />
  } else {
    sessionListBody = (
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Title / CWD</TableHead>
            <TableHead className="text-right">Tokens</TableHead>
            <TableHead className="hidden text-right sm:table-cell">
              Model
            </TableHead>
            <TableHead className="text-right">Result</TableHead>
            <TableHead className="text-right">When</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((session: Session) => (
            <TableRow
              key={session.session_id}
              className="group hover:bg-muted/40"
            >
              <TableCell className="max-w-xl py-2 pr-4">
                <Link
                  to="/sessions/$id"
                  params={{ id: session.session_id }}
                  className="block transition-colors hover:text-primary"
                >
                  <p className="truncate text-foreground group-hover:text-primary">
                    {resolvedTitle(session)}
                  </p>
                  {session.cwd && (
                    <p className="truncate font-mono text-muted-foreground">
                      {session.cwd.replace(/^\/(?:home|Users)\/[^/]+/, '~')}
                    </p>
                  )}
                </Link>
                {session.tags.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {session.tags.map((tag) => (
                      <Badge key={tag.tag_id} color="primary">
                        {tag.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </TableCell>
              <TableCell className="text-right font-mono text-foreground tabular-nums">
                {fmtK(session.total_tokens)}
              </TableCell>
              <TableCell className="hidden text-right font-mono text-muted-foreground sm:table-cell">
                {session.model?.replace('claude-', '') ?? '—'}
              </TableCell>
              <TableCell
                className={`text-right font-mono ${stopReasonColor(session.stop_reason)}`}
              >
                {session.error_count > 0
                  ? `${session.error_count} err`
                  : (session.stop_reason ?? '—')}
              </TableCell>
              <TableCell className="text-right font-mono text-muted-foreground">
                {relTime(session.started_at)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
            navigate({
              search: (prev) => ({ ...prev, range: next.range }),
            }).catch(() => {})
          }
        }}
        showCwd={false}
        showCustom={false}
      />

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setErrorsOnly((v) => !v)}
            className={`rounded-lg border px-3 py-1 font-mono text-xs ${errorsOnly ? 'border-status-red bg-status-red/5 text-status-red' : 'border-border text-muted-foreground hover:text-foreground'}`}
          >
            Errors only
          </button>
          {allTags.length > 0 && (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-lg border border-border px-3 py-1 font-mono text-muted-foreground text-xs hover:text-foreground">
                Tags
                {activeTagSlugs.length > 0 && (
                  <span className="ml-1 text-primary">
                    ({activeTagSlugs.length})
                  </span>
                )}
              </summary>
              <div className="absolute z-10 mt-1 max-h-64 w-56 overflow-y-auto rounded-lg border border-border bg-popover p-2 shadow-lg">
                {allTags.map((tag) => {
                  const active = activeTagSlugs.includes(tag.slug)
                  return (
                    <button
                      type="button"
                      key={tag.tag_id}
                      onClick={() => toggleTag(tag.slug)}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-xs transition-colors hover:bg-muted ${active ? 'text-primary' : 'text-muted-foreground'}`}
                    >
                      <span
                        className={`flex h-3 w-3 shrink-0 items-center justify-center rounded border ${active ? 'border-primary bg-primary/20' : 'border-border'}`}
                      >
                        {active && (
                          <span className="h-1.5 w-1.5 rounded-sm bg-primary" />
                        )}
                      </span>
                      <span className="truncate">{tag.name}</span>
                    </button>
                  )
                })}
              </div>
            </details>
          )}
          {activeTagSlugs.length > 0 && (
            <div className="flex items-center gap-1">
              {activeTagSlugs.map((slug) => {
                const tagInfo = allTags.find((tag) => tag.slug === slug)
                return (
                  <button
                    type="button"
                    key={slug}
                    onClick={() => toggleTag(slug)}
                    className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-primary text-xs hover:bg-primary/20"
                    title={`Remove "${tagInfo?.name ?? slug}" filter`}
                  >
                    {tagInfo?.name ?? slug}
                    <X size={10} />
                  </button>
                )
              })}
              <button
                type="button"
                onClick={clearTags}
                className="ml-1 font-mono text-muted-foreground text-xs hover:text-foreground"
              >
                clear
              </button>
            </div>
          )}
          <Input
            type="search"
            placeholder="Search title / cwd / id / tag…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ml-auto min-w-[16rem] max-w-md flex-1 font-mono text-xs"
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
