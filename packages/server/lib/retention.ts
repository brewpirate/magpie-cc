import { z } from 'zod'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'
import { config } from '../config'

/**
 * Row schema for the post-delete row-count probe. SQLite's
 * `changes()` function returns the row count from the most recent
 * statement executed on the connection — usable because the DELETE and
 * the SELECT changes() run inside the same `execWrite` transaction.
 */
const ChangesRowSchema = z.object({ n: z.number().int() })

/**
 * Deletes rows from `otel_events` and `tool_calls` older than the configured
 * retention windows. Returns the number of rows deleted per table for
 * observability logging.
 */
export function runRetention(db: SqliteAdapter): {
  otelDeleted: number
  toolCallsDeleted: number
} {
  const deleteOldOtelEvents = defineQuery({
    db,
    params: z.object({ days: z.number().int() }),
    result: z.object({}),
    sql: "DELETE FROM otel_events WHERE received_at < datetime('now', '-' || $days || ' days')",
  })
  const deleteOldToolCalls = defineQuery({
    db,
    params: z.object({ days: z.number().int() }),
    result: z.object({}),
    sql: "DELETE FROM tool_calls WHERE ts < datetime('now', '-' || $days || ' days')",
  })
  const probeLastChanges = defineQuery({
    db,
    params: z.object({}),
    result: ChangesRowSchema,
    sql: 'SELECT changes() AS n',
  })

  const otelDays = config.retentionOtelDays
  const toolCallsDays = config.retentionToolCallsDays

  let otelDeleted = 0
  let toolCallsDeleted = 0

  if (otelDays > 0) {
    execWrite(db, () => {
      deleteOldOtelEvents.run({ days: otelDays })
      otelDeleted = probeLastChanges.one({})?.n ?? 0
    })
  }

  if (toolCallsDays > 0) {
    execWrite(db, () => {
      deleteOldToolCalls.run({ days: toolCallsDays })
      toolCallsDeleted = probeLastChanges.one({})?.n ?? 0
    })
  }

  return { otelDeleted, toolCallsDeleted }
}
