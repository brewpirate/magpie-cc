import { Skeleton } from '@/components/ui/Skeleton'
import { Tile } from '@/components/ui/Tile'
import { useSummary } from '@/hooks/useQueries'

function fmtNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

export function KpiRow() {
  const { data, isLoading } = useSummary()
  if (isLoading)
    return (
      <div className="mb-6 grid grid-cols-4 gap-4">
        {(['sessions', 'tokens', 'tools', 'errors'] as const).map((id) => (
          <Skeleton key={id} className="h-20" />
        ))}
      </div>
    )
  if (!data) return null
  return (
    <div className="mb-6 grid grid-cols-4 gap-4">
      <Tile label="sessions today" value={fmtNum(data.today_sessions)} />
      <Tile label="tokens today" value={fmtNum(data.today_tokens)} />
      <Tile label="tool calls" value={fmtNum(data.today_tools)} />
      <Tile
        label="errors"
        value={fmtNum(data.today_errors)}
        primary={data.today_errors > 0}
      />
    </div>
  )
}
