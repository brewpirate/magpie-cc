import type { Database } from 'bun:sqlite'
import { dateFilterFor, type Range } from '../daybucket'

const P50 = 0.5
const P95 = 0.95

/**
 * One tool's latency profile over the window. `p50_ms`/`p95_ms`/`max_ms` are
 * `null` only when no calls had a non-null `duration_ms`. `error_rate` is
 * `error_count / call_count`, capped at 1; never NaN since `call_count` is
 * guaranteed > 0 for any row that surfaced from the GROUP BY.
 */
export interface ToolLatencyRow {
  tool_name: string
  call_count: number
  p50_ms: number | null
  p95_ms: number | null
  max_ms: number | null
  error_rate: number
}

/**
 * Wrapper for the per-tool list. Sorted descending by `p95_ms` so the
 * slowest tools surface first in the dashboard.
 */
export interface ToolLatencyResult {
  tools: ToolLatencyRow[]
}

interface ToolAggregateRow {
  tool_name: string
  call_count: number
  max_ms: number
  error_count: number
}

/**
 * Pick the value at fractional position `p` from a sorted array. Returns
 * `null` for empty input. Clamps to the last element rather than overflowing.
 */
function percentile(
  sortedDurations: readonly number[],
  p: number,
): number | null {
  if (sortedDurations.length === 0) return null
  const index = Math.min(
    Math.floor(sortedDurations.length * p),
    sortedDurations.length - 1,
  )
  return sortedDurations[index] ?? null
}

/**
 * Per-tool latency stats (p50, p95, max) plus error rate over `range`.
 * When `cwd` is provided, only tool calls from sessions in that directory are
 * counted. Sorted descending by p95 so callers see the slowest tools first.
 */
export function getToolLatency(
  db: Database,
  range: Range,
  cwd?: string,
): ToolLatencyResult {
  const filterClause = dateFilterFor(range, 'ts')
  const cwdJoin = cwd ? 'JOIN sessions s USING (session_id)' : ''
  const cwdClause = cwd ? 'AND s.cwd = ?' : ''

  const aggregates = db
    .prepare(
      `SELECT tc.tool_name, COUNT(*) AS call_count, MAX(tc.duration_ms) AS max_ms, SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count FROM tool_calls tc ${cwdJoin} WHERE tc.duration_ms IS NOT NULL AND ${filterClause} ${cwdClause} GROUP BY tc.tool_name`,
    )
    .all(...(cwd ? [cwd] : [])) as ToolAggregateRow[]

  const tools: ToolLatencyRow[] = aggregates.map((tool) => {
    const durations = (
      db
        .prepare(
          `SELECT tc.duration_ms FROM tool_calls tc ${cwdJoin} WHERE tc.tool_name=? AND tc.duration_ms IS NOT NULL AND ${filterClause} ${cwdClause} ORDER BY tc.duration_ms`,
        )
        .all(...(cwd ? [tool.tool_name, cwd] : [tool.tool_name])) as Array<{
        duration_ms: number
      }>
    ).map((r) => r.duration_ms)

    return {
      tool_name: tool.tool_name,
      call_count: tool.call_count,
      p50_ms: percentile(durations, P50),
      p95_ms: percentile(durations, P95),
      max_ms: tool.max_ms,
      error_rate: tool.call_count > 0 ? tool.error_count / tool.call_count : 0,
    }
  })

  tools.sort((a, b) => (b.p95_ms ?? 0) - (a.p95_ms ?? 0))
  return { tools }
}
