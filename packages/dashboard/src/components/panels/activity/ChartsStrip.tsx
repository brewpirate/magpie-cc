import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useSessionOutcomes } from '@/hooks/useQueries'

/**
 * Stacked bar chart showing session outcome trends with totals summary for the selected range.
 */
export function ChartsStrip({
  range,
}: {
  range: 'today' | '24h' | '7d' | '30d'
}) {
  const { data, isLoading } = useSessionOutcomes(range)

  if (isLoading) return <SkeletonCard />

  const daily = data?.daily ?? []
  const totals = daily.reduce(
    (a, d) => ({
      ok: a.ok + d.ok,
      errored: a.errored + d.errored,
      truncated: a.truncated + d.truncated,
      rate_limited: a.rate_limited + d.rate_limited,
      unfinished: a.unfinished + d.unfinished,
    }),
    { ok: 0, errored: 0, truncated: 0, rate_limited: 0, unfinished: 0 },
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Session Outcomes</CardTitle>
        <div className="mt-2 flex flex-wrap gap-4">
          {[
            ['ok', totals.ok, '#10b981'],
            ['truncated', totals.truncated, '#f97316'],
            ['rate-limited', totals.rate_limited, '#f59e0b'],
            ['errored', totals.errored, '#ef4444'],
          ].map(([l, v, c]) => (
            <div key={l as string} className="flex flex-col">
              <span className="text-muted-foreground text-xs">{l}</span>
              <span
                className="font-bold font-mono text-sm"
                style={{ color: c as string }}
              >
                {v as number}
              </span>
            </div>
          ))}
        </div>
      </CardHeader>
      {daily.length > 0 && (
        <ResponsiveContainer width="100%" height={100}>
          <BarChart data={daily} barSize={8}>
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
            />
            <Bar dataKey="ok" stackId="a" fill="#10b981" />
            <Bar dataKey="unfinished" stackId="a" fill="#8888a0" />
            <Bar dataKey="truncated" stackId="a" fill="#f97316" />
            <Bar dataKey="rate_limited" stackId="a" fill="#f59e0b" />
            <Bar dataKey="errored" stackId="a" fill="#ef4444" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
