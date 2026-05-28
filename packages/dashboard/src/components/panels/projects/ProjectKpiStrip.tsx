import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectDetail } from '@/hooks/useQueries'
import { fmtCost, fmtDuration, fmtTokens, relTime } from '@/lib/format'
import { effectiveTokensTone, latencyTone } from '@/lib/tone'

/**
 * Count-based tone for the error tile — a raw count, not a rate, so it has
 * its own tiny ladder rather than reusing `errorRateTone`.
 */
function errorCountTone(count: number): string {
  if (count >= 10) return 'text-status-red'
  if (count >= 1) return 'text-status-amber'
  return 'text-muted-foreground'
}

/**
 * One labelled metric box in the KPI strip (a kicker label over a value).
 * The optional `tone` lets the caller color the value via one of the
 * tone helpers so good/bad numbers read at a glance.
 */
function StatTile({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: string
}): React.ReactElement {
  return (
    <div className="rounded-card border border-border bg-muted/30 px-3 py-2">
      <span className="kicker">{label}</span>
      <p
        className={cn(
          'mt-0.5 font-bold font-mono text-lg tabular-nums leading-none',
          tone ?? 'text-foreground',
        )}
      >
        {value}
      </p>
    </div>
  )
}

/**
 * Project overview card: a hero effective-token count with supporting
 * stat tiles (sessions, cost, errors, p95 tool latency). Replaces the old
 * flat five-tile strip with the headline pattern used across the dashboard.
 */
export function ProjectKpiStrip({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement | null {
  const { data, isLoading } = useProjectDetail(hash, range)

  if (isLoading) return <SkeletonCard />
  if (!data) return null

  const hasCost = data.cost_usd > 0

  return (
    <Card className="flex flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Project overview</CardTitle>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {data.session_count} session
              {data.session_count === 1 ? '' : 's'} · last active{' '}
              {relTime(data.last_active_at)}
            </p>
          </div>
          <div className="text-right">
            <p
              className={cn(
                'font-bold font-mono text-3xl tabular-nums leading-none',
                effectiveTokensTone(data.effective_tokens),
              )}
            >
              {fmtTokens(data.effective_tokens)}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              effective tokens
            </p>
          </div>
        </div>
      </CardHeader>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Sessions" value={String(data.session_count)} />
        <StatTile
          label="Cost"
          value={hasCost ? fmtCost(data.cost_usd) : '—'}
          tone={hasCost ? 'text-foreground' : 'text-muted-foreground'}
        />
        <StatTile
          label="Errors"
          value={String(data.error_count)}
          tone={errorCountTone(data.error_count)}
        />
        <StatTile
          label="P95 Tool"
          value={fmtDuration(data.p95_tool_ms)}
          tone={latencyTone(data.p95_tool_ms)}
        />
      </div>
    </Card>
  )
}
