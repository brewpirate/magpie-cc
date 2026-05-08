import type { SqliteAdapter } from './types'

/**
 * Wraps a write in `BEGIN IMMEDIATE` so concurrent writers queue on the
 * reserved lock rather than racing and failing with SQLITE_BUSY mid-statement.
 *
 * Required when multiple async paths write to the same WAL-mode database.
 * Uses explicit `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` rather than the
 * driver's `.transaction()` helper so the IMMEDIATE isolation level is
 * guaranteed regardless of driver defaults.
 *
 * @param db - The SQLite database connection
 * @param fn - Synchronous write operations to execute atomically
 * @returns The return value of `fn`
 */
export function execWrite<T>(db: SqliteAdapter, fn: () => T): T {
  db.prepare('BEGIN IMMEDIATE').run()
  try {
    const result = fn()
    db.prepare('COMMIT').run()
    return result
  } catch (error) {
    try {
      db.prepare('ROLLBACK').run()
    } catch (_rollbackError) {
      // ROLLBACK failed — the connection is likely broken; re-throw the original error
    }
    throw error
  }
}
