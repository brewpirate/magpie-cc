import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { coerceRangeInput, parseRangeQuery } from './date-range-filter'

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

/**
 * Aggregate statistics for one MCP server over a range. Computed from the
 * `mcp_stats` table joined against tool-call latency rows; consumed by the
 * dashboard MCP panel's per-server card.
 */
export interface McpServerStats {
  server: string
  totalCalls: number
  errorCount: number
  avgLatencyMs: number | null
  p95LatencyMs: number | null
  lastSeen: string | null
}

/**
 * Aggregate statistics for one MCP tool (server scoped) — latency
 * percentiles, call counts, error rate. Mirrors {@link McpServerStats}
 * at the tool granularity for the per-tool drill-down view.
 */
export interface McpToolStats {
  tool: string
  callCount: number
  p50Ms: number | null
  p95Ms: number | null
  maxMs: number | null
  errorRate: number
}

/**
 * Date-range predicates use NULL-guard params instead of dynamic SQL
 * fragments via buildDateFilter — the `ResolvedRange` already exposes
 * `fromIso` / `toIso` as nullable, so we pass them through directly and let
 * the static SQL short-circuit when both are null (the `'all'` preset).
 * This is the same insight that closed Gap #1 (dispatcher-reconcile's
 * `result.changes` use case via UPDATE … RETURNING) — the existing API
 * handles the case without needing an extension.
 */

const DateRangeParams = z.object({
  from_iso: z.string().nullable(),
  to_iso: z.string().nullable(),
})

/**
 * Returns per-server aggregates using three sources in priority order:
 * 1. otel_events with mcp_server_name (precise, from OTEL_LOG_TOOL_DETAILS=1)
 * 2. tool_calls with mcp__<server>__<tool> naming (JSONL pairing)
 * 3. mcp_stats table (from manual measure run)
 */
