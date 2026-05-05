import { useState } from 'react'
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip as ReTooltip,
  XAxis,
} from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokenUsage } from '@/hooks/useQueries'

type Range = 'today' | '7d' | '30d'

function fmtK(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(0)}K` : String(n)
}

export function TokenUsageCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useTokenUsage(range)

  if (isLoading) return <SkeletonCard />

  // Aggregate daily rows by date
  const dayMap = new Map<
    string,
    { input: number; output: number; cacheRead: number; cacheCreate: number }
  >()
  for (const row of data?.daily ?? []) {
    const e = dayMap.get(row.date) ?? {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheCreate: 0,
    }
    e.input += row.input_tokens
    e.output += row.output_tokens
    e.cacheRead += row.cache_read_tokens
    e.cacheCreate += row.cache_create_tokens
    dayMap.set(row.date, e)
  }
  const chartData = [...dayMap.entries()].sort().map(([d, v]) => ({
    date: d.slice(5),
    input: v.input,
    output: v.output,
    cacheRead: v.cacheRead,
    cacheCreate: v.cacheCreate,
  }))

  const tot = data?.totals

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Token Usage</CardTitle>
          <div className="flex gap-1">
            {(['today', '7d', '30d'] as Range[]).map((r) => (
              <button
                type="button"
                key={r}
                onClick={() => setRange(r)}
                className={`rounded px-2 py-1 font-mono text-xs transition-colors ${range === r ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-muted-foreground'}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 flex gap-4">
          {[
            ['Input', tot?.input_tokens],
            ['Output', tot?.output_tokens],
            ['Cache Read', tot?.cache_read_tokens],
            ['Cache Create', tot?.cache_create_tokens],
          ].map(([l, v]) => (
            <div key={l as string} className="flex flex-col">
              <span className="text-muted-foreground text-xs">{l}</span>
              <span className="font-mono text-sm text-foreground">
                {fmtK((v as number) ?? 0)}
              </span>
            </div>
          ))}
        </div>
      </CardHeader>
      {chartData.length > 0 && (
        <ResponsiveContainer width="100%" height={120}>
          <BarChart data={chartData} barSize={8}>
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
            <Bar dataKey="input" stackId="a" fill="#4d7cff" />
            <Bar dataKey="output" stackId="a" fill="#8b5cf6" />
            <Bar dataKey="cacheRead" stackId="a" fill="#06b6d4" />
            <Bar dataKey="cacheCreate" stackId="a" fill="#10b981" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </Card>
  )
}
