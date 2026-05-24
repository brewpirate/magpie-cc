import { type Migration, migrateAddColumn, type SqliteAdapter } from 'zqlite'

/**
 * Adds `sessions.last_event_ts` so the sync can track MAX(event timestamp)
 * separately from `ended_at` (issue #154). Previously the sync set
 * `ended_at = MAX(ts)` on every event, which made every live interactive
 * session look ended to the dashboard.
 *
 * Backfill copies the existing (max-ts-flavoured) `ended_at` into
 * `last_event_ts` so legacy rows retain their last-activity timestamp.
 * `ended_at` is **not** cleared here — operators must run
 * `packages/server/scripts/resync_sessions.ts` once to restore `ended_at`
 * to true-end semantics by re-processing every JSONL through the new
 * accumulator. Until that runs, legacy rows continue to display as
 * "ended" in the dashboard — acceptable cosmetic cost in exchange for
 * avoiding a heuristic clear that could wrongly null a legitimate
 * `claude -p` end. See plan and review V1 for the empirical rationale.
 */
export const lastEventTs: Migration = {
  version: 5,
  up: (db: SqliteAdapter): void => {
    migrateAddColumn({
      db,
      table: 'sessions',
      column: 'last_event_ts',
      definition: 'TEXT',
    })
    db.prepare(
      'UPDATE sessions SET last_event_ts = ended_at WHERE last_event_ts IS NULL AND ended_at IS NOT NULL',
    ).run()
  },
}
