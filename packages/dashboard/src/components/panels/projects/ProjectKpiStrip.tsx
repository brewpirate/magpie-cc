import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjectDetail } from '@/hooks/useQueries'

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="font-mono font-semibold text-sm text-foreground">
        {value}
      </span>
    </div>
  )
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
  return String(n)
}

function fmtCost(n: number): string {
  if (n >= 1) return `$${n.toFixed(2)}`
  return `$${n.toFixed(4)}`
}

function fmtMs(ms: number | null): string {
  if (ms === null) return '—'
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.round(ms)}ms`
}

/**
 * Five KPI tiles showing aggregate stats for a single project over the
 * selected range. Uses the project detail endpoint which includes p95 tool
 * latency derived from tool_calls for sessions in this project.
 */
export function ProjectKpiStrip({
  hash,
  range,
}: {
  hash: string
  range: string
}) {
  const { data, isLoading } = useProjectDetail(hash, range)

  if (isLoading) return <SkeletonCard />
  if (!data) return null

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <Tile label="Sessions" value={String(data.session_count)} />
      <Tile label="Tokens" value={fmtTokens(data.effective_tokens)} />
      <Tile label="Cost" value={fmtCost(data.cost_usd)} />
      <Tile label="Errors" value={String(data.error_count)} />
      <Tile label="P95 Tool" value={fmtMs(data.p95_tool_ms)} />
    </div>
  )
}
