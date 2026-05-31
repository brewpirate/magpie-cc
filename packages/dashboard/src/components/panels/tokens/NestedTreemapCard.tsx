import type React from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { TreemapNode } from 'recharts'
import { ResponsiveContainer, Treemap } from 'recharts'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { ChartTooltip } from '@/components/ui/ChartTooltip'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import {
  useTokensByModel,
  useTokensByProject,
  useTokensSessions,
  useToolLatency,
} from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'
import {
  fmtTokens,
  projectFolder,
  shortenToolName,
  shortId,
  shortModel,
} from '@/lib/format'

/** The four dimensions the treemap can group token spend by; drives which query feeds the chart. */
type GroupBy = 'project' | 'model' | 'sessions' | 'tools'
/** Which token count sizes the cells — `effective` (post-cache, what you pay for) versus `total` (raw). */
type Metric = 'effective' | 'total'

/** The normalized leaf the treemap actually renders, regardless of grouping. The index signature exists because Recharts passes the whole datum object back through to the cell renderer and tooltip, so arbitrary extra keys must be allowed. */
interface TreemapItem {
  name: string
  size: number
  sublabel?: string
  [key: string]: unknown
}

/** Shape of a single project row from the tokens-by-project query, narrowed to the fields the project-grouping treemap maps into cells. `total_tokens` is optional because older responses only carried the effective count. */
interface ProjectData {
  cwd: string
  effective_tokens: number
  total_tokens?: number
}

/** Shape of a single model row from the tokens-by-model query, narrowed to the fields the model-grouping treemap maps into cells. */
interface ModelData {
  model: string
  effective_tokens: number
  tokens: number
}

/** Shape of a single session row from the tokens-sessions query, narrowed to the fields the sessions-grouping treemap maps into cells. */
interface SessionData {
  session_id: string
  title: string | null
  cwd: string | null
  effective_tokens: number
  total_tokens: number
}

/** Shape of a single tool row from the tool-latency query, narrowed to the two fields the tools-grouping treemap needs. */
interface ToolData {
  tool_name: string
  call_count: number
}

/** Adapts whichever of the four token queries matches the active grouping into the flat `TreemapItem[]` the chart consumes. Calls every hook unconditionally (React rules-of-hooks) and selects the relevant result by `groupBy`, mapping each domain row to a name/size/sublabel triple. */
function useTreemapData(
  groupBy: GroupBy,
  metric: Metric,
  query: TokensQuery,
): { data: TreemapItem[] | null; isLoading: boolean; isError: boolean } {
  const projectResult = useTokensByProject(query)
  const modelResult = useTokensByModel(query)
  const sessionsResult = useTokensSessions(query, {
    limit: 50,
    sort: metric === 'effective' ? 'effective' : 'tokens',
  })
  const toolsResult = useToolLatency(query)

  if (groupBy === 'project') {
    if (projectResult.isLoading)
      return { data: null, isLoading: true, isError: false }
    if (projectResult.isError)
      return { data: null, isLoading: false, isError: true }
    const projects = (projectResult.data?.projects ?? []) as ProjectData[]
    return {
      data: projects.map((project) => ({
        name: projectFolder(project.cwd),
        size:
          metric === 'effective'
            ? (project.effective_tokens ?? 0)
            : (project.total_tokens ?? project.effective_tokens ?? 0),
        sublabel: project.cwd ?? undefined,
      })),
      isLoading: false,
      isError: false,
    }
  }

  if (groupBy === 'model') {
    if (modelResult.isLoading)
      return { data: null, isLoading: true, isError: false }
    if (modelResult.isError)
      return { data: null, isLoading: false, isError: true }
    const models = (modelResult.data?.models ?? []) as ModelData[]
    return {
      data: models.map((model) => ({
        name: shortModel(model.model),
        size:
          metric === 'effective'
            ? (model.effective_tokens ?? 0)
            : (model.tokens ?? 0),
      })),
      isLoading: false,
      isError: false,
    }
  }

  if (groupBy === 'sessions') {
    if (sessionsResult.isLoading)
      return { data: null, isLoading: true, isError: false }
    if (sessionsResult.isError)
      return { data: null, isLoading: false, isError: true }
    const items = (sessionsResult.data?.items ?? []) as SessionData[]
    return {
      data: items.map((session) => ({
        name: session.title ?? shortId(session.session_id),
        size:
          metric === 'effective'
            ? session.effective_tokens
            : session.total_tokens,
        sublabel: projectFolder(session.cwd),
      })),
      isLoading: false,
      isError: false,
    }
  }

  if (toolsResult.isLoading)
    return { data: null, isLoading: true, isError: false }
  if (toolsResult.isError)
    return { data: null, isLoading: false, isError: true }
  const tools = (toolsResult.data?.tools ?? []) as ToolData[]
  return {
    data: tools.map((tool) => ({
      name: shortenToolName(tool.tool_name),
      size: tool.call_count,
    })),
    isLoading: false,
    isError: false,
  }
}

/** Number of `--chart-N` CSS palette slots; cell colors cycle through these by index so adjacent rectangles stay visually distinct. */
const CHART_COLORS = 5

