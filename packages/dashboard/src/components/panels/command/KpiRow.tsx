import type React from 'react'
import { Skeleton } from '@/components/ui/Skeleton'
import { Tile } from '@/components/ui/Tile'
import { useSummary } from '@/hooks/useQueries'
import { fmtK } from '@/lib/format'

/**
 * Top-of-command-page row of headline KPI {@link Tile}s — total
 * sessions, total tokens, total cost, etc. for the current day.
 * Returns `null` until `/api/summary` resolves so the page doesn't
 * flash empty tiles.
 */
export function KpiRow(): React.ReactElement | null {
  const { data, isLoading } = useSummary()
  if (isLoading)
    return (
      <div className="mb-6 grid grid-cols-4 gap-4">
        {(['sessions', 'tokens', 'tools', 'errors'] as const).map((kpiId) => (
          <Skeleton key={kpiId} className="h-20" />
        ))}
      </div>
    )
  if (!data) return null
  return (
    <div className="mb-6 grid grid-cols-4 gap-4">
      <Tile label="sessions today" value={fmtK(data.today_sessions)} />
      <Tile label="tokens today" value={fmtK(data.today_tokens)} />
      <Tile label="tool calls" value={fmtK(data.today_tools)} />
      <Tile
        label="errors"
        value={fmtK(data.today_errors)}
        danger={data.today_errors > 0}
      />
    </div>
  )
}
