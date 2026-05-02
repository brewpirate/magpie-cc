import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { SCHEMA_DDL } from './schema'

const DEFAULT_DB_PATH = './data/command-centre.db'

let _db: Database | null = null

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

export function initSchema(db: Database): void {
  for (const ddl of SCHEMA_DDL) {
    db.exec(ddl)
  }
  // Additive migrations for existing databases
  migrateAddColumn(
    db,
    'ops_tasks',
    'priority',
    "TEXT NOT NULL DEFAULT 'medium'",
  )
  migrateAddColumn(db, 'ops_tasks', 'quadrant', 'TEXT')
  migrateAddColumn(
    db,
    'ops_tasks',
    'requires_approval',
    'INTEGER NOT NULL DEFAULT 0',
  )
  migrateAddColumn(db, 'ops_tasks', 'risk_level', "TEXT NOT NULL DEFAULT 'low'")
  migrateAddColumn(db, 'ops_tasks', 'dry_run', 'INTEGER NOT NULL DEFAULT 0')
  migrateAddColumn(
    db,
    'ops_tasks',
    'execution_mode',
    "TEXT NOT NULL DEFAULT 'stream'",
  )
  migrateAddColumn(db, 'ops_tasks', 'assigned_skill', 'TEXT')
  migrateAddColumn(db, 'ops_tasks', 'approved_at', 'TEXT')
  migrateAddColumn(db, 'ops_tasks', 'duration_ms', 'INTEGER')
  migrateAddColumn(db, 'ops_tasks', 'output_summary', 'TEXT')
  migrateAddColumn(db, 'notification_log', 'snoozed_until', 'TEXT')
  // subagent_sessions late-add columns (only run if the table already exists)
  migrateAddColumn(db, 'subagent_sessions', 'model', 'TEXT')
  migrateAddColumn(db, 'subagent_sessions', 'cost_usd', 'REAL')
  migrateAddColumn(
    db,
    'subagent_sessions',
    'file_mtime_ms',
    'REAL NOT NULL DEFAULT 0',
  )
  migrateDropResultSummary(db)
}

/**
 * Backfill `output_summary` from the legacy `result_summary` column on
 * existing DBs, then drop `result_summary`. Idempotent — no-op once dropped.
 */
function migrateDropResultSummary(db: Database): void {
  const cols = db.query(`PRAGMA table_info(ops_tasks)`).all() as Array<{
    name: string
  }>
  if (!cols.some((c) => c.name === 'result_summary')) return
  db.exec(
    `UPDATE ops_tasks SET output_summary = result_summary
     WHERE output_summary IS NULL AND result_summary IS NOT NULL`,
  )
  db.exec(`ALTER TABLE ops_tasks DROP COLUMN result_summary`)
}

/**
 * Idempotent column add. Used by future migrations; harmless if column exists.
 */
export function migrateAddColumn(
  db: Database,
  table: string,
  column: string,
  type: string,
): void {
  const cols = db.query(`PRAGMA table_info(${table})`).all() as Array<{
    name: string
  }>
  if (cols.some((c) => c.name === column)) return
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
}

/**
 * Wrap a write in BEGIN IMMEDIATE so concurrent writers serialize on the
 * reserved-lock instead of failing with SQLITE_BUSY mid-statement.
 *
 * Why: sync loop, OTEL ingest, and (Phase 2) dispatcher all write. Without
 * this, "database is locked" surfaces under load even with WAL.
 */
export function execWrite<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {}
    throw err
  }
}

// For tests: an in-memory DB with the same schema applied.
export function newMemoryDb(): Database {
  const db = new Database(':memory:')
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA busy_timeout = 5000')
  initSchema(db)
  return db
}

// For tests: reset the singleton (do not call from production code).
export function _resetForTests(): void {
  _db?.close()
  _db = null
}
