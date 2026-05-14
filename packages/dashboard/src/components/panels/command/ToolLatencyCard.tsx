import { ChevronDown, ChevronUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useToolLatency } from '@/hooks/useQueries'
import type { ToolLatency } from '@/lib/schemas'

type Range = 'today' | '24h' | '7d' | '30d'

type SortKey =
  | 'tool_name'
  | 'p50_ms'
  | 'p95_ms'
  | 'max_ms'
  | 'error_rate'
  | 'call_count'
type SortDirection = 'asc' | 'desc'

const MS_PER_SECOND = 1000
const MS_PER_MINUTE = 60 * MS_PER_SECOND

function formatLatency(ms: number | null): string {
  if (ms == null) return '—'
  if (ms < MS_PER_SECOND) return `${ms}ms`
  if (ms < MS_PER_MINUTE) return `${(ms / MS_PER_SECOND).toFixed(1)}s`
  const minutes = Math.floor(ms / MS_PER_MINUTE)
  const seconds = Math.round((ms % MS_PER_MINUTE) / MS_PER_SECOND)
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`
}

function latencyTone(ms: number | null): string {
  if (ms == null) return 'text-muted-foreground'
  if (ms >= 30_000) return 'text-status-red'
  if (ms >= 5_000) return 'text-status-amber'
  if (ms < 500) return 'text-status-green'
  return 'text-foreground'
}

function errorTone(rate: number): string {
  if (rate >= 0.05) return 'text-status-red'
  if (rate >= 0.01) return 'text-status-amber'
  return 'text-muted-foreground'
}

function cleanToolName(name: string): { display: string; full: string } {
  const full = name
  if (!name.startsWith('mcp__')) return { display: name, full }
  const parts = name.slice('mcp__'.length).split('__')
  if (parts.length < 2) return { display: name, full }
  const [server, ...toolParts] = parts
  return { display: `mcp/${server}/${toolParts.join('__')}`, full }
}

interface SortHeaderProps {
  label: string
  sortKey: SortKey
  currentKey: SortKey
  direction: SortDirection
  align?: 'left' | 'right'
  onClick: (key: SortKey) => void
}

function SortHeader({
  label,
  sortKey,
  currentKey,
  direction,
  align = 'right',
  onClick,
}: SortHeaderProps) {
  const isActive = currentKey === sortKey
  const Icon = direction === 'asc' ? ChevronUp : ChevronDown
  return (
    <th
      className={cn(
        'sticky top-0 z-10 whitespace-nowrap bg-card pb-2 font-mono font-medium text-muted-foreground text-xs uppercase tracking-wider',
        align === 'right' ? 'pl-3 text-right' : 'w-full text-left',
      )}
    >
      <button
        type="button"
        onClick={() => onClick(sortKey)}
        className={cn(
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
 * Sortable table of p50/p95/max latency and error rates per tool call.
 * Includes a usage bar, latency colour-tones, and a summary header.
 */
export function ToolLatencyCard({
  range,
  className,
}: {
  range: Range
  className?: string
}) {
  const { data, isLoading } = useToolLatency({ range })
  const [sortKey, setSortKey] = useState<SortKey>('p95_ms')
  const [direction, setDirection] = useState<SortDirection>('desc')

  const tools = useMemo<ToolLatency[]>(() => data?.tools ?? [], [data])

  const sortedTools = useMemo(() => {
    const copy = [...tools]
    copy.sort((a, b) => {
      const aValue = a[sortKey]
      const bValue = b[sortKey]
      if (aValue == null && bValue == null) return 0
      if (aValue == null) return 1
      if (bValue == null) return -1
      if (typeof aValue === 'string' && typeof bValue === 'string') {
        return direction === 'asc'
          ? aValue.localeCompare(bValue)
          : bValue.localeCompare(aValue)
      }
      return direction === 'asc'
        ? Number(aValue) - Number(bValue)
        : Number(bValue) - Number(aValue)
    })
    return copy
  }, [tools, sortKey, direction])

  const maxCalls = useMemo(
    () => tools.reduce((max, t) => Math.max(max, t.call_count), 1),
    [tools],
  )

  const summary = useMemo(() => {
    if (tools.length === 0) return null
    const totalCalls = tools.reduce((sum, t) => sum + t.call_count, 0)
    const errorWeighted = tools.reduce(
      (sum, t) => sum + t.error_rate * t.call_count,
      0,
    )
    const overallErrorRate = totalCalls > 0 ? errorWeighted / totalCalls : 0
    const slowest = [...tools].sort(
      (a, b) => (b.p95_ms ?? 0) - (a.p95_ms ?? 0),
    )[0]
    return {
      toolCount: tools.length,
      totalCalls,
      overallErrorRate,
      slowest,
    }
  }, [tools])

  function handleSort(nextKey: SortKey) {
    if (nextKey === sortKey) {
      setDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(nextKey)
    setDirection(nextKey === 'tool_name' ? 'asc' : 'desc')
  }

  if (isLoading) return <SkeletonCard />

  return (
    <Card className={cn('flex h-full flex-col', className)}>
      <CardHeader className="mb-3">
        <div className="flex items-baseline justify-between gap-3">
          <CardTitle>Tool Latency</CardTitle>
          {summary && (
            <div className="flex items-center gap-4 font-mono text-[10px] text-muted-foreground">
              <span>
                <span className="text-foreground">{summary.toolCount}</span>{' '}
                tools
              </span>
              <span>
                <span className="text-foreground">
                  {summary.totalCalls.toLocaleString()}
                </span>{' '}
                calls
              </span>
              <span
                className={cn(
                  'transition-colors',
                  errorTone(summary.overallErrorRate),
                )}
              >
                {(summary.overallErrorRate * 100).toFixed(1)}% err
              </span>
            </div>
          )}
        </div>
        {summary?.slowest && (
          <p className="font-mono text-[10px] text-muted-foreground">
            slowest p95:{' '}
            <span className="text-foreground">
              {cleanToolName(summary.slowest.tool_name).display}
            </span>{' '}
            ·{' '}
            <span className={latencyTone(summary.slowest.p95_ms)}>
              {formatLatency(summary.slowest.p95_ms)}
            </span>
          </p>
        )}
      </CardHeader>

      {tools.length === 0 ? (
        <EmptyState message="No tool call data yet" />
      ) : (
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
              {sortedTools.map((tool, index) => {
                const { display, full } = cleanToolName(tool.tool_name)
                const zebra = index % 2 === 1
                const usagePct = Math.max(
                  3,
                  Math.round((tool.call_count / maxCalls) * 100),
                )
                return (
                  <tr
                    key={tool.tool_name}
                    className={cn(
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
                      {formatLatency(tool.p50_ms)}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap py-1 pl-3 text-right font-mono',
                        latencyTone(tool.p95_ms),
                      )}
                    >
                      {formatLatency(tool.p95_ms)}
                    </td>
                    <td className="whitespace-nowrap py-1 pl-3 text-right font-mono text-muted-foreground">
                      {formatLatency(tool.max_ms)}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap py-1 pl-3 text-right font-mono',
                        errorTone(tool.error_rate),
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
      )}
    </Card>
  )
}