/** Props {@link TreemapCell} receives from Recharts — geometry is injected by the Treemap, while `clickable` and `formatValue` are passed through from the card to control cursor styling and label formatting. All optional because Recharts may render a cell before layout is known. */
interface CellProps {
  x?: number
  y?: number
  width?: number
  height?: number
  index?: number
  name?: string
  value?: number
  clickable?: boolean
  formatValue?: (value: number) => string
}

/** Custom Recharts treemap-cell renderer: draws the colored rectangle and conditionally layers the name and formatted value on top, hiding labels when the cell is too small to fit them legibly. */
function TreemapCell({
  x: xPx = 0,
  y: yPx = 0,
  width = 0,
  height = 0,
  index = 0,
  name,
  value,
  clickable,
  formatValue,
}: CellProps): React.ReactElement {
  const colorIndex = (index % CHART_COLORS) + 1
  const showName = width >= 48 && height >= 24 && name
  const showValue = showName && height >= 44 && value != null && formatValue
  const truncatedName =
    name && name.length > 18 ? `${name.slice(0, 16)}…` : name
  return (
    <g>
      <rect
        x={xPx}
        y={yPx}
        width={width}
        height={height}
        rx={2}
        ry={2}
        style={{
          fill: `var(--chart-${colorIndex})`,
          fillOpacity: clickable ? 0.85 : 0.95,
          stroke: 'var(--card)',
          strokeWidth: 1,
        }}
      />
      {showName && (
        <text
          x={xPx + 8}
          y={yPx + 14}
          style={{
            fontSize: 11,
            fill: 'white',
            fontWeight: 500,
            pointerEvents: 'none',
          }}
        >
          {truncatedName}
        </text>
      )}
      {showValue && value != null && formatValue && (
        <text
          x={xPx + 8}
          y={yPx + 28}
          style={{
            fontSize: 10,
            fill: 'rgba(255,255,255,0.75)',
            fontFamily: 'var(--font-mono, monospace)',
            pointerEvents: 'none',
          }}
        >
          {formatValue(value)}
        </text>
      )}
    </g>
  )
}

/** Plural noun shown in the header subline for each grouping mode, so "12 projects" reads naturally rather than echoing the enum value. */
const GROUPBY_LABEL: Record<GroupBy, string> = {
  project: 'projects',
  model: 'models',
  sessions: 'sessions',
  tools: 'tools',
}

/**
 * Two-level treemap on `/tokens` — model → tool decomposition of
 * total tokens for the selected range. Lets the operator see at a
 * glance which (model, tool) pairs dominated spend.
 */
