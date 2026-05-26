import { nowIso } from '@helios/core'
import { z } from 'zod'
import { defineQuery, execWrite, type SqliteAdapter } from 'zqlite'

const SystemStateValueRowSchema = z.object({ value: z.string().nullable() })

/**
 * Reads a value from the `system_state` KV table.
 * Returns `null` when the key is absent or stored as an empty string.
 */
export function readSystemStateValue(
  db: SqliteAdapter,
  key: string,
): string | null {
  const findValueByKey = defineQuery({
    db,
    params: z.object({ key: z.string() }),
    result: SystemStateValueRowSchema,
    sql: 'SELECT value FROM system_state WHERE key = $key',
  })
  const row = findValueByKey.one({ key })
  if (!row) return null
  return row.value === '' || row.value === null ? null : row.value
}

/**
 * Upserts a value into the `system_state` KV table.
 * Pass an empty string to logically clear a key without deleting the row.
 */
export function writeSystemStateValue(
  db: SqliteAdapter,
  key: string,
  value: string,
): void {
  const upsertSystemState = defineQuery({
    db,
    params: z.object({
      key: z.string(),
      value: z.string(),
      updated_at: z.iso.datetime(),
    }),
    result: z.object({}),
    sql: 'INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES ($key, $value, $updated_at)',
  })
  execWrite(db, () => {
    upsertSystemState.run({
      key,
      value,
      updated_at: nowIso(),
    })
  })
}
