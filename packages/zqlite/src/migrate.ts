import {
  ColumnTypeMismatchError,
  DuplicateMigrationVersionError,
  InvalidColumnDefinitionError,
  InvalidIdentifierError,
  MissingTableError,
} from './errors'
import { VALID_IDENTIFIER } from './identifiers'
import type { SqliteAdapter } from './types'

/**
 * A single versioned migration step. `up` is any SQL statement — typically
 * a DDL string produced by {@link zodToSqliteDDL} or a hand-written
 * `ALTER TABLE`.
 */
export interface Migration {
  version: number
  up: string
}

/**
 * Applies pending migrations in version order, each wrapped in a transaction.
 * Creates a `schema_version` table on first run to track applied versions.
 * Safe to call on every startup — already-applied versions are skipped.
 *
 * Prefer this for greenfield tables. Use {@link migrateAddColumn} for additive
 * changes to existing live tables where you cannot afford downtime.
 *
 * @param db - The SQLite database connection
 * @param migrations - Ordered list of migration steps; gaps in version numbers
 * are allowed but versions must be monotonically increasing
 */
export function migrate(db: SqliteAdapter, migrations: Migration[]): void {
  db.prepare(
    'CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY)',
  ).run()
  const versionResult = db
    .prepare('SELECT MAX(version) as v FROM schema_version')
    .get() as { v: number | null } | null
  const current = versionResult?.v ?? 0

  const sorted = [...migrations].sort((a, b) => a.version - b.version)
  for (let index = 1; index < sorted.length; index++) {
    if (sorted[index]!.version === sorted[index - 1]!.version) {
      throw new DuplicateMigrationVersionError(sorted[index]!.version)
    }
  }

  for (const migration of sorted) {
    if (migration.version <= current) continue
    db.transaction(() => {
      db.prepare(migration.up).run()
      db.prepare('INSERT INTO schema_version (version) VALUES ($v)').run({
        $v: migration.version,
      })
    })()
  }
}

/**
 * Idempotent column add. Checks `PRAGMA table_info` before altering — harmless
 * to call repeatedly if the column already exists.
 *
 * Use for additive migrations on existing live databases where {@link migrate}
 * version tracking is not in place, or as a supplement to it.
 *
 * @param opts.db - The SQLite database connection
 * @param opts.table - Table to alter; validated against `[a-zA-Z_][a-zA-Z0-9_]*`
 * @param opts.column - Column name to add; validated against the same pattern
 * @param opts.definition - Full SQL column definition, e.g. `"TEXT NOT NULL DEFAULT 'x'"`.
 *   **Must be a developer-controlled literal.** Never pass user-supplied input here;
 *   the value is interpolated directly into DDL SQL without further escaping.
 *   Strings containing `;` are rejected to block the most obvious injection vector,
 *   but that guard is a backstop — not a substitute for keeping this argument trusted.
 *
 * @throws {@link InvalidIdentifierError} when `table` or `column` fails identifier validation
 * @throws {@link InvalidColumnDefinitionError} when `definition` contains `;`
 * @throws {@link MissingTableError} when the target table does not exist —
 *   surfaces typo'd table names immediately rather than silently no-op'ing
 *   and failing later at query time
 * @throws {@link ColumnTypeMismatchError} when the column already exists but
 *   its declared SQLite type differs from the leading type token of the new
 *   `definition`. Only the leading type is compared as a raw uppercased
 *   token; constraint differences (NOT NULL, DEFAULT, COLLATE) and SQLite
 *   type-affinity equivalence (e.g. `VARCHAR(255)` vs `TEXT`) are not detected.
 */
export function migrateAddColumn(opts: {
  db: SqliteAdapter
  table: string
  column: string
  definition: string
}): void {
  const { db, table, column, definition } = opts

  if (!VALID_IDENTIFIER.test(table))
    throw new InvalidIdentifierError('table', table)
  if (!VALID_IDENTIFIER.test(column))
    throw new InvalidIdentifierError('column', column)
  if (definition.includes(';'))
    throw new InvalidColumnDefinitionError(definition)

  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string
    type: string
  }[]
  if (columns.length === 0) {
    throw new MissingTableError(table, 'add column')
  }

  const existing = columns.find((col) => col.name === column)
  if (existing) {
    const expectedType = leadingType(definition)
    const actualType = leadingType(existing.type)
    if (
      expectedType !== '' &&
      actualType !== '' &&
      expectedType !== actualType
    ) {
      throw new ColumnTypeMismatchError({
        table,
        column,
        expectedType,
        actualType,
      })
    }
    return
  }

  db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run()
}

/**
 * Extracts the leading type token from a SQL column declaration, normalised
 * to upper case. Used by {@link migrateAddColumn} to detect type drift when
 * the column already exists. Constraint-bearing tokens (`NOT`, `DEFAULT`,
 * etc.) never appear first in a valid declaration, so taking the first
 * whitespace-separated token is sufficient.
 */
function leadingType(declaration: string): string {
  return declaration.trim().split(/\s+/)[0]?.toUpperCase() ?? ''
}

/**
 * Idempotent column drop with optional backfill. Mirrors {@link migrateAddColumn}
 * for the inverse operation. When a `backfill` SQL is provided it runs before
 * the drop, typically to copy the column being dropped into a replacement
 * column.
 *
 * Order matters and is load-bearing for idempotency:
 * 1. Verify the table exists (throws {@link MissingTableError} otherwise).
 * 2. If the column is already gone, return — both backfill and drop are
 *    skipped. The backfill is meaningless without its source column, so
 *    re-running this helper after a successful drop is a clean no-op.
 * 3. Run `backfill` (if provided), then `ALTER TABLE … DROP COLUMN`.
 *
 * Atomicity: this helper does **not** wrap the backfill+drop in a transaction.
 * Callers that need atomicity should wrap the call in {@link execWrite}. If the
 * drop fails after a successful backfill, the data is already in its new
 * location and a retry is safe — the column-presence check on step 2 makes
 * the second attempt idempotent.
 *
 * Requires SQLite 3.35.0+ (March 2021) for `ALTER TABLE DROP COLUMN`. Bun's
 * bundled SQLite satisfies this; `better-sqlite3` users should verify their
 * system SQLite version.
 *
 * @param opts.db - The SQLite database connection
 * @param opts.table - Table to alter; validated against `[a-zA-Z_][a-zA-Z0-9_]*`
 * @param opts.column - Column to drop; validated against the same pattern
 * @param opts.backfill - Optional SQL run before the drop, typically an
 *   `UPDATE … WHERE new_col IS NULL` that copies this column into a
 *   replacement. Must be a developer-controlled literal — interpolated
 *   directly with no escaping. Idempotent backfills (with `WHERE` guards
 *   against double-application) make the whole helper safe to retry.
 *
 * @throws {@link InvalidIdentifierError} when `table` or `column` fails identifier validation
 * @throws {@link MissingTableError} when the target table does not exist
 */
export function migrateDropColumn(opts: {
  db: SqliteAdapter
  table: string
  column: string
  backfill?: string
}): void {
  const { db, table, column, backfill } = opts

  if (!VALID_IDENTIFIER.test(table))
    throw new InvalidIdentifierError('table', table)
  if (!VALID_IDENTIFIER.test(column))
    throw new InvalidIdentifierError('column', column)

  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string
  }[]
  if (columns.length === 0) {
    throw new MissingTableError(table, 'drop column')
  }
  if (!columns.some((col) => col.name === column)) return

  if (backfill !== undefined) {
    db.prepare(backfill).run()
  }
  db.prepare(`ALTER TABLE ${table} DROP COLUMN ${column}`).run()
}
