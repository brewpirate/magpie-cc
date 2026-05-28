import type React from 'react'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokenUsage } from '@/hooks/useQueries'
import { fmtK } from '@/lib/format'

/**
 * Builds the fixed 365-cell grid the heatmap renders, one cell per day for the
 * trailing year ending today. Fills gaps with zero so every day has a cell, and
 * normalises each day's count to a 0–1 `intensity` (square-rooted, so light days
 * stay visible against a few heavy outliers) that drives the cell's shade.
 */
function buildHeatmapData(
  daily: Array<{ date: string; total: number }>,
): Array<{ date: string; count: number; intensity: number }> {
  const byDate: Record<string, number> = {}
  for (const day of daily)
    byDate[day.date] = (byDate[day.date] ?? 0) + day.total
  const max = Math.max(1, ...Object.values(byDate))

  const today = new Date()
  const cells: Array<{ date: string; count: number; intensity: number }> = []
  for (let dayOffset = 364; dayOffset >= 0; dayOffset--) {
    const cellDate = new Date(today)
    cellDate.setDate(cellDate.getDate() - dayOffset)
    const date = cellDate.toISOString().slice(0, 10)
    const count = byDate[date] ?? 0
    cells.push({ date, count, intensity: Math.sqrt(count / max) })
  }
  return cells
}

/**
 * GitHub-style contribution heatmap showing token activity over the past year.
 */
export function HeatmapGrid(): React.ReactElement {
  const { data, isLoading } = useTokenUsage('30d')

  if (isLoading) return <SkeletonCard />

  const daily = (data?.daily ?? []).map((day) => ({
    date: day.date,
    total: day.input_tokens + day.output_tokens,
  }))
  const cells = buildHeatmapData(daily)

  const weeks: Array<typeof cells> = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Token Activity (Past Year)</CardTitle>
      </CardHeader>
      <div className="overflow-x-auto pb-1">
        <div className="flex min-w-max gap-0.5">
          {weeks.map((week) => (
            <div key={week[0]?.date ?? ''} className="flex flex-col gap-0.5">
              {week.map((cell) => (
                <div
                  key={cell.date}
                  title={`${cell.date}: ${fmtK(cell.count)} tokens`}
                  className="h-3 w-3 rounded-sm transition-colors"
                  style={{
                    backgroundColor:
                      cell.intensity > 0
                        ? `rgba(77,124,255,${0.15 + cell.intensity * 0.85})`
                        : '#1a1a27',
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </Card>
  )
}
