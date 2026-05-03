import type { Database } from 'bun:sqlite'
import {
  buildDateFilter,
  coerceRangeInput,
  parseRangeQuery,
} from './date-range-filter'

export interface McpServerStats {
  server: string
  totalCalls: number
  errorCount: number
  avgLatencyMs: number | null
  p95LatencyMs: number | null
  lastSeen: string | null
}

export interface McpToolStats {
  tool: string
  callCount: number
  p50Ms: number | null
  p95Ms: number | null
  maxMs: number | null
  errorRate: number
}

/**
 * Returns per-server aggregates using three sources in priority order:
 * 1. otel_events with mcp_server_name (precise, from OTEL_LOG_TOOL_DETAILS=1)
 * 2. tool_calls with mcp__<server>__<tool> naming (JSONL pairing)
 * 3. mcp_stats table (from manual measure run)
 */
export function getMcpServers(db: Database, range: string): McpServerStats[] {
  const resolved = parseRangeQuery(coerceRangeInput(range))
  const otelDf = buildDateFilter({ column: 'timestamp', range: resolved })
  const tcDf = buildDateFilter({ column: 'ts', range: resolved })

  // Source 1: OTEL events
  const otelRows = db
    .prepare(`
    SELECT mcp_server_name AS server,
           COUNT(*) AS total_calls,
           SUM(CASE WHEN tool_success = 0 THEN 1 ELSE 0 END) AS error_count,
           AVG(tool_duration_ms) AS avg_ms,
           MAX(timestamp) AS last_seen
    FROM otel_events
    WHERE event_name = 'tool_result'
      AND mcp_server_name IS NOT NULL
      AND mcp_server_name != ''
      ${otelDf.clause ? `AND ${otelDf.clause}` : ''}
    GROUP BY mcp_server_name
  `)
    .all(...otelDf.bindings) as Array<{
    server: string
    total_calls: number
    error_count: number
    avg_ms: number | null
    last_seen: string | null
  }>

  // Source 2: tool_calls JSONL pairing
  const jsonlRows = db
    .prepare(`
    SELECT
      substr(tool_name, 6, instr(substr(tool_name, 6), '__') - 1) AS server,
      COUNT(*) AS total_calls,
      SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS error_count,
      AVG(duration_ms) AS avg_ms,
      MAX(ts) AS last_seen
    FROM tool_calls
    WHERE tool_name LIKE 'mcp__%'
      ${tcDf.clause ? `AND ${tcDf.clause}` : ''}
    GROUP BY server
    HAVING server IS NOT NULL AND server != ''
  `)
    .all(...tcDf.bindings) as Array<{
    server: string
    total_calls: number
    error_count: number
    avg_ms: number | null
    last_seen: string | null
  }>

  // Merge: OTEL takes precedence over JSONL for same server
  const merged = new Map<string, McpServerStats>()

  for (const row of jsonlRows) {
    if (!row.server) continue
    merged.set(row.server, {
      server: row.server,
      totalCalls: row.total_calls,
      errorCount: row.error_count ?? 0,
      avgLatencyMs: row.avg_ms,
      p95LatencyMs: null,
      lastSeen: row.last_seen,
    })
  }

  for (const row of otelRows) {
    merged.set(row.server, {
      server: row.server,
      totalCalls: row.total_calls,
      errorCount: row.error_count ?? 0,
      avgLatencyMs: row.avg_ms,
      p95LatencyMs: null,
      lastSeen: row.last_seen,
    })
  }

  return [...merged.values()].sort(
    (a, b) => (b.totalCalls ?? 0) - (a.totalCalls ?? 0),
  )
}

export function getMcpToolStats(
  db: Database,
  server: string,
  range: string,
): McpToolStats[] {
  const resolved = parseRangeQuery(coerceRangeInput(range))
  const otelDf = buildDateFilter({ column: 'timestamp', range: resolved })
  const tcDf = buildDateFilter({ column: 'ts', range: resolved })

  // Source 1: OTEL events
  const otelRows = db
    .prepare(`
    SELECT mcp_tool_name AS tool,
           COUNT(*) AS call_count,
           AVG(tool_duration_ms) AS avg_ms,
           MAX(tool_duration_ms) AS max_ms,
           SUM(CASE WHEN tool_success = 0 THEN 1 ELSE 0 END) AS errors
    FROM otel_events
    WHERE event_name = 'tool_result'
      AND mcp_server_name = ?
      AND mcp_tool_name IS NOT NULL
      ${otelDf.clause ? `AND ${otelDf.clause}` : ''}
    GROUP BY mcp_tool_name
  `)
    .all(server, ...otelDf.bindings) as Array<{
    tool: string
    call_count: number
    avg_ms: number | null
    max_ms: number | null
    errors: number
  }>

  if (otelRows.length > 0) {
    return otelRows.map((r) => ({
      tool: r.tool,
      callCount: r.call_count,
      p50Ms: r.avg_ms, // approximation when percentile data isn't available
      p95Ms: null,
      maxMs: r.max_ms,
      errorRate: r.call_count > 0 ? r.errors / r.call_count : 0,
    }))
  }

  // Source 2: tool_calls
  const prefix = `mcp__${server}__`
  const jsonlRows = db
    .prepare(`
    SELECT
      substr(tool_name, ?) AS tool,
      COUNT(*) AS call_count,
      AVG(duration_ms) AS avg_ms,
      MAX(duration_ms) AS max_ms,
      SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS errors
    FROM tool_calls
    WHERE tool_name LIKE ?
      ${tcDf.clause ? `AND ${tcDf.clause}` : ''}
    GROUP BY tool
  `)
    .all(prefix.length + 1, `${prefix}%`, ...tcDf.bindings) as typeof otelRows

  return jsonlRows.map((r) => ({
    tool: r.tool,
    callCount: r.call_count,
    p50Ms: r.avg_ms,
    p95Ms: null,
    maxMs: r.max_ms,
    errorRate: r.call_count > 0 ? r.errors / r.call_count : 0,
  }))
}
