import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { migrate } from 'zqlite'
import { baseline } from './migrations/001_baseline'
import { sessionOverridesTags } from './migrations/002_session_overrides_tags'
import { struggleLabels } from './migrations/003_struggle_labels'
import { signalLabels } from './migrations/004_signal_labels'
import { lastEventTs } from './migrations/005_last_event_ts'
import { sessionForkLineage } from './migrations/006_session_fork_lineage'
import { sessionGitBranches } from './migrations/007_session_git_branches'
import { sessionPrs } from './migrations/008_session_prs'
import { sessionLifecycleCounts } from './migrations/009_session_lifecycle_counts'

/**
 * Default on-disk path for the SQLite database. Overridable via the
 * `CC_DB_PATH` environment variable. Resolved (to absolute) inside
 * {@link getDb}.
 */
export const DEFAULT_DB_PATH = './data/command-centre.db'

/**
 * Versioned migrations applied in order on every {@link initSchema} call.
 * `zqlite.migrate` tracks applied versions in `schema_version` and skips
 * anything already at or below the current version. Append new migrations
 * here as `00N_<name>.ts` modules.
 */
const migrations = [
  baseline,
  sessionOverridesTags,
  struggleLabels,
  signalLabels,
  lastEventTs,
  sessionForkLineage,
  sessionGitBranches,
  sessionPrs,
  sessionLifecycleCounts,
]

let _db: Database | null = null

/**
 * Returns the process-wide SQLite singleton, creating and configuring it on
 * first call. Sets WAL mode, normal sync, busy timeout, and foreign keys, then
 * applies pending migrations so callers never need to think about init order.
 *
 * Path: `CC_DB_PATH` env var if set, otherwise {@link DEFAULT_DB_PATH}. The
 * value is resolved to absolute and the parent directory is created if
 * missing — operators can drop the DB anywhere without having to mkdir first.
 */
export function getDb(): Database {
  if (_db) return _db
  const dbPath = resolve(process.env.CC_DB_PATH ?? DEFAULT_DB_PATH)
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new Database(dbPath, { create: true })
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = NORMAL')
  db.exec('PRAGMA busy_timeout = 5000')
  db.exec('PRAGMA foreign_keys = ON')
  initSchema(db)
  _db = db
  return db
}

/**
 * Runs every pending versioned migration via `zqlite.migrate`. The baseline
 * migration captures the schema as a list of idempotent `CREATE TABLE/INDEX
 * IF NOT EXISTS` statements, so existing DBs apply it as a no-op and fresh
 * DBs get the full schema in one shot. `schema_version` tracks what's
 * applied; subsequent calls skip anything already at the recorded version.
 */
export function initSchema(db: Database): void {
  migrate(db, migrations)
}

/**
 * Creates an in-memory SQLite database with the full schema applied.
 * Use in tests to avoid touching the filesystem.
 *
 * Note: `foreign_keys` is **not** enabled here, unlike {@link getDb}. Most
 * tests don't exercise FK behaviour and the looser default keeps fixture
 * setup terse. If a test needs FK enforcement, run
 * `db.exec('PRAGMA foreign_keys = ON')` after the call.
 */
export function newMemoryDb(): Database {
  const db = new Database(':memory:')
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA busy_timeout = 5000')
  initSchema(db)
  return db
}

/**
 * Closes and clears the process-wide DB singleton. Test-only — never call
 * from production code or you will tear down the live connection mid-request.
 */
export function _resetForTests(): void {
  _db?.close()
  _db = null
}
