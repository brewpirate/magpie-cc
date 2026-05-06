import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Treemap, ResponsiveContainer } from 'recharts'
import type { TreemapNode } from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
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

type GroupBy = 'project' | 'model' | 'sessions' | 'tools'
type Metric = 'effective' | 'total'

interface TreemapItem {
  name: string
  size: number
  sublabel?: string
  [key: string]: unknown
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

function shortName(path: string | null | undefined): string {
  if (!path) return '(unknown)'
  return path.split('/').pop() ?? path
}

interface ProjectData {
  cwd: string
  effective_tokens: number
  total_tokens?: number
}

interface ModelData {
  model: string
  effective_tokens: number
  tokens: number
}

interface SessionData {
  session_id: string
  title: string | null
  cwd: string | null
  effective_tokens: number
  total_tokens: number
}

interface ToolData {
  tool_name: string
  call_count: number
}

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
      data: projects.map((p) => ({
        name: shortName(p.cwd),
        size:
          metric === 'effective'
            ? (p.effective_tokens ?? 0)
            : (p.total_tokens ?? p.effective_tokens ?? 0),
        sublabel: p.cwd ?? undefined,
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
      data: models.map((m) => ({
        name: m.model,
        size:
          metric === 'effective' ? (m.effective_tokens ?? 0) : (m.tokens ?? 0),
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
      data: items.map((s) => ({
        name: s.title ?? s.session_id.slice(0, 8),
        size: metric === 'effective' ? s.effective_tokens : s.total_tokens,
        sublabel: shortName(s.cwd),
      })),
      isLoading: false,
      isError: false,
    }
  }

  // tools — always call_count, metric dropdown has no effect
  if (toolsResult.isLoading)
    return { data: null, isLoading: true, isError: false }
  if (toolsResult.isError)
    return { data: null, isLoading: false, isError: true }
  const tools = (toolsResult.data?.tools ?? []) as ToolData[]
  return {
    data: tools.map((t) => ({
      name: t.tool_name,
      size: t.call_count,
    })),
    isLoading: false,
    isError: false,
  }
}

const CHART_COLORS = 5

interface CellProps {
  x?: number
  y?: number
  width?: number
  height?: number
  index?: number
  name?: string
  clickable?: boolean
}

function TreemapCell({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index = 0,
  name,
  clickable,
}: CellProps) {
  const colorIndex = (index % CHART_COLORS) + 1
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        style={{
          fill: `var(--chart-${colorIndex})`,
          opacity: clickable ? 0.85 : 1,
        }}
      />
      {width >= 40 && height >= 20 && name && (
        <text
          x={x + width / 2}
          y={y + height / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          style={{ fontSize: 10, fill: 'white', pointerEvents: 'none' }}
        >
          {name.length > 14 ? `${name.slice(0, 12)}…` : name}
        </text>
      )}
    </g>
  )
}

export function NestedTreemapCard({
  query,
  onSelectCwd,
}: {
  query: TokensQuery
  onSelectCwd?: (cwd: string) => void
}) {
  const activeCwd = 'cwd' in query ? query.cwd : undefined
  const [groupBy, setGroupBy] = useState<GroupBy>('project')
  const [metric, setMetric] = useState<Metric>('effective')
  const [hoveredNode, setHoveredNode] = useState<TreemapNode | null>(null)
  const [tooltipPosition, setTooltipPosition] = useState({ x: 0, y: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    setTooltipPosition({ x: e.clientX - rect.left, y: e.clientY - rect.top })
  }

  // When a cwd filter becomes active, project view is useless — switch to sessions
  useEffect(() => {
    if (activeCwd && groupBy === 'project') setGroupBy('sessions')
  }, [activeCwd, groupBy])

  const { data, isLoading, isError } = useTreemapData(groupBy, metric, query)

  let metricLabel: string
  if (groupBy === 'tools') {
    metricLabel = 'call count'
  } else if (metric === 'effective') {
    metricLabel = 'effective tokens'
  } else {
    metricLabel = 'total tokens'
  }

  const handleCellClick = (node: TreemapItem) => {
    if (
      groupBy === 'project' &&
      onSelectCwd &&
      node.sublabel &&
      node.sublabel !== 'other'
    ) {
      onSelectCwd(node.sublabel as string)
    }
  }

  if (isLoading) return <SkeletonCard />
  if (isError) return <PanelError error="Failed to load treemap data" />

  const items = (data ?? []).filter((item) => item.size > 0)
  const isProjectClickable = groupBy === 'project' && !!onSelectCwd

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Token Spread</CardTitle>
          <div className="flex items-center gap-2">
            <Select
              value={metric}
              onValueChange={(v) => setMetric(v as Metric)}
            >
              <SelectTrigger className="w-36 h-7 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="effective">Effective tokens</SelectItem>
                <SelectItem value="total">Total tokens</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={groupBy}
              onValueChange={(v) => setGroupBy(v as GroupBy)}
            >
              <SelectTrigger className="w-28 h-7 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="project" disabled={!!activeCwd}>
                  Project
                </SelectItem>
                <SelectItem value="model">Model</SelectItem>
                <SelectItem value="sessions">Sessions</SelectItem>
                <SelectItem value="tools">Tools</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Size = {metricLabel}
          {isProjectClickable && ' · click to filter'}
        </p>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            No data for this range
          </div>
        ) : (
          <div
            ref={containerRef}
            className="relative"
            onMouseMove={handleMouseMove}
          >
            <ResponsiveContainer width="100%" height={280}>
              <Treemap
                data={items}
                dataKey="size"
                nameKey="name"
                content={<TreemapCell clickable={isProjectClickable} />}
                onClick={(node) =>
                  handleCellClick(node as unknown as TreemapItem)
                }
                onMouseEnter={(node) => setHoveredNode(node)}
                onMouseLeave={() => setHoveredNode(null)}
                style={isProjectClickable ? { cursor: 'pointer' } : undefined}
              />
            </ResponsiveContainer>
            {hoveredNode && (
              <div
                className="pointer-events-none absolute z-10 rounded-md border border-border bg-card px-3 py-2 text-xs shadow-lg"
                style={{
                  left: tooltipPosition.x + 12,
                  top: tooltipPosition.y - 8,
                  transform: 'translateY(-100%)',
                }}
              >
                <p className="font-medium text-foreground">
                  {hoveredNode.name}
                </p>
                {hoveredNode.sublabel != null && (
                  <p className="text-muted-foreground">
                    {String(hoveredNode.sublabel)}
                  </p>
                )}
                <p className="text-foreground">
                  {fmtTokens(hoveredNode.value)}
                </p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
