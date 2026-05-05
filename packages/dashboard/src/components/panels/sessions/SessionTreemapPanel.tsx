import { useQuery } from '@tanstack/react-query'
import { ResponsiveContainer, Tooltip, Treemap } from 'recharts'
import { api } from '@/lib/api'
import type { SessionTimeline } from '@/lib/schemas'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { SkeletonCard } from '@/components/ui/Skeleton'

const READ_SEARCH_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'WebFetch',
  'WebSearch',
])
const WRITE_EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const EXECUTE_TOOLS = new Set(['Bash'])
const AGENT_TASK_TOOLS = new Set(['Agent', 'Task'])

const GROUP_COLORS: Record<string, string> = {
  'Read/Search': '#a78bfa',
  'Write/Edit': '#f5a524',
  Execute: '#22d3ee',
  'Agent/Task': '#4d7cff',
  Skills: '#10b981',
  MCP: '#f97316',
  Other: '#64748b',
}
const ERROR_COLOR = '#ef4444'
const MIN_DURATION_MS = 50

function toolGroup(toolName: string): string {
  if (READ_SEARCH_TOOLS.has(toolName)) return 'Read/Search'
  if (WRITE_EDIT_TOOLS.has(toolName)) return 'Write/Edit'
  if (EXECUTE_TOOLS.has(toolName)) return 'Execute'
  if (AGENT_TASK_TOOLS.has(toolName)) return 'Agent/Task'
  if (toolName === 'Skill') return 'Skills'
  if (toolName.startsWith('mcp__')) return 'MCP'
  return 'Other'
}

function fmtMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${(ms / 60_000).toFixed(1)}m`
}

interface ToolAggregate {
  totalDuration: number
  callCount: number
  errorCount: number
}

interface TreemapLeaf {
  name: string
  size: number
  callCount: number
  errorCount: number
  fill: string
}

interface TreemapGroup {
  name: string
  fill: string
  children: TreemapLeaf[]
}

function buildTreemapData(timeline: SessionTimeline): TreemapGroup[] {
  const groups = new Map<string, Map<string, ToolAggregate>>()

  for (const call of timeline.main_lane) {
    const group = toolGroup(call.tool_name)
    let toolMap = groups.get(group)
    if (toolMap === undefined) {
      toolMap = new Map()
      groups.set(group, toolMap)
    }
    const existing = toolMap.get(call.tool_name) ?? {
      totalDuration: 0,
      callCount: 0,
      errorCount: 0,
    }
    existing.totalDuration += call.duration_ms ?? MIN_DURATION_MS
    existing.callCount += 1
    existing.errorCount += call.error !== null ? 1 : 0
    toolMap.set(call.tool_name, existing)
  }

  for (const lane of timeline.agent_lanes) {
    const group = 'Agent/Task'
    let toolMap = groups.get(group)
    if (toolMap === undefined) {
      toolMap = new Map()
      groups.set(group, toolMap)
    }
    const label = lane.agent_type ?? lane.label
    const existing = toolMap.get(label) ?? {
      totalDuration: 0,
      callCount: 0,
      errorCount: 0,
    }
    existing.totalDuration += lane.ended_ms - lane.started_ms
    existing.callCount += 1
    toolMap.set(label, existing)
  }

  const result: TreemapGroup[] = []
  for (const [groupName, toolMap] of groups) {
    const children: TreemapLeaf[] = []
    for (const [toolName, aggregate] of toolMap) {
      const hasErrors = aggregate.errorCount > 0
      children.push({
        name: toolName,
        size: Math.max(aggregate.totalDuration, MIN_DURATION_MS),
        callCount: aggregate.callCount,
        errorCount: aggregate.errorCount,
        fill: hasErrors ? ERROR_COLOR : (GROUP_COLORS[groupName] ?? '#64748b'),
      })
    }
    if (children.length > 0) {
      result.push({
        name: groupName,
        fill: GROUP_COLORS[groupName] ?? '#64748b',
        children,
      })
    }
  }

  return result.sort(
    (a, b) =>
      b.children.reduce((sum, c) => sum + c.size, 0) -
      a.children.reduce((sum, c) => sum + c.size, 0),
  )
}

function TooltipContent({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload: TreemapLeaf }>
}) {
  if (!(active && payload?.length)) return null
  const item = payload[0].payload
  if (!('callCount' in item)) return null
  return (
    <div className="rounded border border-border bg-surface p-2 font-mono text-xs">
      <p className="text-text">{item.name}</p>
      <p className="text-text-subtle">
        {item.callCount}× · {fmtMs(item.size)}
      </p>
      {item.errorCount > 0 && (
        <p className="text-status-red">
          {item.errorCount} error{item.errorCount > 1 ? 's' : ''}
        </p>
      )}
    </div>
  )
}

/**
 * Renders a nested treemap showing how session time was distributed across
 * tool categories and individual tools. Sized by total duration — larger
 * blocks consumed more wall-clock time in the session.
 */
export function SessionTreemapPanel({ sessionId }: { sessionId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['session-timeline', sessionId],
    queryFn: () => api.sessionTimeline(sessionId),
    staleTime: 30_000,
    refetchInterval: 30_000,
  })

  if (isLoading) return <SkeletonCard />
  if (!data || data.main_lane.length === 0) return null

  const treemapData = buildTreemapData(data)
  const totalDuration = treemapData
    .flatMap((group) => group.children)
    .reduce((sum, leaf) => sum + leaf.size, 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Session Time Distribution</CardTitle>
        <span className="font-mono text-text-subtle text-xs">
          {fmtMs(totalDuration)} tracked · sized by duration
        </span>
      </CardHeader>
      <ResponsiveContainer width="100%" height={240}>
        <Treemap
          data={treemapData as unknown as Array<Record<string, unknown>>}
          dataKey="size"
          nameKey="name"
          aspectRatio={4 / 3}
        >
          <Tooltip content={<TooltipContent />} />
        </Treemap>
      </ResponsiveContainer>
    </Card>
  )
}
