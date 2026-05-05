import { useState } from 'react'
import type { TokensTreemapGroupBy, TokensTreemapNode } from '@helios/core'
import { Treemap, ResponsiveContainer } from 'recharts'
import { useTokensTreemap } from '@/hooks/useQueries'
import type { TokensQuery } from '@/lib/api'

interface TokensTreemapCardProps {
  query: TokensQuery
}

type GroupBy = TokensTreemapGroupBy

const GROUP_CONFIG = {
  project: {
    primaryLabel: 'Project',
    secondaryLabel: 'Model',
    metricLabel: 'tokens',
  },
  model: {
    primaryLabel: 'Model',
    secondaryLabel: 'Project',
    metricLabel: 'tokens',
  },
  tool: {
    primaryLabel: 'Tool',
    secondaryLabel: 'Project',
    metricLabel: 'calls',
  },
} as const satisfies Record<
  GroupBy,
  { primaryLabel: string; secondaryLabel: string; metricLabel: string }
>

// Secondary dimension (leaves) colored by model family. When groupBy=model or
// groupBy=tool the leaves are model names; when groupBy=project the leaves are
// also model names. So this palette applies to the secondary level in all cases.
const MODEL_FILL: Record<string, string> = {
  opus: '#7c3aed',
  sonnet: '#2563eb',
  haiku: '#059669',
  default: '#64748b',
}

// Top-level (primary) fills — distinct colors for project/model/tool cells.
const PRIMARY_FILLS = [
  '#4c1d95',
  '#1e3a5f',
  '#14532d',
  '#7c2d12',
  '#1e1b4b',
  '#083344',
  '#422006',
  '#3b0764',
]

function leafFill(name: string): string {
  if (name.includes('opus')) return MODEL_FILL.opus ?? '#64748b'
  if (name.includes('sonnet')) return MODEL_FILL.sonnet ?? '#64748b'
  if (name.includes('haiku')) return MODEL_FILL.haiku ?? '#64748b'
  return MODEL_FILL.default ?? '#64748b'
}

function shortLabel(label: string): string {
  const parts = label.replace(/\\/g, '/').split('/').filter(Boolean)
  if (parts.length <= 2) return label
  return `…/${parts[parts.length - 2]}/${parts[parts.length - 1]}`
}

function fmtValue(n: number, metric: string): string {
  if (metric === 'calls') return `${n.toLocaleString()} calls`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M tok`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K tok`
  return `${n} tok`
}

function fmtCost(n: number | null | undefined): string {
  if (n == null) return ''
  if (n >= 100) return `$${n.toFixed(0)}`
  return `$${n.toFixed(2)}`
}

// recharts TreemapDataType requires an index signature.
interface TreemapNode {
  [key: string]: unknown
  name: string
  size?: number
  cost_usd?: number | null
  session_count?: number
}

interface CellProps {
  x: number
  y: number
  width: number
  height: number
  depth: number
  name: string
  value: number
  cost_usd?: number | null
  session_count?: number
  primaryIndex?: number
  // True when showing drilled secondary breakdown, false for top-level primary cells.
  isDrilled: boolean
  metricLabel: string
  onDrillIn?: (name: string) => void
}

// Top-level view: one aggregated cell per primary (project/model/tool).
function buildTopLevelData(nodes: TokensTreemapNode[]): TreemapNode[] {
  const totals = new Map<string, { tokens: number; cost_usd: number | null }>()
  for (const node of nodes) {
    const existing = totals.get(node.primary)
    totals.set(node.primary, {
      tokens: (existing?.tokens ?? 0) + node.tokens,
      cost_usd:
        existing?.cost_usd != null || node.cost_usd != null
          ? (existing?.cost_usd ?? 0) + (node.cost_usd ?? 0)
          : null,
    })
  }
  return Array.from(totals.entries())
    .map(([primary, agg]) => ({
      name: primary,
      size: agg.tokens,
      cost_usd: agg.cost_usd,
    }))
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
}