export function getMcpServers(
  db: SqliteAdapter,
  range: string,
): McpServerStats[] {
  const findOtelServerAggregates = defineQuery({
    db,
    params: DateRangeParams,
    result: ServerAggregateRowSchema,
    sql: `
      SELECT mcp_server_name AS server,
             COUNT(*) AS total_calls,
             SUM(CASE WHEN tool_success = 0 THEN 1 ELSE 0 END) AS error_count,
             AVG(tool_duration_ms) AS avg_ms,
             MAX(timestamp) AS last_seen
      FROM otel_events
      WHERE event_name = 'tool_result'
        AND mcp_server_name IS NOT NULL
        AND mcp_server_name != ''
        AND ($from_iso IS NULL OR timestamp >= $from_iso)
        AND ($to_iso IS NULL OR timestamp <= $to_iso)
      GROUP BY mcp_server_name
    `,
  })

  const findToolCallServerAggregates = defineQuery({
    db,
    params: DateRangeParams,
    result: ServerAggregateRowSchema,
    sql: `
      SELECT
        substr(tool_name, 6, instr(substr(tool_name, 6), '__') - 1) AS server,
        COUNT(*) AS total_calls,
        SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS error_count,
        AVG(duration_ms) AS avg_ms,
        MAX(timestamp) AS last_seen
      FROM tool_calls
      WHERE tool_name LIKE 'mcp__%'
        AND ($from_iso IS NULL OR timestamp >= $from_iso)
        AND ($to_iso IS NULL OR timestamp <= $to_iso)
      GROUP BY server
      HAVING server IS NOT NULL AND server != ''
    `,
  })

  const resolved = parseRangeQuery(coerceRangeInput(range))
  const dateRangeBindings = {
    from_iso: resolved.fromIso,
    to_iso: resolved.toIso,
  }

  const otelRows = findOtelServerAggregates.all(dateRangeBindings)
  const jsonlRows = findToolCallServerAggregates.all(dateRangeBindings)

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

/**
 * Bind params for the otel_events per-tool query: the date-range window plus
 * the MCP server name to scope to. The precise source (Claude Code emits these
 * only with `OTEL_LOG_TOOL_DETAILS=1`).
 */
const OtelToolStatsParams = DateRangeParams.extend({
  server: z.string(),
})

/**
 * Bind params for the tool_calls fallback query: the date-range window plus the
 * `mcp__<server>__` prefix length and LIKE pattern used to strip the prefix and
 * match rows for one server when otel_events has no data.
 */
const ToolCallToolStatsParams = DateRangeParams.extend({
  prefix_len: z.number().int(),
  prefix_like: z.string(),
})

/**
 * Options for {@link getMcpToolStats}. Bundled as an `*Opts` object per
 * `options-objects.md` because the function takes 3 parameters; `db` is
 * the active connection, `server` is the MCP server name to drill into,
 * and `range` is one of the `RangePreset` values (or `'all'`) — passed
 * through `coerceRangeInput` so unknown values fall back to the `'7d'`
 * default rather than throwing.
 */
export interface GetMcpToolStatsOpts {
  db: SqliteAdapter
  server: string
  range: string
}

/**
 * Returns per-tool aggregates for a single MCP server, mirroring
 * {@link getMcpServers}'s two-source priority but at one level deeper
 * (tools within a server instead of servers across all tools):
 *
 * 1. **otel_events** with `mcp_server_name = $server` and a non-null
 *    `mcp_tool_name` — the precise source, emitted by Claude Code when
 *    `OTEL_LOG_TOOL_DETAILS=1` is set. If this source returns any rows,
 *    it wins outright; no merge with the fallback.
 * 2. **tool_calls** with names matching `mcp__<server>__%` — the JSONL
 *    pairing fallback used when otel_events has no records for this
 *    server (e.g. the operator hasn't enabled OTLP yet).
 *
 * Returns an empty array when neither source has any matching tools.
 *
 * `p95Ms` is always `null` — the underlying SQL produces avg + max but
 * not percentiles. `p50Ms` is approximated as `avg_ms` when percentile
 * data isn't available.
 */
export function getMcpToolStats(opts: GetMcpToolStatsOpts): McpToolStats[] {
  const { db, server, range } = opts
  const findOtelToolAggregates = defineQuery({
    db,
    params: OtelToolStatsParams,
    result: ToolAggregateRowSchema,
    sql: `
      SELECT mcp_tool_name AS tool,
             COUNT(*) AS call_count,
             AVG(tool_duration_ms) AS avg_ms,
             MAX(tool_duration_ms) AS max_ms,
             SUM(CASE WHEN tool_success = 0 THEN 1 ELSE 0 END) AS errors
      FROM otel_events
      WHERE event_name = 'tool_result'
        AND mcp_server_name = $server
        AND mcp_tool_name IS NOT NULL
        AND ($from_iso IS NULL OR timestamp >= $from_iso)
        AND ($to_iso IS NULL OR timestamp <= $to_iso)
      GROUP BY mcp_tool_name
    `,
  })

  const findToolCallToolAggregates = defineQuery({
    db,
    params: ToolCallToolStatsParams,
    result: ToolAggregateRowSchema,
    sql: `
      SELECT
        substr(tool_name, $prefix_len) AS tool,
        COUNT(*) AS call_count,
        AVG(duration_ms) AS avg_ms,
        MAX(duration_ms) AS max_ms,
        SUM(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) AS errors
      FROM tool_calls
      WHERE tool_name LIKE $prefix_like
        AND ($from_iso IS NULL OR timestamp >= $from_iso)
        AND ($to_iso IS NULL OR timestamp <= $to_iso)
      GROUP BY tool
    `,
  })

  const resolved = parseRangeQuery(coerceRangeInput(range))

  const otelRows = findOtelToolAggregates.all({
    server,
    from_iso: resolved.fromIso,
    to_iso: resolved.toIso,
  })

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

  const prefix = `mcp__${server}__`
  const jsonlRows = findToolCallToolAggregates.all({
    prefix_len: prefix.length + 1,
    prefix_like: `${prefix}%`,
    from_iso: resolved.fromIso,
    to_iso: resolved.toIso,
  })

  return jsonlRows.map((row) => ({
    tool: row.tool ?? '',
    callCount: row.call_count,
    p50Ms: row.avg_ms,
    p95Ms: null,
    maxMs: row.max_ms,
    errorRate: row.call_count > 0 ? (row.errors ?? 0) / row.call_count : 0,
  }))
}
