import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useTokensByProject } from '@/hooks/useQueries'
import type { TokensByProjectRow, TokensQuery } from '@/lib/api'
import { fmtCost, fmtTokens, projectFolder, splitCwd } from '@/lib/format'

/** The fixed set of slice colors a project can be assigned; {@link hashColor} indexes into this so color assignment is deterministic per project rather than positional. */
const PROJECT_PALETTE = [
  'var(--primary)',
  'var(--color-status-green)',
  'var(--accent)',
  'var(--color-status-amber)',
  'var(--color-status-cyan)',
  'var(--color-status-orange)',
  'var(--secondary)',
  'var(--color-status-red)',
] as const

/** Deterministically maps a project seed to a stable {@link PROJECT_PALETTE} color, so the same project always renders the same slice color across reloads without persisting an assignment. */
function hashColor(seed: string): string {
  // FNV-1a 32-bit — much better distribution than the previous `* 31` hash,
  // which collided on the specific paths in our project list.
  let hash = 0x81_1c_9d_c5
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0
  }
  return PROJECT_PALETTE[hash % PROJECT_PALETTE.length]
}

/** Reduces a full CWD to just its final path segment before hashing, so two checkouts of the same project folder under different parents still hash to the same color. */
function colorSeed(cwd: string): string {
  const lastSlash = cwd.lastIndexOf('/')
  return lastSlash === -1 ? cwd : cwd.slice(lastSlash + 1)
}

/** How many raw tokens each effective token represents — the multiplier the cache buys for a project; null when there's no effective baseline to divide by. */
function cacheLeverage(raw: number, effective: number): number | null {
  if (effective === 0) return null
  return raw / effective
}

/** Hover card for a slice of the per-project token pie: names the project from its CWD and surfaces its tokens, cost and cache leverage so an operator can attribute spend to a specific repo/folder. */
function ProjectPieTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: TokensByProjectRow & { color: string } }>
}): React.ReactElement | null {
  if (!(active && payload) || payload.length === 0) return null
  const row = payload[0]?.payload
  if (!row) return null
  const { parent, name } = splitCwd(row.cwd)
  const leverage = cacheLeverage(row.tokens, row.effective_tokens)
  return (
    <ChartTooltip>
      <div className="mb-1 flex items-center gap-2">
        <span className="size-2 rounded-sm" style={{ background: row.color }} />
        <span className="font-mono text-foreground">
          <span className="text-muted-foreground">{parent}</span>
          {name}
        </span>
      </div>
      <div className="space-y-0.5 font-mono text-xs">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Share</span>
          <span className="text-foreground">
            {(row.share * 100).toFixed(1)}%
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Effective</span>
          <span className="text-foreground">
            {fmtTokens(row.effective_tokens)}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Raw</span>
          <span className="text-foreground">{fmtTokens(row.tokens)}</span>
        </div>
        {leverage != null && leverage > 1 && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Cache leverage</span>
            <span className="text-foreground">×{leverage.toFixed(1)}</span>
          </div>
        )}
        {row.cost_usd != null && row.cost_usd > 0 && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Cost</span>
            <span className="text-foreground">{fmtCost(row.cost_usd)}</span>
          </div>
        )}
      </div>
    </ChartTooltip>
  )
}

