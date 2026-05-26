import type { z } from 'zod'
import { type SqliteBindable, serializeRow } from './serialize'
import { execWrite } from './transaction'
import type { SqliteAdapter, SqliteRunResult } from './types'

/**
 * Options for {@link defineWrite}. Mirrors `DefineQueryOptions` but omits the
 * row-result schema because writes do not return rows — they return
 * `{ changes, lastInsertRowid }` instead.
 *
 * `P` is constrained to `z.ZodObject` so params keys map cleanly onto named
 * SQL placeholders. A scalar params schema would bind every `$param` to NULL
 * at runtime — the type bound rules that out at the type level (same rule as
 * `defineQuery`).
 */
export interface DefineWriteOptions<P extends z.ZodObject<z.ZodRawShape>> {
  /** The SQLite database connection to prepare the statement against. */
  db: SqliteAdapter
  /** Zod schema for query parameters — validated before binding. */
  params: P
  /** The SQL statement. Use `$param` named placeholders matching `params` keys. */
  sql: string
}

/**
 * The shape returned by every write — both `.run` and `.runTx`. Mirrors the
 * native return of `bun:sqlite`, `better-sqlite3`, and Node's `node:sqlite`.
 *
 * Re-exported from `./types` (where `SqliteRunResult` lives as part of the
 * adapter surface) so callers importing `WriteResult` see the same fields.
 */
export type WriteResult = SqliteRunResult

/**
 * The handle returned by {@link defineWrite}. Each method validates and
 * serializes params before binding, then returns the driver-reported
 * `{ changes, lastInsertRowid }` after executing the statement.
 *
 * `.run` executes the statement outside any transaction. `.runTx` wraps the
 * single statement in `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` — use it when
 * a single-statement write previously needed `execWrite(db, () => stmt.run(…))`.
 * Multi-statement writes still belong inside an explicit `execWrite` block;
 * `.runTx` cannot batch siblings.
 */
export interface WriteHandle<P extends z.ZodObject<z.ZodRawShape>> {
  /** Executes the statement and returns the driver-reported result. */
  run(params: z.infer<P>): WriteResult
  /**
   * Wraps a single execution in `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`.
   * On callback throw, attempts rollback; if rollback itself fails, throws
   * `TransactionRollbackError` carrying both the trigger and the rollback
   * failure (same semantics as `execWrite`).
   */
  runTx(params: z.infer<P>): WriteResult
}

/**
 * Applies the driver's param key prefix to a serialized params object.
 * `bun:sqlite` requires `{ $name: value }` for `$name` placeholders;
 * `better-sqlite3` requires `{ name: value }` (no prefix). Passing the wrong
 * format silently binds nothing — no error, every param becomes NULL.
 *
 * Duplicated structurally from `query.ts` to keep the two primitives
 * independently readable; the function is one loop and inlining the body at
 * both call sites would be cheaper than the import. Reconsider extracting if
 * a third primitive needs the same step.
 */
function prefixParamKeys(
  row: Record<string, SqliteBindable>,
  prefix: string,
): Record<string, SqliteBindable> {
  if (prefix === '') return row
  const prefixed: Record<string, SqliteBindable> = {}
  for (const [key, value] of Object.entries(row)) {
    prefixed[`${prefix}${key}`] = value
  }
  return prefixed
}

/**
 * Defines a type-safe SQLite write with Zod validation on the params boundary.
 *
 * The statement is compiled once at call time via `db.prepare()`. Each
 * returned method validates and serializes params before binding, then
 * executes the statement and returns the driver-reported result
 * (`{ changes, lastInsertRowid }`).
 *
 * Use this in place of `defineQuery({…, result: z.object({}) })` for any
 * INSERT / UPDATE / DELETE / DDL statement. Writes were previously forced
 * through the read-shaped `defineQuery` API because no write-shaped primitive
 * existed; that placeholder result schema is the friction this primitive
 * removes (per the deepening pass that introduced `defineWrite`).
 *
 * @param options.db - Database to prepare the statement against
 * @param options.params - Schema for query parameters; validated before binding
 * @param options.sql - SQL with `$param` named placeholders
 *
 * @returns An object with `.run()` and `.runTx()` methods bound to the
 * prepared statement. Pass `db` to this function, not to the methods.
 */
export function defineWrite<P extends z.ZodObject<z.ZodRawShape>>(
  options: DefineWriteOptions<P>,
): WriteHandle<P> {
  const { db, params: paramSchema, sql } = options
  const statement = db.prepare(sql)
  const paramPrefix = db.paramPrefix ?? '$'

  function executeRun(params: z.infer<P>): WriteResult {
    const parsed = paramSchema.parse(params) as Record<string, unknown>
    const serialized = prefixParamKeys(serializeRow(parsed), paramPrefix)
    return statement.run(serialized)
  }

  return {
    run: (params: z.infer<P>): WriteResult => executeRun(params),
    runTx: (params: z.infer<P>): WriteResult =>
      execWrite(db, () => executeRun(params)),
  }
}
