import type { ToolLatencyResponse } from '@magpie/core'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { EmptyState } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useToolLatency } from '@/hooks/useQueries'
import { fmtDuration, shortenToolName } from '@/lib/format'
import { type ToolLatency, toStandardRange } from '@/lib/schemas'
import { errorRateTone, latencyTone } from '@/lib/tone'

/**
 * The set of latency-row fields a user can sort the table by;
 * constraining the sort key to these names keeps click-to-sort
 * wired only to columns that actually exist on the row.
 */
type SortKey =
  | 'tool_name'
  | 'p50_ms'
  | 'p95_ms'
  | 'max_ms'
  | 'error_rate'
  | 'call_count'

/**
 * Which way the latency table's active column is ordered; clicking
 * the active header flips between these two.
 */
type SortDirection = 'asc' | 'desc'

/**
 * Produces both a compact label and the untouched original for a
 * tool name, so the latency table can stay narrow while still
 * exposing the full name on hover.
 */
function cleanToolName(name: string): { display: string; full: string } {
  return { display: shortenToolName(name), full: name }
}

/**
 * Props for {@link SortHeader}: the column it represents plus the
 * current sort state, so the header can render its active/inactive
 * direction indicator.
 */
interface SortHeaderProps {
  label: string
  sortKey: SortKey
  currentKey: SortKey
  direction: SortDirection
  align?: 'left' | 'right'
  onClick: (key: SortKey) => void
}

/**
 * Clickable table-header cell for the latency table: shows the
 * column label and a direction chevron when this column is the
 * active sort, and reports clicks up so the parent can toggle sort
 * key/direction.
 */
function SortHeader({
  label,
  sortKey,
  currentKey,
  direction,
  align = 'right',
  onClick,
}: SortHeaderProps): React.ReactElement {
  const isActive = currentKey === sortKey
  const Icon = direction === 'asc' ? ChevronUp : ChevronDown
  return (
    <th
      className={mergeClassNames(
        'sticky top-0 z-10 whitespace-nowrap bg-card pb-2 font-medium font-mono text-muted-foreground text-xs uppercase tracking-wider',
        align === 'right' ? 'pl-3 text-right' : 'w-full text-left',
      )}
    >
      <button
        type="button"
        onClick={(): void => onClick(sortKey)}
        className={mergeClassNames(
          'inline-flex items-center gap-1 transition-colors hover:text-foreground',
          align === 'right' ? 'flex-row-reverse' : '',
          isActive && 'text-foreground',
        )}
      >
        <span>{label}</span>
        {isActive && <Icon size={11} aria-hidden />}
      </button>
    </th>
  )
}

/**
 * Body of the loaded card: sortable latency table + summary stat
 * row above it. Extracted so the {@link MagpieQueryCard} render-prop
 * has a clean call site and `data` is non-null by the contract of
 * the lifecycle wrapper.
 */