// Drilled view: flat secondary cells for the selected primary.
function buildFlatData(
  nodes: TokensTreemapNode[],
  selected: string,
): TreemapNode[] {
  return nodes
    .filter((node) => node.primary === selected)
    .map((node) => ({
      name: node.secondary,
      size: node.tokens,
      cost_usd: node.cost_usd,
      session_count: node.session_count,
    }))
    .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
}

function TreemapCell(props: CellProps) {
  const {
    x,
    y,
    width,
    height,
    depth,
    name,
    value,
    cost_usd,
    session_count,
    primaryIndex,
    isDrilled,
    metricLabel,
    onDrillIn,
  } = props

  if (width < 2 || height < 2) return null

  // Top-level: one cell per primary (project/model/tool). Colored by project palette.
  if (!isDrilled) {
    if (depth !== 1) return null
    const fill =
      PRIMARY_FILLS[(primaryIndex ?? 0) % PRIMARY_FILLS.length] ?? '#4c1d95'
    const showName = width > 40 && height > 18
    const showValue = width > 70 && height > 36
    const showCost = width > 110 && height > 54 && cost_usd != null
    return (
      // biome-ignore lint/a11y/useSemanticElements: <button> cannot be used inside SVG <g>
      <g
        role="button"
        tabIndex={0}
        onClick={() => onDrillIn?.(name)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onDrillIn?.(name)
        }}
        style={{ cursor: 'pointer' }}
      >
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          fill={fill}
          stroke="#0f172a"
          strokeWidth={2}
        />
        {showName && (
          <text
            x={x + 8}
            y={y + 18}
            fill="#e2e8f0"
            fontSize={11}
            fontFamily="inherit"
            fontWeight={600}
          >
            {shortLabel(name)}
          </text>
        )}
        {showValue && (
          <text
            x={x + 8}
            y={y + 32}
            fill="#94a3b8"
            fontSize={10}
            fontFamily="inherit"
          >
            {fmtValue(value, metricLabel)}
          </text>
        )}
        {showCost && (
          <text
            x={x + 8}
            y={y + 46}
            fill="#64748b"
            fontSize={9}
            fontFamily="inherit"
          >
            {fmtCost(cost_usd)}
          </text>
        )}
      </g>
    )
  }

  // Drilled view: flat secondary cells colored by model family.
  if (depth !== 1) return null

  const fill = leafFill(name)
  const showName = width > 36 && height > 20
  const showValue = width > 60 && height > 34
  const showCost = width > 90 && height > 48 && cost_usd != null
  const modelShort = name.replace(/claude-/i, '').replace(/-\d{8}$/, '')

  return (
    <g>
      <rect
        x={x + 1}
        y={y + 1}
        width={width - 2}
        height={height - 2}
        fill={fill}
        fillOpacity={0.82}
        stroke="#0f172a"
        strokeWidth={1}
      />
      {showName && (
        <text
          x={x + 5}
          y={y + 14}
          fill="#f1f5f9"
          fontSize={10}
          fontFamily="inherit"
          fontWeight={500}
        >
          {shortLabel(modelShort || name)}
        </text>
      )}
      {showValue && (
        <text
          x={x + 5}
          y={y + 26}
          fill="#cbd5e1"
          fontSize={9}
          fontFamily="inherit"
        >
          {fmtValue(value, metricLabel)}
        </text>
      )}
      {showCost && (
        <text
          x={x + 5}
          y={y + 38}
          fill="#94a3b8"
          fontSize={9}
          fontFamily="inherit"
        >
          {fmtCost(cost_usd)}
          {session_count != null ? ` · ${session_count}s` : ''}
        </text>
      )}
    </g>
  )
}

const SELECT_CLS =
  'bg-surface-2 border border-border rounded px-2 py-1 text-xs text-text focus:outline-none focus:border-accent/50'

