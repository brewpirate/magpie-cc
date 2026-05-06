import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { Sheet } from '@/components/ui/Sheet'
import { Skeleton } from '@/components/ui/Skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table'
import { useSessionDetails, useTokensSessions } from '@/hooks/useQueries'
import type { TokensQuery, TokensSessionRow, TokensSort } from '@/lib/api'

const COLS: Array<{ key: TokensSort; label: string; align: 'left' | 'right' }> =
  [
    { key: 'effective', label: 'Effective', align: 'right' },
    { key: 'tokens', label: 'Total', align: 'right' },
    { key: 'cost', label: 'Cost', align: 'right' },
    { key: 'started_at', label: 'When', align: 'right' },
  ]

const LOW_OUTPUT_DENSITY_THRESHOLD = 0.05

const PAGE_SIZE = 10

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

function fmtCost(n: number | null): string {
  if (n == null) return '—'
  if (n >= 100) return `$${n.toFixed(0)}`
  return `$${n.toFixed(2)}`
}

function fmtWhen(ts: string | null): string {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s`
  if (d < 3600_000) return `${Math.floor(d / 60_000)}m`
  if (d < 86400_000) return `${Math.floor(d / 3600_000)}h`
  return `${Math.floor(d / 86400_000)}d`
}

function shortCwd(c: string | null): string {
  if (!c) return '—'
  return c.replace(/^\/(?:home|Users)\/[^/]+/, '~')
}

function fmtCacheRoi(
  cacheRead: number | null,
  cacheCreate: number | null,
): string {
  if (cacheCreate == null || cacheCreate === 0) return '0×'
  const ratio = (cacheRead ?? 0) / cacheCreate
  return `${ratio.toFixed(1)}×`
}

function fmtOutputDensity(
  outputTokens: number | null,
  totalTokens: number,
): string {
  if (outputTokens == null || totalTokens === 0) return '—'
  return `${Math.round((outputTokens / totalTokens) * 100)}%`
}

function stopReasonLabel(reason: string | null): string | null {
  if (reason === 'max_tokens') return 'truncated'
  if (reason === 'rate_limit') return 'rate-ltd'
  return null
}

const OUTLIER_COST_MULTIPLIER = 3

function computeMedianCost(items: Array<{ cost_usd: number | null }>): number {
  const costs = items
    .map((s) => s.cost_usd)
    .filter((c): c is number => c != null && c > 0)
    .sort((a, b) => a - b)
  if (costs.length === 0) return 0
  const mid = Math.floor(costs.length / 2)
  return costs.length % 2 === 0
    ? ((costs[mid - 1] ?? 0) + (costs[mid] ?? 0)) / 2
    : (costs[mid] ?? 0)
}

function SessionDrawer({
  session,
  onClose,
}: {
  session: TokensSessionRow
  onClose: () => void
}) {
  const { data, isLoading, isError, error } = useSessionDetails(
    session.session_id,
  )
  const d = data as
    | {
        session: { title: string | null }
        tools?: Array<{
          tool_use_id: string
          tool_name: string
          ts: string
          duration_ms: number | null
          error: string | null
        }> | null
      }
    | undefined
  // Defensive: backend may return tools omitted, null, or as a non-array type
  // for sessions that haven't been parsed yet.
  const tools = Array.isArray(d?.tools) ? d.tools : []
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
            <p className="mt-0.5 truncate font-mono text-muted-foreground">
              {shortCwd(session.cwd)}
            </p>
          </div>
          <div>
            <span className="kicker">Model</span>
            <p className="mt-0.5 font-mono text-muted-foreground">
              {session.model ?? '—'}
            </p>
          </div>
          <div>
            <span className="kicker">Effective tokens</span>
            <p className="mt-0.5 font-mono text-foreground">
              {session.effective_tokens.toLocaleString()}
            </p>
          </div>
          <div>
            <span className="kicker">Cost</span>
            <p className="mt-0.5 font-mono text-foreground">
              {fmtCost(session.cost_usd)}
            </p>
          </div>
        </div>

        <div>
          <p className="kicker mb-2">Tool Timeline</p>
          {isLoading && <Skeleton className="h-32" />}
          {!isLoading && isError && (
            <PanelError error={error} label="session details" />
          )}
          {!(isLoading || isError) && (
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {tools.map((t) => (
                <div
                  key={t.tool_use_id}
                  className="flex items-center gap-2 border-border/40 border-b py-1 text-xs"
                >
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {new Date(t.ts).toLocaleTimeString()}
                  </span>
                  <span
                    className={`font-medium font-mono ${
                      t.error ? 'text-status-red' : 'text-primary'
                    }`}
                  >
                    {t.tool_name}
                  </span>
                  {t.duration_ms != null && (
                    <span className="ml-auto text-muted-foreground">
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
              {tools.length === 0 && (
                <p className="py-2 text-muted-foreground text-xs">
                  No tool calls recorded
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  )
}

export function TopSessionsTable({ query }: { query: TokensQuery }) {
  const [sort, setSort] = useState<TokensSort>('effective')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<TokensSessionRow | null>(null)
  const offset = page * PAGE_SIZE
  const { data, isLoading, isError, error } = useTokensSessions(query, {
    limit: PAGE_SIZE,
    offset,
    sort,
  })

  const tableError = isError ? (
    <PanelError error={error} label="top sessions" />
  ) : null
  const tableContent = isLoading ? <Skeleton className="h-40" /> : tableError

  const medianCost =
    data && data.items.length > 0 ? computeMedianCost(data.items) : 0

  const tableData =
    !(isLoading || isError) && data && data.items.length > 0 ? (
      <>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-2">Title / CWD</TableHead>
              <TableHead className="hidden px-2 sm:table-cell">Model</TableHead>
              <TableHead className="hidden px-2 text-right lg:table-cell">
                Cache ROI
              </TableHead>
              <TableHead className="hidden px-2 text-right lg:table-cell">
                Output %
              </TableHead>
              {COLS.map((col) => (
                <TableHead
                  key={col.key}
                  className={`px-2 text-${col.align} ${sort === col.key ? 'text-foreground' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSort(col.key)
                      setPage(0)
                    }}
                    className="hover:text-foreground"
                  >
                    {col.label}
                    {sort === col.key && <span className="ml-1">↓</span>}
                  </button>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((s) => (
              <TableRow
                key={s.session_id}
                onClick={() => setSelected(s)}
                className="cursor-pointer hover:bg-muted/50"
              >
                <TableCell className="max-w-xs px-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="truncate text-foreground">
                      {s.title ?? `Session ${s.session_id.slice(0, 8)}`}
                    </span>
                    {(s.error_count ?? 0) > 0 && (
                      <Badge color="red" className="h-4 px-1 text-xs">
                        {s.error_count} err
                      </Badge>
                    )}
                    {stopReasonLabel(s.stop_reason) && (
                      <Badge color="amber" className="h-4 px-1 text-xs">
                        {stopReasonLabel(s.stop_reason)}
                      </Badge>
                    )}
                    {(s.compaction_count ?? 0) >= 2 && (
                      <Badge color="amber" className="h-4 px-1 text-xs">
                        {s.compaction_count}× compact
                      </Badge>
                    )}
                  </div>
                  <div className="truncate font-mono text-muted-foreground">
                    {shortCwd(s.cwd)}
                  </div>
                </TableCell>
                <TableCell className="hidden px-2 font-mono text-muted-foreground sm:table-cell">
                  {s.model ?? '—'}
                </TableCell>
                <TableCell className="hidden px-2 text-right font-mono text-muted-foreground lg:table-cell">
                  {fmtCacheRoi(s.cache_read_tokens, s.cache_create_tokens)}
                </TableCell>
                <TableCell
                  className={`hidden px-2 text-right font-mono lg:table-cell ${
                    s.output_tokens != null &&
                    s.total_tokens > 0 &&
                    s.output_tokens / s.total_tokens <
                      LOW_OUTPUT_DENSITY_THRESHOLD
                      ? 'text-status-amber'
                      : 'text-muted-foreground'
                  }`}
                >
                  {fmtOutputDensity(s.output_tokens, s.total_tokens)}
                </TableCell>
                <TableCell className="px-2 text-right font-mono">
                  {fmtNum(s.effective_tokens)}
                </TableCell>
                <TableCell className="px-2 text-right font-mono text-muted-foreground">
                  {fmtNum(s.total_tokens)}
                </TableCell>
                <TableCell className="px-2 text-right font-mono">
                  <span className="inline-flex items-center gap-1">
                    {medianCost > 0 &&
                      s.cost_usd != null &&
                      s.cost_usd > OUTLIER_COST_MULTIPLIER * medianCost && (
                        <span
                          className="text-status-amber"
                          title="Cost outlier: >3× page median"
                        >
                          ⚠
                        </span>
                      )}
                    {fmtCost(s.cost_usd)}
                  </span>
                </TableCell>
                <TableCell className="px-2 text-right font-mono text-muted-foreground">
                  {fmtWhen(s.started_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data.total > PAGE_SIZE && (
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="font-mono text-muted-foreground">
              {offset + 1}–{Math.min(offset + PAGE_SIZE, data.total)} of{' '}
              {data.total}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="rounded px-2 py-1 font-mono text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
              >
                ← prev
              </button>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= data.total}
                onClick={() => setPage((p) => p + 1)}
                className="rounded px-2 py-1 font-mono text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
              >
                next →
              </button>
            </div>
          </div>
        )}
      </>
    ) : null

  const emptyContent =
    !(isLoading || isError) && (!data || data.items.length === 0) ? (
      <p className="py-4 text-muted-foreground text-xs">
        No sessions in this window
      </p>
    ) : null

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Top sessions</CardTitle>
            {data && (
              <span className="font-mono text-muted-foreground text-xs">
                {data.total} total
              </span>
            )}
          </div>
        </CardHeader>
        {tableContent}
        {emptyContent}
        {tableData}
      </Card>
      {selected && (
        <SessionDrawer session={selected} onClose={() => setSelected(null)} />
      )}
    </>
  )
}
