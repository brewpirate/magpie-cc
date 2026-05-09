import type { Database } from 'bun:sqlite'
import { z } from 'zod'

const SystemStateValueRowSchema = z.object({ value: z.string().nullable() })

/**
 * Reads a value from the `system_state` KV table.
 * Returns `null` when the key is absent or stored as an empty string.
 */
export function readSystemStateValue(db: Database, key: string): string | null {
  const raw = db.prepare(`SELECT value FROM system_state WHERE key=?`).get(key)
  if (!raw) return null
  const value = SystemStateValueRowSchema.parse(raw).value
  return value === '' || value === null ? null : value
}

/**
 * Upserts a value into the `system_state` KV table.
 * Pass an empty string to logically clear a key without deleting the row.
 */
export function writeSystemStateValue(
  db: Database,
  key: string,
  value: string,
): void {
  db.prepare(
    `INSERT OR REPLACE INTO system_state (key, value, updated_at) VALUES (?, ?, ?)`,
  ).run(key, value, new Date().toISOString())
}
