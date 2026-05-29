import type React from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useTokensByProject } from '@/hooks/useQueries'
import type {
  TokensByProjectResponse,
  TokensByProjectRow,
  TokensQuery,
} from '@/lib/api'
import { fmtCost, fmtTokens, projectFolder, splitCwd } from '@/lib/format'

/** The fixed set of slice colors a project can be assigned. */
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

/**
 * Hashes a seed string to one of {@link PROJECT_PALETTE}'s slots so a
 * given project gets a stable color across reloads without us having
 * to persist a project→color map. Uses FNV-1a 32-bit because the
 * previous `* 31` hash collided on the specific paths in our project
 * list, so two different projects ended up the same color.
 */
function hashColor(seed: string): string {
  let hash = 0x81_1c_9d_c5
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01_00_01_93) >>> 0
  }
  return PROJECT_PALETTE[hash % PROJECT_PALETTE.length]
}

/**
 * Reduces a full CWD to just its final path segment before hashing,
 * so two checkouts of the same project folder under different parent
 * paths still hash to the same color.
 */
function colorSeed(cwd: string): string {
  const lastSlash = cwd.lastIndexOf('/')
  return lastSlash === -1 ? cwd : cwd.slice(lastSlash + 1)
}

/** How many raw tokens each effective token represents. */
function cacheLeverage(raw: number, effective: number): number | null {
  if (effective === 0) return null
  return raw / effective
}

/** Hover card for a slice of the per-project token pie. */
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

/** Headline effective-tokens block rendered in actions slot. */
function ProjectsActions({
  totalEffective,
}: {
  totalEffective: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {fmtTokens(totalEffective)}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        effective tokens
      </p>
    </div>
  )
}

/** Body of the loaded card: donut chart + per-project breakdown + overall leverage footer. */
function TokensByProjectBody({
  data,
  activeCwd,
  onSelectCwd,
}: {
  data: TokensByProjectResponse
  activeCwd: string | undefined
  onSelectCwd: (cwd: string) => void
}): React.ReactElement {
  const projects = data.projects
  if (projects.length === 0) {
    return <EmptyState message="No tokens recorded by project" />
  }
  const totalEffective = projects.reduce(
    (sum, row) => sum + row.effective_tokens,
    0,
  )
  const totalRaw = projects.reduce((sum, row) => sum + row.tokens, 0)
  const totalCost = projects.reduce((sum, row) => sum + (row.cost_usd ?? 0), 0)
  const overallLeverage = cacheLeverage(totalRaw, totalEffective)

  return (
    <>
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
    </>
  )
}

/**
 * Tokens-page panel grouping spend by cwd (project). Clicking a
 * project applies a cwd filter to the rest of the page's panels.
 * Composes the Magpie card system.
 */
export function TokensByProject(
  props: {
    id: string
    query: TokensQuery
    onSelectCwd: (cwd: string) => void
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, query: tokensQuery, onSelectCwd, ...gridProps } = props
  const query = useTokensByProject(tokensQuery)
  const { data } = query

  // Pre-compute chrome figures.
  const projectCount = data?.projects.length ?? 0
  const totalEffective = data
    ? data.projects.reduce((sum, row) => sum + row.effective_tokens, 0)
    : 0
  const activeCwd = 'cwd' in tokensQuery ? tokensQuery.cwd : undefined

  // The original "click to filter / filtered · clear" subtitle is
  // multi-line and includes an inline button — too rich for a string
  // subtitle. Compose a simpler version and let the body's empty-row
  // controls handle the filter state.
  const subtitle = data
    ? `${projectCount} project${projectCount === 1 ? '' : 's'} · click to filter`
    : undefined
  const actions =
    data !== undefined ? (
      <ProjectsActions totalEffective={totalEffective} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="By project"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="by project" />
        )}
      >
        {(loaded: TokensByProjectResponse): React.ReactElement => (
          <TokensByProjectBody
            data={loaded}
            activeCwd={activeCwd}
            onSelectCwd={onSelectCwd}
          />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
