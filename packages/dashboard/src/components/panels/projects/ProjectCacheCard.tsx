import { Line, LineChart, XAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import type { ChartConfig } from '@/components/ui/Chart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectCache } from '@/hooks/useQueries'

const CHART_CONFIG = {
  hit_rate: { label: 'Hit rate', color: 'var(--primary)' },
} satisfies ChartConfig

/** Daily cache hit-rate sparkline for a single project. */
export function ProjectCacheCard({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectCache(hash, range)

  if (isLoading) return <SkeletonCard />

  const daily = data?.daily ?? []
  const overallHitRate = data?.overall_hit_rate ?? 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cache Hit Rate</CardTitle>
        <p className="font-mono text-primary text-sm">
          {(overallHitRate * 100).toFixed(1)}%
        </p>
      </CardHeader>
      {daily.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground text-xs">
          No data
        </p>
      ) : (
        <div style={{ height: 60 }}>
          <ChartContainer config={CHART_CONFIG} className="h-full w-full">
            <LineChart data={daily}>
              <XAxis dataKey="date" hide />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value) => [
                      `${((value as number) * 100).toFixed(1)}%`,
                      'hit rate',
                    ]}
                  />
                }
              />
              <Line
                type="monotone"
                dataKey="hit_rate"
                stroke="var(--color-hit_rate)"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
