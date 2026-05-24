import { CREATE_SESSION_PRS_DDL, SESSION_PRS_INDEX_DDL } from '@helios/core'
import { type Migration, migrateAddColumn, type SqliteAdapter } from 'zqlite'

/**
 * Adds the `session_prs` table for issue #179 — one row per unique pull
 * request a session referenced via JSONL `pr-link` events (`prNumber` /
 * `prRepository` / `prUrl`). Surfaced in the v5 header's PRs facts row
 * as state-less `#NNN` pills.
 *
 * Also adds `sessions.prs_scanned` — a sentinel flipped to 1 once a
 * session's JSONL has been examined for PR events. Without it the
 * backfill (`backfillPrsIfMissing`) would re-scan the full file every
 * sync cycle for the majority of sessions that legitimately have zero
 * PRs (a `NOT EXISTS session_prs` gate alone never goes false for them).
 *
 * Idempotent — `CREATE TABLE/INDEX IF NOT EXISTS` plus `migrateAddColumn`
 * (no-op if the column already exists). Existing rows backfill on next
 * sync.
 */
export const sessionPrs: Migration = {
  version: 8,
  up: (db: SqliteAdapter): void => {
    db.prepare(CREATE_SESSION_PRS_DDL).run()
    for (const indexDdl of SESSION_PRS_INDEX_DDL) {
      db.prepare(indexDdl).run()
    }
    migrateAddColumn({
      db,
      table: 'sessions',
      column: 'prs_scanned',
      definition: 'INTEGER NOT NULL DEFAULT 0',
    })
  },
}
