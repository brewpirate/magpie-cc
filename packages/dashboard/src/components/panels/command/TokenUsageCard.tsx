import { useState } from 'react'
import { Bar, BarChart, XAxis } from 'recharts'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/Chart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { TOKEN_CHART_CONFIG } from '@/lib/chartConfigs'
import { useTokenUsage } from '@/hooks/useQueries'

type Range = 'today' | '7d' | '30d'

function formatTokenCount(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(0)}K` : String(count)
}

export function TokenUsageCard() {
  const [range, setRange] = useState<Range>('7d')
  const { data, isLoading } = useTokenUsage(range)

  if (isLoading) return <SkeletonCard />

  const dayMap = new Map<
    string,
    { input: number; output: number; cacheRead: number; cacheCreate: number }
  >()
  for (const row of data?.daily ?? []) {
    const entry = dayMap.get(row.date) ?? {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheCreate: 0,
    }
    entry.input += row.input_tokens
    entry.output += row.output_tokens
    entry.cacheRead += row.cache_read_tokens
    entry.cacheCreate += row.cache_create_tokens
    dayMap.set(row.date, entry)
  }
  const chartData = [...dayMap.entries()].sort().map(([date, values]) => ({
    date: date.slice(5),
    input: values.input,
    output: values.output,
    cacheRead: values.cacheRead,
    cacheCreate: values.cacheCreate,
  }))

  const totals = data?.totals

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
          {(
            [
              ['Input', totals?.input_tokens],
              ['Output', totals?.output_tokens],
              ['Cache Read', totals?.cache_read_tokens],
              ['Cache Create', totals?.cache_create_tokens],
            ] as [string, number | undefined][]
          ).map(([label, value]) => (
            <div key={label} className="flex flex-col">
              <span className="text-muted-foreground text-xs">{label}</span>
              <span className="font-mono text-sm text-foreground">
                {formatTokenCount(value ?? 0)}
              </span>
            </div>
          ))}
        </div>
      </CardHeader>
      {chartData.length > 0 && (
        <div style={{ height: 120 }}>
          <ChartContainer config={TOKEN_CHART_CONFIG} className="h-full w-full">
            <BarChart data={chartData} barSize={8}>
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="input" stackId="a" fill="var(--color-input)" />
              <Bar dataKey="output" stackId="a" fill="var(--color-output)" />
              <Bar
                dataKey="cacheRead"
                stackId="a"
                fill="var(--color-cacheRead)"
              />
              <Bar
                dataKey="cacheCreate"
                stackId="a"
                fill="var(--color-cacheCreate)"
              />
            </BarChart>
          </ChartContainer>
        </div>
      )}
    </Card>
  )
}
