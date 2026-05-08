import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { migrateAddColumn, migrateDropColumn } from 'zqlite'
import { SCHEMA_DDL } from './schema'

const DEFAULT_DB_PATH = './data/command-centre.db'

let _db: Database | null = null

/**
 * Returns the process-wide SQLite singleton, creating and configuring it on
 * first call. Sets WAL mode, normal sync, busy timeout, and foreign keys, then
 * applies the full schema DDL so callers never need to think about init order.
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
 * Applies the full DDL from {@link SCHEMA_DDL} and runs all additive column
 * migrations. Safe to call on an existing database — every statement is
 * idempotent (`CREATE TABLE IF NOT EXISTS`, existence-checked `ALTER TABLE`).
 */
export function initSchema(db: Database): void {
  for (const ddl of SCHEMA_DDL) {
    db.exec(ddl)
  }
  // Additive migrations for existing databases
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'priority',
    definition: "TEXT NOT NULL DEFAULT 'medium'",
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'quadrant',
    definition: 'TEXT',
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'requires_approval',
    definition: 'INTEGER NOT NULL DEFAULT 0',
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'risk_level',
    definition: "TEXT NOT NULL DEFAULT 'low'",
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'dry_run',
    definition: 'INTEGER NOT NULL DEFAULT 0',
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'execution_mode',
    definition: "TEXT NOT NULL DEFAULT 'stream'",
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'assigned_skill',
    definition: 'TEXT',
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'approved_at',
    definition: 'TEXT',
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'duration_ms',
    definition: 'INTEGER',
  })
  migrateAddColumn({
    db,
    table: 'ops_tasks',
    column: 'output_summary',
    definition: 'TEXT',
  })
  migrateAddColumn({
    db,
    table: 'subagent_sessions',
    column: 'model',
    definition: 'TEXT',
  })
  migrateAddColumn({
    db,
    table: 'subagent_sessions',
    column: 'cost_usd',
    definition: 'REAL',
  })
  migrateAddColumn({
    db,
    table: 'subagent_sessions',
    column: 'file_mtime_ms',
    definition: 'REAL NOT NULL DEFAULT 0',
  })
  // Backfill output_summary from legacy result_summary, then drop the legacy
  // column. The WHERE guard makes the backfill idempotent so the helper is
  // safe to retry; once result_summary is gone migrateDropColumn no-ops.
  migrateDropColumn({
    db,
    table: 'ops_tasks',
    column: 'result_summary',
    backfill: `UPDATE ops_tasks SET output_summary = result_summary
               WHERE output_summary IS NULL AND result_summary IS NOT NULL`,
  })
}

/**
 * Creates an in-memory SQLite database with the full schema applied.
 * Use in tests to avoid touching the filesystem.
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
