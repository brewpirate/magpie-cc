import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectCache } from '@/hooks/useQueries'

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
        <ResponsiveContainer width="100%" height={60}>
          <LineChart data={daily}>
            <XAxis dataKey="date" hide />
            <ReTooltip
              contentStyle={{
                background: '#12121a',
                border: '1px solid #2a2a3d',
                borderRadius: 8,
                fontSize: 11,
              }}
              formatter={(value) => [
                `${((value as number) * 100).toFixed(1)}%`,
                'hit rate',
              ]}
            />
            <Line
              type="monotone"
              dataKey="hit_rate"
              stroke="#7c3aed"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
