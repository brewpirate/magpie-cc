import { Line, LineChart } from 'recharts'
import { ChartContainer } from '@/components/ui/Chart'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useCacheEfficiency, useCacheRegression } from '@/hooks/useQueries'
import type { ChartConfig } from '@/components/ui/Chart'

type Range = 'today' | '24h' | '7d' | '30d'

const CHART_CONFIG = {
  hit_rate: { label: 'Hit rate', color: 'var(--primary)' },
} satisfies ChartConfig

/**
 * Displays cache hit rate percentage with a sparkline and regression detection.
 */
export function CacheEfficiencyCard({ range }: { range: Range }) {
  const { data, isLoading } = useCacheEfficiency(range)
  const { data: regData } = useCacheRegression()
  if (isLoading) return <SkeletonCard />
  const pct = data ? Math.round(data.hit_rate * 100) : 0
  const regColorMap: Record<string, string> = {
    alert: 'text-status-red',
    warn: 'text-status-amber',
  }
  const regColor = regColorMap[regData?.severity ?? ''] ?? 'text-status-green'
  const regLabel =
    regData && regData.severity !== 'ok'
      ? `▼ ${Math.abs(regData.delta_pct).toFixed(1)}pp${regData.regression_start_date ? ` since ${regData.regression_start_date}` : ''}`
      : null
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Cache Efficiency</CardTitle>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {data?.low_sample && <Badge color="amber">low sample</Badge>}
          {regData && !regData.low_sample && (
            <span className={`font-mono text-xs ${regColor}`}>
              {regLabel ?? '✓ stable'}
            </span>
          )}
        </div>
      </CardHeader>
      <div className="font-bold font-mono text-5xl text-foreground">
        {pct}
        <span className="text-muted-foreground text-xl">%</span>
      </div>
      <p className="mt-1 text-muted-foreground text-xs">target: 70%+</p>
      {data && data.daily.length > 0 && (
        <div style={{ height: 60 }} className="mt-3">
          <ChartContainer config={CHART_CONFIG} className="h-full w-full">
            <LineChart data={data.daily}>
              <Line
                dataKey="hit_rate"
                stroke="var(--color-hit_rate)"
                dot={false}
                strokeWidth={2}
              />
            </LineChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
