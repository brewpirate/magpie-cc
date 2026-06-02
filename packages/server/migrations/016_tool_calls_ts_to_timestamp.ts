import { type Migration, migrateRenameColumn, type SqliteAdapter } from 'zqlite'

/**
 * Renames the `tool_calls.ts` column to `tool_calls.timestamp` (issue #322,
 * the verbose-naming sweep). The original `ts` name was an SQL-brevity
 * abbreviation; the project's naming gate now treats the abbreviated property
 * key `ts` as a violation and is being promoted from warn to error, so the
 * column is renamed to the verbose `timestamp` to match the row schema in
 * `@helios/core/src/db/tables/tool-calls.ts`.
 *
 * Uses {@link migrateRenameColumn} (a guarded rename) rather than a bare
 * `ALTER TABLE ... RENAME COLUMN` because the baseline migration (001)
 * generates the `tool_calls` DDL *from* the row schema. Now that the row
 * schema already names the column `timestamp`, a fresh database is created
 * with `timestamp` directly and never has a `ts` column to rename — a bare
 * rename would fail there with "no such column: ts". The helper only renames
 * when the legacy `ts` column is present and `timestamp` is not, so it is a
 * clean no-op on a fresh DB and on a re-run. Routing through the zqlite helper
 * (instead of a raw `db.prepare`) keeps the migration inside the database
 * layer per database-access.md.
 *
 * SQLite's `ALTER TABLE ... RENAME COLUMN` automatically rewrites references
 * to the column inside dependent index definitions, so the existing
 * `idx_tool_calls_name_ts` index (which references the column) is updated in
 * place — no drop/recreate is required, and the index name itself is left
 * unchanged (the `_ts` suffix is cosmetic).
 */
export const toolCallsTsToTimestamp: Migration = {
  version: 16,
  up: (db: SqliteAdapter) =>
    migrateRenameColumn({
      db,
      table: 'tool_calls',
      from: 'ts',
      to: 'timestamp',
    }),
}
