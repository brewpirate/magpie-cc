import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useDecisionLatency } from '@/hooks/useQueries'
import type { DecisionLatencyResponse } from '@/lib/api'

/**
 * Renders a latency in minutes as a compact human duration ('<1m', '12m',
 * '2h 5m'), with a dash for missing data, so decision-latency stats read at a
 * glance without exposing raw minute counts.
 */
function fmtMin(min: number | null): string {
  if (min == null) return '—'
  if (min < 1) return '<1m'
  if (min < 60) return `${Math.round(min)}m`
  const hours = Math.floor(min / 60)
  const minutes = Math.round(min % 60)
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
}

/** Body of the loaded card: p50/p95/max strip + per-bucket histogram. */
function DecisionLatencyBody({
  data,
}: {
  data: DecisionLatencyResponse
}): React.ReactElement {
  if (data.low_sample) {
    return (
      <EmptyState
        message="Insufficient data"
        detail="Need at least 5 answered decisions."
      />
    )
  }
  const histMax = Math.max(...data.histogram.map((bucket) => bucket.count), 1)
  return (
    <>
      <div className="mb-3 flex gap-6">
        <div>
          <span className="kicker">p50</span>
          <p className="font-bold font-mono text-2xl text-foreground">
            {fmtMin(data.p50_min)}
          </p>
        </div>
        <div>
          <span className="kicker">p95</span>
          <p className="font-bold font-mono text-2xl text-muted-foreground">
            {fmtMin(data.p95_min)}
          </p>
        </div>
        <div>
          <span className="kicker">max</span>
          <p className="font-bold font-mono text-2xl text-muted-foreground">
            {fmtMin(data.max_min)}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        {data.histogram
          .filter((bucket) => bucket.count > 0)
          .map((bucket) => (
            <div
              key={bucket.bucket}
              className="flex items-center gap-2 text-xs"
            >
              <span className="w-14 shrink-0 font-mono text-muted-foreground">
                {bucket.bucket}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${Math.round((bucket.count / histMax) * 100)}%`,
                  }}
                />
              </div>
              <span className="w-6 shrink-0 text-right font-mono text-muted-foreground">
                {bucket.count}
              </span>
            </div>
          ))}
      </div>
    </>
  )
}

/**
 * Tasks-page card: p50/p95/max latency for human responses to decisions,
 * with a histogram. Requires at least 5 answered decisions to display
 * meaningful data. Composes the Magpie card system: {@link MagpieCard}
 * owns chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function DecisionLatencyCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const query = useDecisionLatency('30d')
  const { data } = query

  // Past-SLA count sits in the chrome's actions slot so an operator
  // sees the alarm signal at a glance without scrolling into the body.
  const actions =
    data && !data.low_sample && data.pending_past_p95 > 0 ? (
      <span className="font-mono text-status-amber text-xs">
        {data.pending_past_p95} past SLA
      </span>
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Decision Latency"
      actions={actions}
      defaultColSpan={3}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="decision latency">
        {(loaded: DecisionLatencyResponse): React.ReactElement => (
          <DecisionLatencyBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
