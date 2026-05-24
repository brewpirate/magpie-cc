import type { Database } from 'bun:sqlite'
import { z } from 'zod'
import {
  buildDateFilter,
  coerceRangeInput,
  parseRangeQuery,
} from './date-range-filter'

const ServerAggregateRowSchema = z.object({
  server: z.string().nullable(),
  total_calls: z.number().int(),
  error_count: z.number().nullable(),
  avg_ms: z.number().nullable(),
  last_seen: z.iso.datetime().nullable(),
})

const ToolAggregateRowSchema = z.object({
  tool: z.string().nullable(),
  call_count: z.number().int(),
  avg_ms: z.number().nullable(),
  max_ms: z.number().nullable(),
  errors: z.number().nullable(),
})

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
  const otelRows = z.array(ServerAggregateRowSchema).parse(
    db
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
      .all(...otelDf.bindings),
  )

  // Source 2: tool_calls JSONL pairing
  const jsonlRows = z.array(ServerAggregateRowSchema).parse(
    db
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
      .all(...tcDf.bindings),
  )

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

  return [...merged.values()].sort(
    (first, second) => (second.totalCalls ?? 0) - (first.totalCalls ?? 0),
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
  const otelRows = z.array(ToolAggregateRowSchema).parse(
    db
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
      .all(server, ...otelDf.bindings),
  )

  if (otelRows.length > 0) {
    return otelRows.map((row) => ({
      tool: row.tool ?? '',
      callCount: row.call_count,
      p50Ms: row.avg_ms, // approximation when percentile data isn't available
      p95Ms: null,
      maxMs: row.max_ms,
      errorRate: row.call_count > 0 ? (row.errors ?? 0) / row.call_count : 0,
    }))
  }

  // Source 2: tool_calls
  const prefix = `mcp__${server}__`
  const jsonlRows = z.array(ToolAggregateRowSchema).parse(
    db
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
      .all(prefix.length + 1, `${prefix}%`, ...tcDf.bindings),
  )

  return jsonlRows.map((row) => ({
    tool: row.tool ?? '',
    callCount: row.call_count,
    p50Ms: row.avg_ms,
    p95Ms: null,
    maxMs: row.max_ms,
    errorRate: row.call_count > 0 ? (row.errors ?? 0) / row.call_count : 0,
  }))
}
