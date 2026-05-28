import { ChevronDown, ChevronUp } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { Sheet } from '@/components/ui/Sheet'
import { Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useSessionDetails, useTokensSessions } from '@/hooks/useQueries'
import type { TokensQuery, TokensSessionRow, TokensSort } from '@/lib/api'
import {
  fmtCost,
  fmtTokens,
  relativeTime,
  shortCwd,
  shortId,
  shortModel,
  splitCwd,
} from '@/lib/format'
import { cacheRoiTone, effectiveTokensTone } from '@/lib/tone'

/** The sortable numeric/time columns of the top-sessions table, in display order; each entry pairs the API sort key with its header label and alignment so {@link SortHeader} can render and toggle sort consistently. */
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

/** Below this output-token share a session is mostly reading (large prompts/cache, little generation); rows under it get tinted so an operator can spot "expensive but barely produced anything" sessions. */
const LOW_OUTPUT_DENSITY_THRESHOLD = 0.05
/** Rows fetched per page of the table; keeps the panel scannable rather than dumping every session at once. */
const PAGE_SIZE = 10
/** A session is flagged as a cost outlier when it exceeds the page's median cost ({@link computeMedianCost}) by this factor. */
const OUTLIER_COST_MULTIPLIER = 3

/**
 * Compact "when" — bare unit, no "ago" suffix (the column header carries the
 * meaning) and no "just now" tier (small deltas render as `'5s'`).
 */
function fmtWhen(timestamp: string | null): string {
  return relativeTime(
    timestamp ? Date.now() - new Date(timestamp).getTime() : null,
    {
      suffix: '',
      justNowThresholdMs: 0,
    },
  )
}

/** Cache return-on-investment: tokens read back from cache per token spent creating it, the lever that tells whether a session's cache writes paid off. Null when nothing was written (no investment to measure against). */
function cacheRoiValue(
  cacheRead: number | null,
  cacheCreate: number | null,
): number | null {
  if (cacheCreate == null || cacheCreate === 0) return null
  return (cacheRead ?? 0) / cacheCreate
}

/** Formats a cache ROI ratio as a "×" multiple for the table, dashing out the null case (no cache writes to amortise). */
function fmtCacheRoi(value: number | null): string {
  if (value == null) return '—'
  return `${value.toFixed(1)}×`
}

/** Computes the share of a session's tokens that were generated output (vs prompt/cache input), returning both a display string and the raw ratio so the caller can additionally tint low-density rows via {@link LOW_OUTPUT_DENSITY_THRESHOLD}. */
function fmtOutputDensity(
  outputTokens: number | null,
  totalTokens: number,
): { value: string; ratio: number | null } {
  if (outputTokens == null || totalTokens === 0)
    return { value: '—', ratio: null }
  const ratio = outputTokens / totalTokens
  return { value: `${Math.round(ratio * 100)}%`, ratio }
}

/** Maps a raw API stop-reason into the short badge text shown in the table, returning null for ordinary completions so only abnormal endings (truncation, rate limiting) draw a badge. */
function stopReasonLabel(reason: string | null): string | null {
  if (reason === 'max_tokens') return 'truncated'
  if (reason === 'rate_limit') return 'rate-ltd'
  return null
}

/** Median per-session cost across the page, used as the baseline that {@link OUTLIER_COST_MULTIPLIER} multiplies to flag spend outliers; median (not mean) so one runaway session doesn't drag the threshold up and hide the others. */
function computeMedianCost(items: Array<{ cost_usd: number | null }>): number {
  const costs = items
    .map((sessionRow) => sessionRow.cost_usd)
    .filter((cost): cost is number => cost != null && cost > 0)
    .sort((first, second) => first - second)
  if (costs.length === 0) return 0
  const mid = Math.floor(costs.length / 2)
  return costs.length % 2 === 0
    ? ((costs[mid - 1] ?? 0) + (costs[mid] ?? 0)) / 2
    : (costs[mid] ?? 0)
}