export function TokensTreemapCard({ query }: TokensTreemapCardProps) {
  const [groupBy, setGroupBy] = useState<GroupBy>('project')
  const [selected, setSelected] = useState<string | null>(null)
  const { data, isLoading } = useTokensTreemap(query, groupBy)

  const config = GROUP_CONFIG[groupBy]
  const nodes = data?.nodes ?? []

  // Build the data passed to recharts based on drill-down state.
  const treeData = selected
    ? buildFlatData(nodes, selected)
    : buildTopLevelData(nodes)

  // Stable primary→index map for top-level color assignment.
  const primaryNames = [...new Set(nodes.map((node) => node.primary))]
  const primaryIndexMap = new Map(
    primaryNames.map((name, index) => [name, index]),
  )

  function handleGroupByChange(next: GroupBy) {
    setGroupBy(next)
    setSelected(null)
  }

  if (isLoading) {
    return (
      <div className="rounded-lg border border-border bg-surface p-4">
        <div className="mt-2 h-80 animate-pulse rounded bg-surface-2" />
      </div>
    )
  }

  if (nodes.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-surface p-4">
        <p className="mt-10 text-center text-sm text-text-subtle">
          No data for this window
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      {/* Header row */}
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <p className="font-medium text-sm text-text">Token Treemap</p>
          <p className="text-text-dim text-xs">
            {selected
              ? `${config.primaryLabel}: ${shortLabel(selected)} — click a cell to see details`
              : `Sized by ${config.metricLabel} · click a ${config.primaryLabel.toLowerCase()} to drill in`}
          </p>
        </div>
        <select
          value={groupBy}
          onChange={(e) => handleGroupByChange(e.target.value as GroupBy)}
          className={SELECT_CLS}
        >
          <option value="project">By Project</option>
          <option value="model">By Model</option>
          <option value="tool">By Tool</option>
        </select>
      </div>

      {/* Breadcrumb when drilled in */}
      {selected && (
        <div className="mb-3 flex items-center gap-1 text-text-dim text-xs">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="text-accent hover:underline"
          >
            All {config.primaryLabel}s
          </button>
          <span>/</span>
          <span className="text-text">{shortLabel(selected)}</span>
          <span className="ml-2 text-text-subtle">
            ({config.secondaryLabel} breakdown)
          </span>
        </div>
      )}

      {/* Model legend — only shown in drilled view where leaves are colored by model */}
      {selected !== null && (
        <div className="mb-3 flex flex-wrap gap-3 text-text-dim text-xs">
          <span>
            <span
              className="mr-1 inline-block h-2 w-2 rounded-full align-middle"
              style={{ background: MODEL_FILL.opus }}
            />
            Opus
          </span>
          <span>
            <span
              className="mr-1 inline-block h-2 w-2 rounded-full align-middle"
              style={{ background: MODEL_FILL.sonnet }}
            />
            Sonnet
          </span>
          <span>
            <span
              className="mr-1 inline-block h-2 w-2 rounded-full align-middle"
              style={{ background: MODEL_FILL.haiku }}
            />
            Haiku
          </span>
        </div>
      )}
      {selected === null && groupBy === 'tool' && (
        <p className="mb-3 text-xs text-text-subtle">sized by call count</p>
      )}

      <ResponsiveContainer width="100%" height={360}>
        <Treemap
          data={treeData}
          dataKey="size"
          content={(props: Record<string, unknown>) => {
            const depth = Number(props.depth ?? 0)
            const name = String(props.name ?? '')
            const primaryIndex = primaryIndexMap.get(name) ?? 0
            return (
              <TreemapCell
                x={Number(props.x ?? 0)}
                y={Number(props.y ?? 0)}
                width={Number(props.width ?? 0)}
                height={Number(props.height ?? 0)}
                depth={depth}
                name={name}
                value={Number(props.value ?? 0)}
                cost_usd={props.cost_usd as number | null | undefined}
                session_count={
                  props.session_count != null
                    ? Number(props.session_count)
                    : undefined
                }
                primaryIndex={primaryIndex}
                isDrilled={selected !== null}
                metricLabel={config.metricLabel}
                onDrillIn={selected === null ? setSelected : undefined}
              />
            )
          }}
        />
      </ResponsiveContainer>
    </div>
  )
}
