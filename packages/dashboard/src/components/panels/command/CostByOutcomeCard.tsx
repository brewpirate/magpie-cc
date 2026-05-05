import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useCostByOutcome } from '@/hooks/useQueries'

type Range = 'today' | '24h' | '7d' | '30d'

/**
 * Stacked bar chart and legend showing cost (USD) broken down by session outcome.
 */
export function CostByOutcomeCard({ range }: { range: Range }) {
  const { data, isLoading } = useCostByOutcome(range)
  if (isLoading) return <SkeletonCard />
  const daily = data?.daily ?? []
  const COLORS: Record<string, string> = {
    ok: '#10b981',
    unfinished: '#8888a0',
    truncated: '#f97316',
    rate_limited: '#f59e0b',
    errored: '#ef4444',
  }
  const totalCost = data?.by_outcome.reduce((s, b) => s + b.total_cost, 0) ?? 0
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Cost by Outcome</CardTitle>
      </CardHeader>
      {daily.length === 0 ? (
        <EmptyState
          message="No cost data"
          detail="Sessions with cost_usd needed."
        />
      ) : (
        <>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={daily} barSize={10}>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: '#5a5a70' }}
                axisLine={false}
                tickLine={false}
              />
              <ReTooltip
                contentStyle={{
                  background: '#12121a',
                  border: '1px solid #2a2a3d',
                  borderRadius: 8,
                  fontSize: 11,
                }}
                formatter={(v, name) => [
                  `$${(typeof v === 'number' ? v : 0).toFixed(4)}`,
                  name,
                ]}
              />
              <Bar dataKey="ok" stackId="a" fill={COLORS.ok} />
              <Bar dataKey="unfinished" stackId="a" fill={COLORS.unfinished} />
              <Bar dataKey="truncated" stackId="a" fill={COLORS.truncated} />
              <Bar
                dataKey="rate_limited"
                stackId="a"
                fill={COLORS.rate_limited}
              />
              <Bar dataKey="errored" stackId="a" fill={COLORS.errored} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 space-y-1">
            {(data?.by_outcome ?? [])
              .filter((b) => b.total_cost > 0)
              .sort((a, b) => b.total_cost - a.total_cost)
              .map((b) => (
                <div
                  key={b.outcome}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-sm"
                      style={{ background: COLORS[b.outcome] ?? '#888' }}
                    />
                    <span className="font-mono text-muted-foreground">
                      {b.outcome}
                    </span>
                    <span className="text-muted-foreground">
                      ({b.session_count})
                    </span>
                  </span>
                  <span className="font-mono text-foreground">
                    ${b.total_cost.toFixed(3)}
                  </span>
                </div>
              ))}
            <div className="mt-1 flex justify-between border-border border-t pt-1 font-mono text-xs">
              <span className="text-muted-foreground">total</span>
              <span className="text-foreground">${totalCost.toFixed(3)}</span>
            </div>
          </div>
        </>
      )}
    </Card>
  )
}
