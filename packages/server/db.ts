import { Database } from 'bun:sqlite'
import { ensureDirSync } from '@helios/core/fs'
import { dirname } from 'node:path'
import { configureZqliteAdapter, type Migration, migrate } from 'zqlite'
import { DEFAULT_DB_PATH as CONFIG_DEFAULT_DB_PATH, config } from './config'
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
 * {@link getDb}. Re-exported from `./config` so server-internal callers
 * have a single import surface for env-derived paths.
 */
export const DEFAULT_DB_PATH: string = CONFIG_DEFAULT_DB_PATH

/**
 * Versioned migrations applied in order on every {@link initSchema} call.
 * `zqlite.migrate` tracks applied versions in `schema_version` and skips
 * anything already at or below the current version. Append new migrations
 * here as `00N_<name>.ts` modules.
 */
const migrations: Migration[] = [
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

/**
 * Holds the process-wide SQLite singleton once {@link getDb} opens it. Null
 * until first call. This is the one sanctioned piece of module-level mutable
 * state in the codebase (per the dependency-injection rule) — the connection
 * is process-global by design.
 */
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
  const dbPath = config.dbPath
  ensureDirSync(dirname(dbPath))
  const db = new Database(dbPath, { create: true })
  configureZqliteAdapter(db, { foreignKeys: true })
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
  // Tests deliberately leave foreign_keys OFF; see the function-level
  // doc comment for the rationale.
  configureZqliteAdapter(db)
  initSchema(db)
  return db
}
