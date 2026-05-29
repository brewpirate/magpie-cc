import type React from 'react'
import {
  Area,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectTokenTrend } from '@/hooks/useQueries'
import { fmtTokens, formatShortDate } from '@/lib/format'
import type { ProjectTokenTrendResponse } from '@/lib/schemas'
import { effectiveTokensTone } from '@/lib/tone'

/** One day plotted on the token-trend chart: session count plus the average and peak per-session token totals for that day. */
interface TrendDay {
  day: string
  session_count: number
  avg_tokens: number
  max_tokens: number
}

/**
 * Custom Recharts hover tooltip for the token-trend chart: shows the
 * hovered day's date, session count, and average/peak token figures.
 * Returns null when Recharts has no active point.
 */
function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ payload?: TrendDay; dataKey?: string }>
  label?: string
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <ChartTooltip>
      <p className="mb-1 font-mono text-[10px] text-muted-foreground">
        {label ? formatShortDate(label) : ''}
      </p>
      <div className="space-y-0.5 font-mono text-[10px]">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">avg</span>
          <span className="text-foreground">{fmtTokens(row.avg_tokens)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">peak</span>
          <span className="text-foreground">{fmtTokens(row.max_tokens)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">sessions</span>
          <span className="text-foreground">{row.session_count}</span>
        </div>
      </div>
    </ChartTooltip>
  )
}

/**
 * Headline avg-tokens-per-session block rendered in MagpieCard's
 * actions slot, tone-coded against the per-session average so the
 * chrome carries the context-bloat signal.
 */
function AvgTokensActions({
  avgTokens,
}: {
  avgTokens: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={cn(
          'font-bold font-mono text-3xl tabular-nums leading-none',
          effectiveTokensTone(avgTokens),
        )}
      >
        {fmtTokens(avgTokens)}
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        avg / session
      </p>
    </div>
  )
}

/** Body of the loaded card: daily area + dashed-peak line chart. */
function ProjectTokenTrendBody({
  data,
}: {
  data: ProjectTokenTrendResponse
}): React.ReactElement {
  const daily = (data.daily ?? []) as TrendDay[]
  if (daily.length === 0) {
    return <EmptyState message="No session token data in this range" />
  }
  return (
    <div className="min-h-[100px] flex-1">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={daily}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
        >
          <defs>
            <linearGradient id="project-trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.45} />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="day"
            tickFormatter={formatShortDate}
            tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tickFormatter={fmtTokens}
            tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
            axisLine={false}
            tickLine={false}
            width={40}
          />
          <Tooltip
            cursor={{
              stroke: 'var(--muted-foreground)',
              strokeOpacity: 0.3,
            }}
            content={<CustomTooltip />}
          />
          <Area
            type="monotone"
            dataKey="avg_tokens"
            fill="url(#project-trend-fill)"
            stroke="var(--primary)"
            strokeWidth={1.75}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="max_tokens"
            stroke="var(--color-status-orange)"
            strokeWidth={1}
            strokeDasharray="3 3"
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

/**
 * Projects-page panel charting daily average effective tokens per
 * session — surfaces context-bloat trends. Gradient area for the
 * average, dashed line for the daily peak so outlier sessions stay
 * visible without dominating the y-scale. Composes the Magpie card
 * system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function ProjectTokenTrendCard(
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
  const query = useProjectTokenTrend(hash, range)
  const { data } = query
  const overall = data?.overall

  const subtitle = overall
    ? `peak ${fmtTokens(overall.max_tokens)} · per-session`
    : undefined
  const actions = overall ? (
    <AvgTokensActions avgTokens={overall.avg_tokens} />
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Token Trend"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={1}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="token trend" />
        )}
      >
        {(loaded: ProjectTokenTrendResponse): React.ReactElement => (
          <ProjectTokenTrendBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
