import { type Migration, migrateAddColumn, type SqliteAdapter } from 'zqlite'

/**
 * Adds within-session lifecycle counters (issue #176) — how many times a
 * session has been resumed, compacted, or cleared. Sourced from
 * `attachment.hookName` on `SessionStart` events in the JSONL (subtypes:
 * `SessionStart:resume`, `:compact`, `:clear`). Each is rendered on the
 * detail page as a small "resumed 3×, compacted 2×, cleared 1×" line.
 *
 * Also adds `lifecycle_scanned` — a sentinel matching the `prs_scanned`
 * pattern from migration 008. Without it the backfill would re-scan every
 * pre-009 session's full file on every sync cycle (counter columns all
 * default 0; can't distinguish "never scanned" from "scanned, found
 * nothing"). The sentinel flips to 1 on first scan and self-extinguishes
 * future backfill work for that session.
 *
 * Idempotent — `migrateAddColumn` no-ops if the column already exists.
 * Backfill on next sync via `backfillLifecycleCountsIfMissing`.
 */
export const sessionLifecycleCounts: Migration = {
  version: 9,
  up: (db: SqliteAdapter): void => {
    migrateAddColumn({
      db,
      table: 'sessions',
      column: 'resume_count',
      definition: 'INTEGER NOT NULL DEFAULT 0',
    })
    migrateAddColumn({
      db,
      table: 'sessions',
      column: 'compact_count',
      definition: 'INTEGER NOT NULL DEFAULT 0',
    })
    migrateAddColumn({
      db,
      table: 'sessions',
      column: 'clear_count',
      definition: 'INTEGER NOT NULL DEFAULT 0',
    })
    migrateAddColumn({
      db,
      table: 'sessions',
      column: 'lifecycle_scanned',
      definition: 'INTEGER NOT NULL DEFAULT 0',
    })
  },
}
