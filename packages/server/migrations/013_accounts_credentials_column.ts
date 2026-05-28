import { type Migration, migrateAddColumn, type SqliteAdapter } from 'zqlite'

/**
 * Adds the `accounts.credentials` column to databases that applied migration
 * 010 in its original (pre-credentials-pivot) form (issue #306).
 *
 * Background: during development the `accounts` table briefly shipped as
 * metadata-only; migration 010 was then amended to include the `credentials`
 * blob. A DB that already recorded `schema_version = 10` skips the amended
 * 010 (migrations are version-gated), so it would be left without the column.
 * This migration backfills it. On a fresh DB — where 010 already created the
 * column — `migrateAddColumn` is a no-op (it checks `PRAGMA table_info` first),
 * so this is harmless and idempotent everywhere.
 *
 * Nullable TEXT: existing rows (if any) get NULL credentials, which the switch
 * handler already treats as "credentials not stored" (404) until re-imported.
 */
export const accountsCredentialsColumn: Migration = {
  version: 13,
  up: (db: SqliteAdapter): void => {
    migrateAddColumn({
      db,
      table: 'accounts',
      column: 'credentials',
      definition: 'TEXT',
    })
  },
}