function ToolLatencyBody({
  data,
}: {
  data: ToolLatencyResponse
}): React.ReactElement {
  const [sortKey, setSortKey] = useState<SortKey>('p95_ms')
  const [direction, setDirection] = useState<SortDirection>('desc')

  const tools = useMemo<ToolLatency[]>(() => data.tools ?? [], [data])

  const sortedTools = useMemo(() => {
    const copy = [...tools]
    copy.sort((first, second) => {
      const firstValue = first[sortKey]
      const secondValue = second[sortKey]
      if (firstValue == null && secondValue == null) return 0
      if (firstValue == null) return 1
      if (secondValue == null) return -1
      if (typeof firstValue === 'string' && typeof secondValue === 'string') {
        return direction === 'asc'
          ? firstValue.localeCompare(secondValue)
          : secondValue.localeCompare(firstValue)
      }
      return direction === 'asc'
        ? Number(firstValue) - Number(secondValue)
        : Number(secondValue) - Number(firstValue)
    })
    return copy
  }, [tools, sortKey, direction])

  const maxCalls = useMemo(
    () => tools.reduce((max, tool) => Math.max(max, tool.call_count), 1),
    [tools],
  )

  const summary = useMemo(() => {
    if (tools.length === 0) return null
    const totalCalls = tools.reduce((sum, tool) => sum + tool.call_count, 0)
    const errorWeighted = tools.reduce(
      (sum, tool) => sum + tool.error_rate * tool.call_count,
      0,
    )
    const overallErrorRate = totalCalls > 0 ? errorWeighted / totalCalls : 0
    return {
      toolCount: tools.length,
      totalCalls,
      overallErrorRate,
    }
  }, [tools])

  function handleSort(nextKey: SortKey): void {
    if (nextKey === sortKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(nextKey)
    setDirection(nextKey === 'tool_name' ? 'asc' : 'desc')
  }

  if (tools.length === 0) {
    return <EmptyState message="No tool call data yet" />
  }

  return (
    <>
      {summary && (
        <div className="mb-3 flex items-center gap-4 font-mono text-muted-foreground text-xs">
          <span>
            <span className="text-foreground">{summary.toolCount}</span> tools
          </span>
          <span>
            <span className="text-foreground">
              {summary.totalCalls.toLocaleString()}
            </span>{' '}
            calls
          </span>
          <span
            className={mergeClassNames(errorRateTone(summary.overallErrorRate))}
          >
            {(summary.overallErrorRate * 100).toFixed(1)}% err
          </span>
        </div>
      )}
      <div className="-mx-2 min-h-0 flex-1 overflow-auto px-2">
        <table className="w-full caption-bottom border-separate border-spacing-0 text-xs tabular-nums">
          <thead>
            <tr>
              <SortHeader
                label="Tool"
                sortKey="tool_name"
                currentKey={sortKey}
                direction={direction}
                align="left"
                onClick={handleSort}
              />
              <SortHeader
                label="p50"
                sortKey="p50_ms"
                currentKey={sortKey}
                direction={direction}
                onClick={handleSort}
              />
              <SortHeader
                label="p95"
                sortKey="p95_ms"
                currentKey={sortKey}
                direction={direction}
                onClick={handleSort}
              />
              <SortHeader
                label="max"
                sortKey="max_ms"
                currentKey={sortKey}
                direction={direction}
                onClick={handleSort}
              />
              <SortHeader
                label="err%"
                sortKey="error_rate"
                currentKey={sortKey}
                direction={direction}
                onClick={handleSort}
              />
              <SortHeader
                label="N"
                sortKey="call_count"
                currentKey={sortKey}
                direction={direction}
                onClick={handleSort}
              />
            </tr>
          </thead>
          <tbody>
            {sortedTools.map((tool, toolIndex) => {
              const { display, full } = cleanToolName(tool.tool_name)
              const zebra = toolIndex % 2 === 1
              const usagePct = Math.max(
                3,
                Math.round((tool.call_count / maxCalls) * 100),
              )
              return (
                <tr
                  key={tool.tool_name}
                  className={mergeClassNames(
                    'transition-colors hover:bg-muted/40',
                    zebra && 'bg-background/40',
                  )}
                >
                  <td
                    className="max-w-0 truncate pr-4 font-mono text-muted-foreground"
                    title={full}
                  >
                    {display}
                  </td>
                  <td className="whitespace-nowrap py-1 pl-3 text-right font-mono text-foreground">
                    {fmtDuration(tool.p50_ms)}
                  </td>
                  <td
                    className={mergeClassNames(
                      'whitespace-nowrap py-1 pl-3 text-right font-mono',
                      latencyTone(tool.p95_ms),
                    )}
                  >
                    {fmtDuration(tool.p95_ms)}
                  </td>
                  <td className="whitespace-nowrap py-1 pl-3 text-right font-mono text-muted-foreground">
                    {fmtDuration(tool.max_ms)}
                  </td>
                  <td
                    className={mergeClassNames(
                      'whitespace-nowrap py-1 pl-3 text-right font-mono',
                      errorRateTone(tool.error_rate),
                    )}
                  >
                    {(tool.error_rate * 100).toFixed(
                      tool.error_rate > 0 && tool.error_rate < 0.1 ? 1 : 0,
                    )}
                    %
                  </td>
                  <td className="whitespace-nowrap py-1 pl-4 text-right font-mono text-muted-foreground">
                    <div className="flex items-center justify-end gap-2">
                      <div className="h-1 w-16 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary/60"
                          style={{ width: `${usagePct}%` }}
                        />
                      </div>
                      <span className="w-10 text-right text-foreground">
                        {tool.call_count}
                      </span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

/**
 * Sortable table of p50/p95/max latency and error rates per tool
 * call. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome (title + slowest-p95 subtitle), {@link MagpieQueryCard}
 * owns lifecycle. The summary stat row + table render in the body.
 */
export function ToolLatencyCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Active range from page context (uniform card-library signature,
  // #338 Slice 1) — the card always renders inside a <PageProvider>.
  // Narrowed through toStandardRange because the tool-latency query is a
  // TokensQuery, whose range enum excludes 'all'.
  const { range } = usePageContext()
  const query = useToolLatency({ range: toStandardRange(range) })
  const { data } = query

  // Pre-compute the "slowest p95" subtitle so chrome shows the
  // single most-actionable signal without competing with the
  // summary stats inside the body. `null` until data has landed.
  const tools = data?.tools ?? []
  const slowest =
    tools.length > 0
      ? [...tools].sort(
          (first, second) => (second.p95_ms ?? 0) - (first.p95_ms ?? 0),
        )[0]
      : null
  const subtitle =
    slowest != null
      ? `slowest p95: ${cleanToolName(slowest.tool_name).display} · ${fmtDuration(slowest.p95_ms)}`
      : undefined

  return (
    <MagpieCard
      id={id}
      title="Tool Latency"
      subtitle={subtitle}
      defaultColSpan={9}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="tool latency">
        {(loaded: ToolLatencyResponse): React.ReactElement => (
          <ToolLatencyBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
