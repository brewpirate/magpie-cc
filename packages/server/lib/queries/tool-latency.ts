import { DurationRowSchema, ToolAggregateRowSchema } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'
import { type Range, rangeCutoffFor } from '../daybucket'

/** Median fractional rank — the p50 input to {@link percentile}. */
const P50 = 0.5
/** 95th-percentile fractional rank — the p95 input to {@link percentile}. */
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

/**
 * Pick the value at fractional position `p` from a sorted array. Returns
 * `null` for empty input. Clamps to the last element rather than overflowing.
 */
function percentile(
  sortedDurations: readonly number[],
  fraction: number,
): number | null {
  if (sortedDurations.length === 0) return null
  const index = Math.min(
    Math.floor(sortedDurations.length * fraction),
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
  db: SqliteAdapter,
  range: Range,
  cwd?: string,
): ToolLatencyResult {
  const { offsetDays, hoursWindow } = rangeCutoffFor(range)

  // Aggregate handles split by cwd shape. The JOIN-bearing variant can't be
  // NULL-guarded — SQLite would still join the table even when `$cwd` is
  // NULL, materialising the cross-product. A per-shape handle keeps the
  // join out of the no-filter path.
  const aggregateNoCwd = defineQuery({
    db,
    params: z.object({
      offset_days: z.number().int().nullable(),
      hours_window: z.number().int().nullable(),
    }),
    result: ToolAggregateRowSchema,
    sql: `SELECT tc.tool_name,
                 COUNT(*) AS call_count,
                 MAX(tc.duration_ms) AS max_ms,
                 SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count
          FROM tool_calls tc
          WHERE tc.duration_ms IS NOT NULL
            AND ($offset_days IS NULL OR DATE(tc.timestamp, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
            AND ($hours_window IS NULL OR tc.timestamp >= DATETIME('now', '-' || $hours_window || ' hours'))
          GROUP BY tc.tool_name`,
  })
  const aggregateForCwd = defineQuery({
    db,
    params: z.object({
      offset_days: z.number().int().nullable(),
      hours_window: z.number().int().nullable(),
      cwd: z.string(),
    }),
    result: ToolAggregateRowSchema,
    sql: `SELECT tc.tool_name,
                 COUNT(*) AS call_count,
                 MAX(tc.duration_ms) AS max_ms,
                 SUM(CASE WHEN tc.error IS NOT NULL THEN 1 ELSE 0 END) AS error_count
          FROM tool_calls tc
          JOIN sessions s USING (session_id)
          WHERE tc.duration_ms IS NOT NULL
            AND s.cwd = $cwd
            AND ($offset_days IS NULL OR DATE(tc.timestamp, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
            AND ($hours_window IS NULL OR tc.timestamp >= DATETIME('now', '-' || $hours_window || ' hours'))
          GROUP BY tc.tool_name`,
  })
  const durationsNoCwd = defineQuery({
    db,
    params: z.object({
      tool_name: z.string(),
      offset_days: z.number().int().nullable(),
      hours_window: z.number().int().nullable(),
    }),
    result: DurationRowSchema,
    sql: `SELECT tc.duration_ms FROM tool_calls tc
          WHERE tc.tool_name = $tool_name
            AND tc.duration_ms IS NOT NULL
            AND ($offset_days IS NULL OR DATE(tc.timestamp, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
            AND ($hours_window IS NULL OR tc.timestamp >= DATETIME('now', '-' || $hours_window || ' hours'))
          ORDER BY tc.duration_ms`,
  })
  const durationsForCwd = defineQuery({
    db,
    params: z.object({
      tool_name: z.string(),
      offset_days: z.number().int().nullable(),
      hours_window: z.number().int().nullable(),
      cwd: z.string(),
    }),
    result: DurationRowSchema,
    sql: `SELECT tc.duration_ms FROM tool_calls tc
          JOIN sessions s USING (session_id)
          WHERE tc.tool_name = $tool_name
            AND tc.duration_ms IS NOT NULL
            AND s.cwd = $cwd
            AND ($offset_days IS NULL OR DATE(tc.timestamp, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))
            AND ($hours_window IS NULL OR tc.timestamp >= DATETIME('now', '-' || $hours_window || ' hours'))
          ORDER BY tc.duration_ms`,
  })

  const aggregates =
    cwd !== undefined
      ? aggregateForCwd.all({
          offset_days: offsetDays,
          hours_window: hoursWindow,
          cwd,
        })
      : aggregateNoCwd.all({
          offset_days: offsetDays,
          hours_window: hoursWindow,
        })

  const tools: ToolLatencyRow[] = aggregates.map((tool) => {
    const durations = (
      cwd !== undefined
        ? durationsForCwd.all({
            tool_name: tool.tool_name,
            offset_days: offsetDays,
            hours_window: hoursWindow,
            cwd,
          })
        : durationsNoCwd.all({
            tool_name: tool.tool_name,
            offset_days: offsetDays,
            hours_window: hoursWindow,
          })
    ).map((row) => row.duration_ms)

    return {
      tool_name: tool.tool_name,
      call_count: tool.call_count,
      p50_ms: percentile(durations, P50),
      p95_ms: percentile(durations, P95),
      max_ms: tool.max_ms,
      error_rate: tool.call_count > 0 ? tool.error_count / tool.call_count : 0,
    }
  })

  tools.sort((first, second) => (second.p95_ms ?? 0) - (first.p95_ms ?? 0))
  return { tools }
}
