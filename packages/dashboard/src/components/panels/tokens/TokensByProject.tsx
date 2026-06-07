import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { usePageContext } from '@/components/pages/PageContext'
import { ChartStatRow } from '@/components/ui/ChartStatRow'
import { DonutChart } from '@/components/ui/DonutChart'
import { EmptyState } from '@/components/ui/Skeleton'
import { SlicePieTooltip } from '@/components/ui/SlicePieTooltip'
import { mergeClassNames } from '@/components/ui/utils'
import { useTokensByProject } from '@/hooks/useQueries'
import type { TokensByProjectResponse, TokensByProjectRow } from '@/lib/api'
import { fmtCost, fmtTokens, projectFolder, splitCwd } from '@/lib/format'
import { useTokensQuery } from './useTokensQuery'

/**
 * The fixed set of slice colors a project can be assigned. Projects are a
 * NOMINAL category, so the palette is the `--chart-1..5` categorical ramp plus
 * the contract's categorical accents (purple / pink / blue) — eight distinct
 * non-valenced hues. It deliberately avoids the semantic status trio
 * (green / amber / red): a project slice tinted red must not read as "errored"
 * (react-patterns.md "Status-color semantic contract").
 */
const PROJECT_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--color-status-purple)',
  'var(--color-status-pink)',
  'var(--color-status-blue)',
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

/**
 * Resolves a project's slice/legend colour: the muted catch-all for the
 * synthetic `'other'` bucket, otherwise a stable hashed palette slot. Shared by
 * the donut and the legend so a project's slice and its legend swatch always
 * match.
 */
function projectColor(cwd: string): string {
  return cwd === 'other' ? 'var(--muted-foreground)' : hashColor(colorSeed(cwd))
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
  return (
    <SlicePieTooltip
      active={active}
      payload={payload}
      colorOf={(row: TokensByProjectRow & { color: string }): string =>
        row.color
      }
      headerOf={(
        row: TokensByProjectRow & { color: string },
      ): React.ReactNode => {
        const { parent, name } = splitCwd(row.cwd)
        return (
          <>
            <span className="text-muted-foreground">{parent}</span>
            {name}
          </>
        )
      }}
    >
      {(row: TokensByProjectRow & { color: string }): React.ReactNode => {
        const leverage = cacheLeverage(row.tokens, row.effective_tokens)
        return (
          <>
            <ChartStatRow label="Share">
              {(row.share * 100).toFixed(1)}%
            </ChartStatRow>
            <ChartStatRow label="Effective">
              {fmtTokens(row.effective_tokens)}
            </ChartStatRow>
            <ChartStatRow label="Raw">{fmtTokens(row.tokens)}</ChartStatRow>
            {leverage != null && leverage > 1 && (
              <ChartStatRow label="Cache leverage">
                ×{leverage.toFixed(1)}
              </ChartStatRow>
            )}
            {row.cost_usd != null && row.cost_usd > 0 && (
              <ChartStatRow label="Cost">{fmtCost(row.cost_usd)}</ChartStatRow>
            )}
          </>
        )
      }}
    </SlicePieTooltip>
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
      <p className="text-display text-foreground">
        {fmtTokens(totalEffective)}
      </p>
      <p className="mt-0.5 font-sans text-muted-foreground text-xs">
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
  // `null` (not `undefined`) when no cwd filter is set, matching the unified
  // `PageInputs.cwd` contract; used only in an equality compare below.
  activeCwd: string | null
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
      <div className="md:grid-chart-legend grid grid-cols-1 gap-4">
        <DonutChart
          className="relative h-chart-md w-full"
          data={projects.map((project) => ({
            ...project,
            color: projectColor(project.cwd),
          }))}
          dataKey="effective_tokens"
          nameKey="cwd"
          keyOf={(project: TokensByProjectRow & { color: string }): string =>
            project.cwd
          }
          colorOf={(project: TokensByProjectRow & { color: string }): string =>
            project.color
          }
          innerRadius={55}
          outerRadius={80}
          tooltip={<ProjectPieTooltip />}
          centerValue={projects.length}
          centerLabel="projects"
        />
        <div className="space-y-2">
          {projects.map((project) => {
            const isOther = project.cwd === 'other'
            const color = projectColor(project.cwd)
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
                className={mergeClassNames(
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
 * Tokens-page panel grouping spend by cwd (project). Clicking a project applies
 * a cwd filter to the rest of the page's panels via {@link
 * PageInputs.onSelectCwd}. Composes the Magpie card system and reads its
 * inputs from page context (the active window via {@link useTokensQuery}, the
 * cwd filter + drilldown setter via {@link usePageContext}) rather than props —
 * the uniform card-library signature (#338).
 *
 * **cwd-filter behaviour.** The by-project endpoint ignores the page's cwd
 * filter on the server (a one-row response scoped to a single project would be
 * useless). Pre-conversion the `/tokens` route simply omitted this panel from
 * the JSX while a cwd filter was active. Now the card stays in the manifest
 * (so its layout/hidden state survives) and renders its own "filtered out"
 * empty state while a cwd is set, rather than charting misleading unfiltered
 * data alongside the rest of the now-narrowed page.
 */
export function TokensByProject(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Active window + cwd filter + drilldown setter all come from page context,
  // not props — the page owns them and publishes them via <PageProvider>.
  const tokensQuery = useTokensQuery()
  const { cwd: activeCwd, onSelectCwd } = usePageContext()
  const query = useTokensByProject(tokensQuery)
  const { data } = query

  // Pre-compute chrome figures.
  const projectCount = data?.projects.length ?? 0
  const totalEffective = data
    ? data.projects.reduce((sum, row) => sum + row.effective_tokens, 0)
    : 0

  // While a cwd filter is active the panel can't show anything meaningful (the
  // endpoint ignores cwd), so render only a one-line empty state and skip the
  // query lifecycle entirely. `cwd` is now definite-nullable (`null` when no
  // filter is set), so this tests `!= null`, not `!== undefined`.
  if (activeCwd != null) {
    return (
      <MagpieCard
        id={id}
        title="By project"
        subtitle="Filtered to a single project"
        defaultColSpan={6}
        defaultRowSpan={4}
        {...gridProps}
      >
        <EmptyState
          message="Filtered to one project"
          detail="The by-project breakdown spans every project, so it's hidden while a cwd filter is active. Clear the cwd filter to see it."
        />
      </MagpieCard>
    )
  }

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
      defaultColSpan={6}
      defaultRowSpan={4}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="by project">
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
