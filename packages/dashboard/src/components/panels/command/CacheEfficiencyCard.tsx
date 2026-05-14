import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useCacheEfficiency, useCacheRegression } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

interface CacheDailyRow {
  date: string
  hit_rate: number
  billable_tokens: number
}

interface CacheResponse {
  hit_rate: number
  low_sample: boolean
  billable_tokens: number
  daily: CacheDailyRow[]
}

interface CacheRegressionResponse {
  today_rate: number
  trailing_median: number
  delta_pct: number
  regression_start_date: string | null
  severity: 'ok' | 'warn' | 'alert'
  low_sample: boolean
}

const TARGET_HIT_RATE = 0.7

function hitRateTone(rate: number): string {
  if (rate >= 0.9) return 'text-status-green'
  if (rate >= 0.7) return 'text-foreground'
  if (rate >= 0.5) return 'text-status-amber'
  return 'text-status-red'
}

const REGRESSION_TONE: Record<CacheRegressionResponse['severity'], string> = {
  ok: 'text-status-green',
  warn: 'text-status-amber',
  alert: 'text-status-red',
}

function formatBigInt(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`
  return value.toLocaleString()
}

function formatShortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`)
  return date.toLocaleDateString(undefined, { month: 'short', day: '2-digit' })
}

function SparkTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: CacheDailyRow }>
}) {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  return (
    <div className="rounded-md border border-border bg-popover px-2 py-1.5 text-xs shadow-md">
      <p className="font-mono text-[10px] text-muted-foreground">
        {formatShortDate(row.date)}
      </p>
      <div className="mt-1 flex items-baseline gap-2 font-mono">
        <span className={hitRateTone(row.hit_rate)}>
          {(row.hit_rate * 100).toFixed(1)}%
        </span>
        <span className="text-[10px] text-muted-foreground">
          {formatBigInt(row.billable_tokens)} tokens
        </span>
      </div>
    </div>
  )
}

export function CacheEfficiencyCard({ range }: { range: Range }) {
  const { data, isLoading } = useCacheEfficiency(range)
  const { data: regressionRaw } = useCacheRegression()
  if (isLoading) return <SkeletonCard />
  const cache = data as CacheResponse | undefined
  const regression = regressionRaw as CacheRegressionResponse | undefined
  if (!cache || cache.daily.length === 0) {
    return (
      <Card className="flex h-full flex-col">
        <CardHeader className="mb-3">
          <CardTitle>Cache Efficiency</CardTitle>
        </CardHeader>
        <EmptyState
          message="No cache data"
          detail="Need billable_tokens in this range."
        />
      </Card>
    )
  }
  const hitPct = Math.round(cache.hit_rate * 100)
  const billable = cache.billable_tokens
  const best = cache.daily.reduce((max, row) =>
    row.hit_rate > max.hit_rate ? row : max,
  )
  const worst = cache.daily.reduce((min, row) =>
    row.hit_rate < min.hit_rate ? row : min,
  )
  const showRegression =
    regression != null &&
    !regression.low_sample &&
    Number.isFinite(regression.delta_pct)
  const deltaPp = regression?.delta_pct ?? 0
  const deltaSign = deltaPp >= 0 ? '+' : ''
  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Cache Efficiency</CardTitle>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              {formatBigInt(billable)} billable tokens
              {cache.low_sample && (
                <span className="ml-1 text-status-amber">· low sample</span>
              )}
            </p>
          </div>
          <div className="text-right">
            <p
              className={cn(
                'font-bold font-mono text-3xl leading-none tabular-nums',
                hitRateTone(cache.hit_rate),
              )}
            >
              {hitPct}
              <span className="text-muted-foreground text-xl">%</span>
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
              hit rate
            </p>
          </div>
        </div>
      </CardHeader>

      <div className="min-h-[80px] flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={cache.daily}
            margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          >
            <defs>
              <linearGradient id="cache-fill" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--color-status-green)"
                  stopOpacity={0.4}
                />
                <stop
                  offset="100%"
                  stopColor="var(--color-status-green)"
                  stopOpacity={0}
                />
              </linearGradient>
            </defs>
            <ReferenceLine
              y={TARGET_HIT_RATE}
              stroke="var(--muted-foreground)"
              strokeDasharray="2 3"
              strokeOpacity={0.6}
            />
            <Tooltip
              cursor={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.3 }}
              content={<SparkTooltip />}
            />
            <Area
              type="monotone"
              dataKey="hit_rate"
              stroke="var(--color-status-green)"
              strokeWidth={1.75}
              fill="url(#cache-fill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[10px]">
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground uppercase tracking-wider">
            Best
          </span>
          <span className="text-foreground tabular-nums">
            {(best.hit_rate * 100).toFixed(1)}%
            <span className="ml-1 text-muted-foreground">
              {formatShortDate(best.date)}
            </span>
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-muted-foreground uppercase tracking-wider">
            Worst
          </span>
          <span className="text-foreground tabular-nums">
            {(worst.hit_rate * 100).toFixed(1)}%
            <span className="ml-1 text-muted-foreground">
              {formatShortDate(worst.date)}
            </span>
          </span>
        </div>
      </div>

      {showRegression && (
        <div className="mt-2 flex items-baseline justify-between border-border border-t pt-2 font-mono text-[10px]">
          <span className="text-muted-foreground uppercase tracking-wider">
            vs trailing median
          </span>
          <span
            className={cn(
              'tabular-nums',
              REGRESSION_TONE[regression.severity] ?? 'text-foreground',
            )}
          >
            {deltaSign}
            {deltaPp.toFixed(2)}pp
            {regression.regression_start_date && (
              <span className="ml-1 text-muted-foreground">
                since {formatShortDate(regression.regression_start_date)}
              </span>
            )}
          </span>
        </div>
      )}
    </Card>
  )
}
