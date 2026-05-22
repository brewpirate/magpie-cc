import type { Database } from 'bun:sqlite'
import { execWrite } from 'zqlite'
import { config } from '../config'
import { buildOlderThanFilter } from './date-range-filter'

export function runRetention(db: Database): {
  otelDeleted: number
  toolCallsDeleted: number
} {
  const otelDays = config.retentionOtelDays
  const toolCallsDays = config.retentionToolCallsDays

  let otelDeleted = 0
  let toolCallsDeleted = 0

  if (otelDays > 0) {
    const filter = buildOlderThanFilter({
      column: 'received_at',
      olderThanDays: otelDays,
    })
    const result = execWrite(db, () =>
      db
        .prepare(`DELETE FROM otel_events WHERE ${filter.clause}`)
        .run(...filter.bindings),
    )
    otelDeleted = result.changes
  }

  if (toolCallsDays > 0) {
    const filter = buildOlderThanFilter({
      column: 'ts',
      olderThanDays: toolCallsDays,
    })
    const result = execWrite(db, () =>
      db
        .prepare(`DELETE FROM tool_calls WHERE ${filter.clause}`)
        .run(...filter.bindings),
    )
    toolCallsDeleted = result.changes
  }

  return { otelDeleted, toolCallsDeleted }
}
