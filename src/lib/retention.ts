import type { Database } from 'bun:sqlite'
import { execWrite } from '../db'

export function runRetention(db: Database): {
  otelDeleted: number
  toolCallsDeleted: number
} {
  const otelDays = parseInt(process.env.CC_RETENTION_OTEL_DAYS ?? '0', 10)
  const toolCallsDays = parseInt(
    process.env.CC_RETENTION_TOOL_CALLS_DAYS ?? '0',
    10,
  )

  let otelDeleted = 0
  let toolCallsDeleted = 0

  if (otelDays > 0) {
    const result = execWrite(db, () =>
      db
        .prepare(
          `DELETE FROM otel_events WHERE DATE(received_at, 'localtime') < DATE('now', '-${otelDays - 1} days', 'localtime')`,
        )
        .run(),
    )
    otelDeleted = result.changes
  }

  if (toolCallsDays > 0) {
    const result = execWrite(db, () =>
      db
        .prepare(
          `DELETE FROM tool_calls WHERE DATE(ts, 'localtime') < DATE('now', '-${toolCallsDays - 1} days', 'localtime')`,
        )
        .run(),
    )
    toolCallsDeleted = result.changes
  }

  return { otelDeleted, toolCallsDeleted }
}