export function NestedTreemapCard(
  props: {
    id: string
    query: TokensQuery
    onSelectCwd?: (cwd: string) => void
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, query, onSelectCwd, ...gridProps } = props
  const activeCwd = 'cwd' in query ? query.cwd : undefined
  const [groupBy, setGroupBy] = useState<GroupBy>('project')
  const [metric, setMetric] = useState<Metric>('effective')
  const [hoveredNode, setHoveredNode] = useState<TreemapNode | null>(null)
  const [tooltipPosition, setTooltipPosition] = useState({ x: 0, y: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (activeCwd && groupBy === 'project') setGroupBy('sessions')
  }, [activeCwd, groupBy])

  function handleTreemapMouseEnter(
    node: TreemapNode,
    e: React.MouseEvent<SVGGraphicsElement>,
  ): void {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect()
      setTooltipPosition({ x: e.clientX - rect.left, y: e.clientY - rect.top })
    }
    setHoveredNode(node)
  }

  const { data, isLoading, isError } = useTreemapData(groupBy, metric, query)
  const items = useMemo(
    () => (data ?? []).filter((leaf) => leaf.size > 0),
    [data],
  )
  const isToolMode = groupBy === 'tools'
  const formatValue = (value: number): string =>
    isToolMode ? value.toLocaleString() : fmtTokens(value)
  const totalSize = items.reduce((sum, leaf) => sum + leaf.size, 0)
  const topThree = [...items]
    .sort((first, second) => second.size - first.size)
    .slice(0, 3)
  const isProjectClickable = groupBy === 'project' && Boolean(onSelectCwd)
  let metricLabel: string
  if (isToolMode) metricLabel = 'call count'
  else if (metric === 'effective') metricLabel = 'effective tokens'
  else metricLabel = 'total tokens'
  const totalLabel = isToolMode ? 'tool calls' : metricLabel

  const handleCellClick = (node: TreemapItem): void => {
    if (
      groupBy === 'project' &&
      onSelectCwd &&
      node.sublabel &&
      node.sublabel !== 'other'
    ) {
      onSelectCwd(node.sublabel as string)
    }
  }

  // Headline figure rendered in MagpieCard's actions slot.
  const headlineActions = (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {formatValue(totalSize)}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        total {totalLabel}
      </p>
    </div>
  )
  const subtitle = `${items.length} ${GROUPBY_LABEL[groupBy]} · size = ${metricLabel}${isProjectClickable ? ' · click to filter' : ''}`

  // Single discriminant for the body — see the JSX comment below for
  // why this isn't a ternary or a chain of `!loading && !error && …`
  // guards. Ordered loading → error → empty → ready so the first
  // matching branch wins without overlap.
  let treemapPhase: 'loading' | 'error' | 'empty' | 'ready'
  if (isLoading) treemapPhase = 'loading'
  else if (isError) treemapPhase = 'error'
  else if (items.length === 0) treemapPhase = 'empty'
  else treemapPhase = 'ready'

  return (
    <MagpieCard
      id={id}
      title="Token spread"
      subtitle={subtitle}
      actions={headlineActions}
      defaultColSpan={12}
      defaultRowSpan={2}
      {...gridProps}
    >
      {/* Group-by + metric selectors stay in the body since they're
          control-bar UI (not headline data) and need full width to
          breathe. The floating chrome cluster sits above-right; this
          row sits below the title chrome. */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select
          value={groupBy}
          onValueChange={(nextValue: string): void =>
            setGroupBy(nextValue as GroupBy)
          }
        >
          <SelectTrigger className="h-7 w-32 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="project" disabled={Boolean(activeCwd)}>
              Project
            </SelectItem>
            <SelectItem value="model">Model</SelectItem>
            <SelectItem value="sessions">Sessions</SelectItem>
            <SelectItem value="tools">Tools</SelectItem>
          </SelectContent>
        </Select>
        {!isToolMode && (
          <Select
            value={metric}
            onValueChange={(nextValue: string): void =>
              setMetric(nextValue as Metric)
            }
          >
            <SelectTrigger className="h-7 w-40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="effective">Effective tokens</SelectItem>
              <SelectItem value="total">Total tokens</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>
      {/* Lifecycle is flattened to a single discriminant rather than a
          nested ternary or chain of overlapping guards so each state
          owns its own readable branch and biome's noNestedTernary +
          complexity rules stay happy. The multi-query useTreemapData
          composes four hooks into one shape, which is why we don't use
          MagpieQueryCard here — it expects a single UseQueryResult. */}
      {treemapPhase === 'loading' && (
        <div className="flex h-48 items-center justify-center text-muted-foreground text-sm">
          Loading…
        </div>
      )}
      {treemapPhase === 'error' && (
        <ErrorState error="Failed to load treemap data" />
      )}
      {treemapPhase === 'empty' && (
        <div className="flex h-48 items-center justify-center text-muted-foreground text-sm">
          No data for this range
        </div>
      )}
      {treemapPhase === 'ready' && (
        <div ref={containerRef} className="relative">
          <ResponsiveContainer width="100%" height={280}>
            <Treemap
              data={items}
              dataKey="size"
              nameKey="name"
              aspectRatio={4 / 3}
              content={
                <TreemapCell
                  clickable={isProjectClickable}
                  formatValue={formatValue}
                />
              }
              onClick={(node: unknown): void =>
                handleCellClick(node as unknown as TreemapItem)
              }
              onMouseEnter={handleTreemapMouseEnter}
              onMouseLeave={() => setHoveredNode(null)}
              style={isProjectClickable ? { cursor: 'pointer' } : undefined}
            />
          </ResponsiveContainer>
          {hoveredNode && (
            <ChartTooltip
              className="pointer-events-none absolute z-10"
              style={{
                left: tooltipPosition.x + 12,
                top: tooltipPosition.y - 8,
                transform: 'translateY(-100%)',
              }}
            >
              <p className="font-mono text-foreground text-xs">
                {hoveredNode.name}
              </p>
              {hoveredNode.sublabel != null && (
                <p className="font-mono text-muted-foreground text-xs">
                  {String(hoveredNode.sublabel)}
                </p>
              )}
              <p className="mt-1 font-mono text-foreground">
                {formatValue(Number(hoveredNode.value) || 0)}
              </p>
              {totalSize > 0 && (
                <p className="font-mono text-muted-foreground text-xs">
                  {(
                    ((Number(hoveredNode.value) || 0) / totalSize) *
                    100
                  ).toFixed(1)}
                  % of total
                </p>
              )}
            </ChartTooltip>
          )}
        </div>
      )}

      {topThree.length > 0 && (
        <div className="mt-3 border-border border-t pt-3">
          <div className="mb-1.5 flex items-baseline justify-between">
            <p className="kicker">Top 3</p>
            <p className="font-mono text-muted-foreground text-xs">
              of {items.length}
            </p>
          </div>
          <div className="space-y-1">
            {topThree.map((item, index) => {
              const colorIndex = (index % CHART_COLORS) + 1
              const share = totalSize > 0 ? (item.size / totalSize) * 100 : 0
              return (
                <div
                  key={`${item.name}-${item.size}`}
                  className="flex items-center gap-2 font-mono text-xs"
                >
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-sm"
                    style={{ background: `var(--chart-${colorIndex})` }}
                  />
                  <span className="truncate text-foreground" title={item.name}>
                    {item.name}
                  </span>
                  <span className="ml-auto text-muted-foreground tabular-nums">
                    {formatValue(item.size)}
                  </span>
                  <span className="w-9 text-right text-foreground tabular-nums">
                    {share.toFixed(0)}%
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </MagpieCard>
  )
}
