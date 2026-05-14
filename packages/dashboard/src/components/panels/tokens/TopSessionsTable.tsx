import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { Sheet } from '@/components/ui/Sheet'
import { Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useSessionDetails, useTokensSessions } from '@/hooks/useQueries'
import type { TokensQuery, TokensSessionRow, TokensSort } from '@/lib/api'
import { fmtCost, fmtTokens } from '@/lib/format'

const COLS: Array<{
  key: TokensSort
  label: string
  align: 'left' | 'right'
}> = [
  { key: 'effective', label: 'Effective', align: 'right' },
  { key: 'tokens', label: 'Total', align: 'right' },
  { key: 'cost', label: 'Cost', align: 'right' },
  { key: 'started_at', label: 'When', align: 'right' },
]

const LOW_OUTPUT_DENSITY_THRESHOLD = 0.05
const PAGE_SIZE = 10
const OUTLIER_COST_MULTIPLIER = 3

function fmtWhen(ts: string | null): string {
  if (!ts) return '—'
  const d = Date.now() - new Date(ts).getTime()
  if (d < 60_000) return `${Math.floor(d / 1000)}s`
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`
  return `${Math.floor(d / 86_400_000)}d`
}

function shortCwd(c: string | null): string {
  if (!c) return '—'
  return c.replace(/^\/(?:home|Users)\/[^/]+/, '~')
}

function splitCwd(c: string | null): { parent: string; name: string } {
  if (!c) return { parent: '', name: '—' }
  const short = shortCwd(c)
  const slash = short.lastIndexOf('/')
  if (slash === -1) return { parent: '', name: short }
  return { parent: `${short.slice(0, slash)}/`, name: short.slice(slash + 1) }
}

function shortModel(model: string | null): string {
  if (!model) return '—'
  return model.replace(/^claude-/, '').replace(/-\d{8}$/, '')
}

function cacheRoiValue(
  cacheRead: number | null,
  cacheCreate: number | null,
): number | null {
  if (cacheCreate == null || cacheCreate === 0) return null
  return (cacheRead ?? 0) / cacheCreate
}

function fmtCacheRoi(value: number | null): string {
  if (value == null) return '—'
  return `${value.toFixed(1)}×`
}

function cacheRoiTone(value: number | null): string {
  if (value == null) return 'text-muted-foreground'
  if (value >= 50) return 'text-status-green'
  if (value >= 10) return 'text-foreground'
  return 'text-muted-foreground'
}

function fmtOutputDensity(
  outputTokens: number | null,
  totalTokens: number,
): { value: string; ratio: number | null } {
  if (outputTokens == null || totalTokens === 0)
    return { value: '—', ratio: null }
  const ratio = outputTokens / totalTokens
  return { value: `${Math.round(ratio * 100)}%`, ratio }
}

function stopReasonLabel(reason: string | null): string | null {
  if (reason === 'max_tokens') return 'truncated'
  if (reason === 'rate_limit') return 'rate-ltd'
  return null
}

function effectiveTokensTone(value: number): string {
  if (value >= 10_000_000) return 'text-status-amber'
  if (value >= 1_000_000) return 'text-foreground'
  return 'text-muted-foreground'
}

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

interface SortHeaderProps {
  col: { key: TokensSort; label: string; align: 'left' | 'right' }
  current: TokensSort
  onSort: (key: TokensSort) => void
}

function SortHeader({ col, current, onSort }: SortHeaderProps) {
  const isActive = current === col.key
  return (
    <th
      className={cn(
        'sticky top-0 z-10 whitespace-nowrap bg-card px-2 pb-2 font-mono font-medium text-muted-foreground text-xs uppercase tracking-wider',
        col.align === 'right' ? 'text-right' : 'text-left',
        isActive && 'text-foreground',
      )}
    >
      <button
        type="button"
        onClick={() => onSort(col.key)}
        className={cn(
          'inline-flex items-center gap-1 transition-colors hover:text-foreground',
          col.align === 'right' && 'flex-row-reverse',
        )}
      >
        <span>{col.label}</span>
        {isActive && <ChevronDown size={11} aria-hidden />}
      </button>
    </th>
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

  function handleSort(key: TokensSort) {
    setSort(key)
    setPage(0)
  }

  const items = data?.items ?? []
  const medianCost = items.length > 0 ? computeMedianCost(items) : 0
  const top = items[0]
  const pageEffective = items.reduce((sum, s) => sum + s.effective_tokens, 0)
  const totalErrors = items.reduce((sum, s) => sum + (s.error_count ?? 0), 0)

  return (
    <>
      <Card className="flex flex-col">
        <CardHeader className="mb-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>Top sessions</CardTitle>
              <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {data
                  ? `${data.total.toLocaleString()} sessions · sorted by ${sort}`
                  : 'loading…'}
                {totalErrors > 0 && (
                  <>
                    {' '}
                    ·{' '}
                    <span className="text-status-red">
                      {totalErrors} errors
                    </span>
                  </>
                )}
              </p>
            </div>
            {top && (
              <div className="text-right">
                <p
                  className={cn(
                    'font-bold font-mono text-3xl leading-none tabular-nums',
                    effectiveTokensTone(top.effective_tokens),
                  )}
                >
                  {fmtTokens(top.effective_tokens)}
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                  top session eff
                </p>
              </div>
            )}
          </div>
        </CardHeader>

        {isLoading && <Skeleton className="h-40" />}
        {isError && <PanelError error={error} label="top sessions" />}

        {!(isLoading || isError) && items.length === 0 && (
          <p className="py-4 text-muted-foreground text-xs">
            No sessions in this window
          </p>
        )}

        {!(isLoading || isError) && items.length > 0 && (
          <>
            <div className="-mx-2 max-h-[480px] overflow-auto px-2">
              <table className="w-full caption-bottom border-separate border-spacing-0 text-xs tabular-nums">
                <thead>
                  <tr>
                    <th className="sticky top-0 z-10 bg-card px-2 pb-2 text-left font-mono font-medium text-muted-foreground text-xs uppercase tracking-wider">
                      Title / CWD
                    </th>
                    <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-left font-mono font-medium text-muted-foreground text-xs uppercase tracking-wider sm:table-cell">
                      Model
                    </th>
                    <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-right font-mono font-medium text-muted-foreground text-xs uppercase tracking-wider lg:table-cell">
                      Cache ROI
                    </th>
                    <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-right font-mono font-medium text-muted-foreground text-xs uppercase tracking-wider lg:table-cell">
                      Output %
                    </th>
                    {COLS.map((col) => (
                      <SortHeader
                        key={col.key}
                        col={col}
                        current={sort}
                        onSort={handleSort}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((s, index) => {
                    const { parent, name } = splitCwd(s.cwd)
                    const cacheRoi = cacheRoiValue(
                      s.cache_read_tokens,
                      s.cache_create_tokens,
                    )
                    const outputDensity = fmtOutputDensity(
                      s.output_tokens,
                      s.total_tokens,
                    )
                    const isOutlierCost =
                      medianCost > 0 &&
                      s.cost_usd != null &&
                      s.cost_usd > OUTLIER_COST_MULTIPLIER * medianCost
                    const isTop = index === 0 && page === 0
                    const zebra = index % 2 === 1
                    return (
                      <tr
                        key={s.session_id}
                        onClick={() => setSelected(s)}
                        className={cn(
                          'cursor-pointer transition-colors hover:bg-muted/40',
                          zebra && 'bg-background/40',
                          isTop && 'ring-1 ring-inset ring-primary/20',
                        )}
                      >
                        <td className="max-w-xs px-2 py-1.5 align-top">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="truncate font-mono text-foreground">
                              {s.title ?? `Session ${s.session_id.slice(0, 8)}`}
                            </span>
                            {(s.error_count ?? 0) > 0 && (
                              <Badge
                                color="red"
                                className="h-4 px-1 text-[10px]"
                              >
                                {s.error_count} err
                              </Badge>
                            )}
                            {stopReasonLabel(s.stop_reason) && (
                              <Badge
                                color="amber"
                                className="h-4 px-1 text-[10px]"
                              >
                                {stopReasonLabel(s.stop_reason)}
                              </Badge>
                            )}
                            {(s.compaction_count ?? 0) >= 2 && (
                              <Badge
                                color="amber"
                                className="h-4 px-1 text-[10px]"
                              >
                                {s.compaction_count}× compact
                              </Badge>
                            )}
                          </div>
                          <div
                            className="truncate font-mono text-[10px]"
                            title={s.cwd ?? '—'}
                          >
                            <span className="text-muted-foreground">
                              {parent}
                            </span>
                            <span className="text-foreground">{name}</span>
                          </div>
                        </td>
                        <td className="hidden whitespace-nowrap px-2 py-1.5 font-mono text-muted-foreground sm:table-cell">
                          {shortModel(s.model)}
                        </td>
                        <td
                          className={cn(
                            'hidden whitespace-nowrap px-2 py-1.5 text-right font-mono lg:table-cell',
                            cacheRoiTone(cacheRoi),
                          )}
                        >
                          {fmtCacheRoi(cacheRoi)}
                        </td>
                        <td
                          className={cn(
                            'hidden whitespace-nowrap px-2 py-1.5 text-right font-mono lg:table-cell',
                            outputDensity.ratio != null &&
                              outputDensity.ratio < LOW_OUTPUT_DENSITY_THRESHOLD
                              ? 'text-status-amber'
                              : 'text-muted-foreground',
                          )}
                        >
                          {outputDensity.value}
                        </td>
                        <td
                          className={cn(
                            'whitespace-nowrap px-2 py-1.5 text-right font-mono',
                            effectiveTokensTone(s.effective_tokens),
                          )}
                        >
                          {fmtTokens(s.effective_tokens)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-muted-foreground">
                          {fmtTokens(s.total_tokens)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono">
                          <span className="inline-flex items-center gap-1">
                            {isOutlierCost && (
                              <span
                                className="text-status-amber"
                                title="3× median cost for this page"
                              >
                                ⚠
                              </span>
                            )}
                            <span
                              className={cn(
                                isOutlierCost
                                  ? 'text-status-amber'
                                  : 'text-foreground',
                              )}
                            >
                              {fmtCost(s.cost_usd)}
                            </span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-muted-foreground">
                          {fmtWhen(s.started_at)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex items-center justify-between border-border border-t pt-3 font-mono text-[10px]">
              <span className="text-muted-foreground uppercase tracking-wider">
                Page eff{' '}
                <span className="text-foreground">
                  {fmtTokens(pageEffective)}
                </span>
                <span className="ml-3 text-muted-foreground">
                  {offset + 1}–{Math.min(offset + PAGE_SIZE, data?.total ?? 0)}{' '}
                  of {data?.total ?? 0}
                </span>
              </span>
              {data && data.total > PAGE_SIZE && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
                  >
                    <ChevronUp size={10} className="rotate-[-90deg]" /> prev
                  </button>
                  <button
                    type="button"
                    disabled={offset + PAGE_SIZE >= data.total}
                    onClick={() => setPage((p) => p + 1)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
                  >
                    next <ChevronDown size={10} className="rotate-[-90deg]" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </Card>
      {selected && (
        <SessionDrawer session={selected} onClose={() => setSelected(null)} />
      )}
    </>
  )
}