/** Side sheet for one session in the top-sessions table: shows its CWD, model, effective tokens and cost up top, then lazily fetches and renders the per-tool timeline so an operator can drill from a spend outlier into what the session actually did. */
function SessionDrawer({
  session,
  onClose,
}: {
  session: TokensSessionRow
  onClose: () => void
}): React.ReactElement {
  const { data, isLoading, isError, error } = useSessionDetails(
    session.session_id,
  )
  const details = data as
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
  const tools = Array.isArray(details?.tools) ? details.tools : []
  return (
    <Sheet
      open
      title={session.title ?? `Session ${shortId(session.session_id)}`}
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
              {tools.map((tool) => (
                <div
                  key={tool.tool_use_id}
                  className="flex items-center gap-2 border-border/40 border-b py-1 text-xs"
                >
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {new Date(tool.ts).toLocaleTimeString()}
                  </span>
                  <span
                    className={`font-medium font-mono ${
                      tool.error ? 'text-status-red' : 'text-primary'
                    }`}
                  >
                    {tool.tool_name}
                  </span>
                  {tool.duration_ms != null && (
                    <span className="ml-auto text-muted-foreground">
                      {tool.duration_ms}ms
                    </span>
                  )}
                  {tool.error && (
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

/** Props for {@link SortHeader}: the column it represents, the table's currently-active sort key, and the callback to switch sort. */
interface SortHeaderProps {
  col: { key: TokensSort; label: string; align: 'left' | 'right' }
  current: TokensSort
  onSort: (key: TokensSort) => void
}

/** Clickable column header that toggles the table's sort; shows a chevron on the active column and mirrors its layout for right-aligned numeric columns so the arrow sits beside the label. */
function SortHeader({
  col,
  current,
  onSort,
}: SortHeaderProps): React.ReactElement {
  const isActive = current === col.key
  return (
    <th
      className={cn(
        'sticky top-0 z-10 whitespace-nowrap bg-card px-2 pb-2 font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider',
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

/** Tokens-page table listing top sessions by total tokens for the selected range. Rows link into the session detail page for drill-down. */
export function TopSessionsTable({
  query,
}: {
  query: TokensQuery
}): React.ReactElement {
  const [sort, setSort] = useState<TokensSort>('effective')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<TokensSessionRow | null>(null)
  const offset = page * PAGE_SIZE
  const { data, isLoading, isError, error } = useTokensSessions(query, {
    limit: PAGE_SIZE,
    offset,
    sort,
  })

  function handleSort(key: TokensSort): void {
    setSort(key)
    setPage(0)
  }

  const items = data?.items ?? []
  const medianCost = items.length > 0 ? computeMedianCost(items) : 0
  const top = items[0]
  const pageEffective = items.reduce(
    (sum, sessionRow) => sum + sessionRow.effective_tokens,
    0,
  )
  const totalErrors = items.reduce(
    (sum, sessionRow) => sum + (sessionRow.error_count ?? 0),
    0,
  )

  return (
    <>
      <Card className="flex flex-col">
        <CardHeader className="mb-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>Top sessions</CardTitle>
              <p className="mt-0.5 font-mono text-muted-foreground text-xs">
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
                    'font-bold font-mono text-3xl tabular-nums leading-none',
                    effectiveTokensTone(top.effective_tokens),
                  )}
                >
                  {fmtTokens(top.effective_tokens)}
                </p>
                <p className="mt-0.5 font-mono text-muted-foreground text-xs">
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
            <div className="-mx-2 max-h-120 overflow-auto px-2">
              <table className="w-full caption-bottom border-separate border-spacing-0 text-xs tabular-nums">
                <thead>
                  <tr>
                    <th className="sticky top-0 z-10 bg-card px-2 pb-2 text-left font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider">
                      Title / CWD
                    </th>
                    <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-left font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider sm:table-cell">
                      Model
                    </th>
                    <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-right font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider lg:table-cell">
                      Cache ROI
                    </th>
                    <th className="sticky top-0 z-10 hidden whitespace-nowrap bg-card px-2 pb-2 text-right font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider lg:table-cell">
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
                  {items.map((session, index) => {
                    const { parent, name } = splitCwd(session.cwd)
                    const cacheRoi = cacheRoiValue(
                      session.cache_read_tokens,
                      session.cache_create_tokens,
                    )
                    const outputDensity = fmtOutputDensity(
                      session.output_tokens,
                      session.total_tokens,
                    )
                    const isOutlierCost =
                      medianCost > 0 &&
                      session.cost_usd != null &&
                      session.cost_usd > OUTLIER_COST_MULTIPLIER * medianCost
                    const isTop = index === 0 && page === 0
                    const zebra = index % 2 === 1
                    return (
                      <tr
                        key={session.session_id}
                        onClick={() => setSelected(session)}
                        className={cn(
                          'cursor-pointer transition-colors hover:bg-muted/40',
                          zebra && 'bg-background/40',
                          isTop && 'ring-1 ring-primary/20 ring-inset',
                        )}
                      >
                        <td className="max-w-xs px-2 py-1.5 align-top">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="truncate font-mono text-foreground">
                              {session.title ??
                                `Session ${shortId(session.session_id)}`}
                            </span>
                            {(session.error_count ?? 0) > 0 && (
                              <Badge color="red" className="h-4 px-1 text-xs">
                                {session.error_count} err
                              </Badge>
                            )}
                            {stopReasonLabel(session.stop_reason) && (
                              <Badge color="amber" className="h-4 px-1 text-xs">
                                {stopReasonLabel(session.stop_reason)}
                              </Badge>
                            )}
                            {(session.compaction_count ?? 0) >= 2 && (
                              <Badge color="amber" className="h-4 px-1 text-xs">
                                {session.compaction_count}× compact
                              </Badge>
                            )}
                          </div>
                          <div
                            className="truncate font-mono text-xs"
                            title={session.cwd ?? '—'}
                          >
                            <span className="text-muted-foreground">
                              {parent}
                            </span>
                            <span className="text-foreground">{name}</span>
                          </div>
                        </td>
                        <td className="hidden whitespace-nowrap px-2 py-1.5 font-mono text-muted-foreground sm:table-cell">
                          {shortModel(session.model)}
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
                            effectiveTokensTone(session.effective_tokens),
                          )}
                        >
                          {fmtTokens(session.effective_tokens)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-muted-foreground">
                          {fmtTokens(session.total_tokens)}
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
                              {fmtCost(session.cost_usd)}
                            </span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-muted-foreground">
                          {fmtWhen(session.started_at)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex items-center justify-between border-border border-t pt-3 font-mono text-xs">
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
                    onClick={() => setPage((page) => Math.max(0, page - 1))}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
                  >
                    <ChevronUp size={10} className="-rotate-90" /> prev
                  </button>
                  <button
                    type="button"
                    disabled={offset + PAGE_SIZE >= data.total}
                    onClick={() => setPage((page) => page + 1)}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 disabled:hover:text-muted-foreground"
                  >
                    next <ChevronDown size={10} className="-rotate-90" />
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