/** Tokens-page panel grouping spend by cwd (project). Clicking a project applies a cwd filter to the rest of the page's panels. */
export function TokensByProject({
  query,
  onSelectCwd,
}: {
  query: TokensQuery
  onSelectCwd: (cwd: string) => void
}): React.ReactElement {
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
  const projects = data.projects
  const totalEffective = projects.reduce(
    (sum, row) => sum + row.effective_tokens,
    0,
  )
  const totalRaw = projects.reduce((sum, row) => sum + row.tokens, 0)
  const totalCost = projects.reduce((sum, row) => sum + (row.cost_usd ?? 0), 0)
  const overallLeverage = cacheLeverage(totalRaw, totalEffective)
  const activeCwd = 'cwd' in query ? query.cwd : undefined
  return (
    <Card className="flex flex-col">
      <CardHeader className="mb-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>By project</CardTitle>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              {projects.length} project{projects.length === 1 ? '' : 's'} ·
              click to filter
              {activeCwd && (
                <>
                  {' '}
                  · <span className="text-foreground">filtered</span>{' '}
                  <button
                    type="button"
                    onClick={() => onSelectCwd('')}
                    className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  >
                    clear
                  </button>
                </>
              )}
            </p>
          </div>
          <div className="text-right">
            <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
              {fmtTokens(totalEffective)}
            </p>
            <p className="mt-0.5 font-mono text-muted-foreground text-xs">
              effective tokens
            </p>
          </div>
        </div>
      </CardHeader>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[180px_1fr]">
        <div className="relative h-[180px] w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart>
              <Pie
                data={projects.map((project) => ({
                  ...project,
                  color:
                    project.cwd === 'other'
                      ? 'var(--muted-foreground)'
                      : hashColor(colorSeed(project.cwd)),
                }))}
                dataKey="effective_tokens"
                nameKey="cwd"
                innerRadius={55}
                outerRadius={80}
                paddingAngle={2}
                stroke="var(--card)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {projects.map((project) => (
                  <Cell
                    key={project.cwd}
                    fill={
                      project.cwd === 'other'
                        ? 'var(--muted-foreground)'
                        : hashColor(colorSeed(project.cwd))
                    }
                  />
                ))}
              </Pie>
              <Tooltip content={<ProjectPieTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-bold font-mono text-foreground text-lg tabular-nums leading-none">
              {projects.length}
            </span>
            <span className="font-mono text-muted-foreground text-xs uppercase tracking-wider">
              projects
            </span>
          </div>
        </div>

        <div className="space-y-2">
          {projects.map((project) => {
            const isOther = project.cwd === 'other'
            const color = isOther
              ? 'var(--muted-foreground)'
              : hashColor(colorSeed(project.cwd))
            const folder = projectFolder(project.cwd)
            const leverage = cacheLeverage(
              project.tokens,
              project.effective_tokens,
            )
            const isActive = activeCwd === project.cwd
            return (
              <button
                type="button"
                key={project.cwd}
                onClick={() => !isOther && onSelectCwd(project.cwd)}
                disabled={isOther}
                title={isOther ? undefined : project.cwd}
                className={cn(
                  'group block w-full rounded-md px-2 py-1.5 text-left transition-colors',
                  isOther
                    ? 'cursor-default opacity-60'
                    : 'cursor-pointer hover:bg-muted/40',
                  isActive && 'bg-muted/30 ring-1 ring-primary/40',
                )}
              >
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 self-center rounded-sm"
                      style={{ background: color }}
                    />
                    <span className="min-w-0 truncate font-mono text-xs">
                      {isOther ? (
                        <span className="text-muted-foreground">other</span>
                      ) : (
                        <span className="text-foreground">{folder}</span>
                      )}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-foreground text-xs tabular-nums">
                    {(project.share * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${(project.share * 100).toFixed(1)}%`,
                      background: color,
                    }}
                  />
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0 font-mono text-muted-foreground text-xs">
                  <span>{fmtTokens(project.effective_tokens)} eff</span>
                  <span>{fmtTokens(project.tokens)} raw</span>
                  {leverage != null && leverage > 1 && (
                    <span title="raw / effective — higher = better cache leverage">
                      ×{leverage.toFixed(1)} leverage
                    </span>
                  )}
                  {project.cost_usd != null && project.cost_usd > 0 && (
                    <span>{fmtCost(project.cost_usd)}</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {overallLeverage != null && (
        <div className="mt-3 flex items-baseline justify-between border-border border-t pt-2 font-mono text-xs">
          <span className="text-muted-foreground uppercase tracking-wider">
            Overall cache leverage
          </span>
          <span className="text-foreground tabular-nums">
            ×{overallLeverage.toFixed(1)}
            <span className="ml-2 text-muted-foreground">
              {fmtTokens(totalRaw)} raw / {fmtTokens(totalEffective)} eff
            </span>
            {totalCost > 0 && (
              <span className="ml-2 text-foreground">{fmtCost(totalCost)}</span>
            )}
          </span>
        </div>
      )}
    </Card>
  )
}
