import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useTokensByProject } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

function fmtToks(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

function fmtCost(n: number | null): string {
  if (n == null) return '—'
  if (n >= 100) return `$${n.toFixed(0)}`
  return `$${n.toFixed(2)}`
}

function shortCwd(c: string): string {
  return c.replace(/^\/(?:home|Users)\/[^/]+/, '~')
}

export function TokensByProject({
  query,
  onSelectCwd,
}: {
  query: TokensQuery
  onSelectCwd: (cwd: string) => void
}) {
  const { data, isLoading, isError, error } = useTokensByProject(query)
  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error={error} label="by project" />
  if (!data || data.projects.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>By project</CardTitle>
        </CardHeader>
        <p className="py-2 text-muted-foreground text-xs">No data</p>
      </Card>
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>By project</CardTitle>
        <CardDescription>
          Click a row to filter the page to that cwd. Top 10 by effective
          tokens; rest folded into "other".
        </CardDescription>
      </CardHeader>
      <div className="space-y-1">
        {data.projects.map((p) => {
          const isOther = p.cwd === 'other'
          return (
            <button
              type="button"
              key={p.cwd}
              onClick={() => !isOther && onSelectCwd(p.cwd)}
              disabled={isOther}
              className={`w-full text-left text-xs ${
                isOther
                  ? 'cursor-default opacity-60'
                  : 'cursor-pointer hover:bg-muted/50'
              } rounded px-2 py-1.5`}
            >
              <div className="mb-1 flex justify-between">
                <span className="truncate pr-2 font-mono text-foreground">
                  {isOther ? 'other' : shortCwd(p.cwd)}
                </span>
                <span className="shrink-0 font-mono text-muted-foreground">
                  {fmtToks(p.effective_tokens)} · {fmtCost(p.cost_usd)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-muted">
                <div
                  className={`h-full ${isOther ? 'bg-muted-foreground' : 'bg-primary'}`}
                  style={{ width: `${(p.share * 100).toFixed(1)}%` }}
                />
              </div>
            </button>
          )
        })}
      </div>
    </Card>
  )
}
