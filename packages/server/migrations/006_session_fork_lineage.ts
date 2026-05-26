import { type Migration, migrateAddColumn, type SqliteAdapter } from 'zqlite'

/**
 * Adds `sessions.forked_from_session_id` and `sessions.forked_from_message_uuid`
 * for issue #175. Both nullable, both populated from the JSONL's top-level
 * `forkedFrom` object (which Claude Code writes on every line of a forked
 * session that was copied from its root at branch time — `/branch`,
 * `/rewind`, or `--fork-session`). The new index supports the
 * "list this session's branches" query without scanning the whole table.
 *
 * No data migration needed — the next `syncSessions` run reads each JSONL's
 * first event and populates the columns for existing rows. The columns
 * remain NULL until that sync runs.
 */
export const sessionForkLineage: Migration = {
  version: 6,
  up: [
    (db: SqliteAdapter) =>
      migrateAddColumn({
        db,
        table: 'sessions',
        column: 'forked_from_session_id',
        definition: 'TEXT',
      }),
    (db: SqliteAdapter) =>
      migrateAddColumn({
        db,
        table: 'sessions',
        column: 'forked_from_message_uuid',
        definition: 'TEXT',
      }),
    'CREATE INDEX IF NOT EXISTS idx_sessions_forked_from ON sessions(forked_from_session_id)',
  ],
}
