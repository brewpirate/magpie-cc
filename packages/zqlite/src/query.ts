import { z } from 'zod'
import { QueryValidationError } from './errors'
import { type SqliteBindable, serializeRow } from './serialize'
import type { SqliteAdapter } from './types'

/**
 * Options for {@link defineQuery}. Binds the database connection and schemas
 * at definition time so the SQL is compiled once and reused across calls.
 *
 * `P` is constrained to `z.ZodObject` so params keys map cleanly onto named
 * SQL placeholders. A scalar params schema (`z.string()`, `z.number()`, …)
 * compiled here would silently bind every `$param` to NULL at runtime — the
 * type bound rules that out at the type level.
 */
export interface DefineQueryOptions<
  P extends z.ZodObject<z.ZodRawShape>,
  R extends z.ZodType,
> {
  /** The SQLite database connection to prepare the statement against. */
  db: SqliteAdapter
  /** Zod schema for query parameters — validated before binding. */
  params: P
  /** Zod schema for result rows — validated and coerced after fetching. */
  result: R
  /** The SQL statement. Use `$param` named placeholders matching `params` keys. */
  sql: string
}

/**
 * The handle returned by {@link defineQuery}. Each method validates and
 * serializes params before binding, then coerces and validates results
 * after fetching.
 */
export interface QueryHandle<
  P extends z.ZodObject<z.ZodRawShape>,
  R extends z.ZodType,
> {
  /** Fetches a single row, or `null` if no row matches. */
  one(params: z.infer<P>): z.infer<R> | null
  /** Fetches all matching rows. Returns an empty array if none match. */
  all(params: z.infer<P>): z.infer<R>[]
  /** Executes a write statement (INSERT, UPDATE, DELETE). */
  run(params: z.infer<P>): void
}

/** Internal: tracks which field key maps to which coercion function. */
type FieldCoercer = { key: string; coerce: (value: unknown) => unknown }

/** Shorthand for Zod 4's base type — the common ground of all schema shapes. */
type AnyZodType = z.core.$ZodType

/**
 * Applies the driver's param key prefix to a serialized params object.
 * `bun:sqlite` requires `{ $name: value }` for `$name` placeholders;
 * `better-sqlite3` requires `{ name: value }` (no prefix). Passing the wrong
 * format silently binds nothing — no error, every param becomes NULL.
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
 * Strips `ZodOptional`, `ZodNullable`, and `ZodDefault` wrappers to reach
 * the underlying concrete type. Needed so type-dispatch logic (instanceof
 * checks) works regardless of how a field is decorated.
 *
 * Accepts `z.core.$ZodType` because `def.innerType` is typed at the base
 * level in Zod 4 — all concrete schemas satisfy this constraint at runtime.
 */
function unwrapType(type: AnyZodType): AnyZodType {
  if (
    type instanceof z.ZodOptional ||
    type instanceof z.ZodNullable ||
    type instanceof z.ZodDefault
  ) {
    return unwrapType(type.def.innerType as AnyZodType)
  }
  return type
}

/**
 * Builds a row coercer from the result schema, executed once per
 * `defineQuery` call. SQLite returns booleans as `0`/`1` integers and dates
 * as ISO strings — Zod's strict `boolean` and `date` types reject those raw
 * values, so we coerce before parsing.
 *
 * Only inspects `ZodObject` schemas; returns a no-op for scalar result types.
 */
function buildRowCoercer(
  schema: z.ZodType,
): (row: Record<string, unknown>) => Record<string, unknown> {
  if (!(schema instanceof z.ZodObject))
    return (row: Record<string, unknown>): Record<string, unknown> => row

  const fieldCoercers: FieldCoercer[] = []

  for (const [key, fieldType] of Object.entries(schema.shape)) {
    const inner = unwrapType(fieldType)
    if (inner instanceof z.ZodBoolean) {
      fieldCoercers.push({
        key,
        coerce: (value: unknown): unknown => value === 1 || value === true,
      })
    } else if (inner instanceof z.ZodDate) {
      fieldCoercers.push({
        key,
        coerce: (value: unknown): unknown =>
          typeof value === 'string' ? new Date(value) : value,
      })
    }
  }

  if (fieldCoercers.length === 0)
    return (row: Record<string, unknown>): Record<string, unknown> => row

  return (row: Record<string, unknown>): Record<string, unknown> => {
    const coerced = { ...row }
    for (const { key, coerce } of fieldCoercers) {
      if (key in coerced) coerced[key] = coerce(coerced[key])
    }
    return coerced
  }
}

/**
 * Defines a type-safe SQLite query with Zod validation on both boundaries.
 *
 * The statement is compiled once at call time via `db.prepare()`. Each
 * returned method validates and serializes params before binding, then
 * coerces and validates results after fetching — catching type mismatches at
 * the DB boundary rather than silently propagating wrong values.
 *
 * @param options.db - Database to prepare the statement against
 * @param options.params - Schema for query parameters; validated before binding
 * @param options.result - Schema for result rows; coerced then validated after fetch
 * @param options.sql - SQL with `$param` named placeholders
 *
 * @returns An object with `.one()`, `.all()`, and `.run()` methods bound to
 * the prepared statement. Pass `db` to this function, not to the methods.
 */
export function defineQuery<
  P extends z.ZodObject<z.ZodRawShape>,
  R extends z.ZodType,
>(options: DefineQueryOptions<P, R>): QueryHandle<P, R> {
  const { db, params: paramSchema, result: resultSchema, sql } = options
  const statement = db.prepare(sql)
  const coerceRow = buildRowCoercer(resultSchema)
  const paramPrefix = db.paramPrefix ?? '$'

  function parseResult(row: unknown, rowIndex?: number): z.infer<R> {
    const coerced = coerceRow(row as Record<string, unknown>)
    try {
      return resultSchema.parse(coerced)
    } catch (cause) {
      throw new QueryValidationError({ sql, rowIndex, cause })
    }
  }

  return {
    /** Fetches a single row, or `null` if no row matches. */
    one: (params: z.infer<P>): z.infer<R> | null => {
      const parsed = paramSchema.parse(params) as Record<string, unknown>
      const serialized = prefixParamKeys(serializeRow(parsed), paramPrefix)
      const row = statement.get(serialized)
      return row ? parseResult(row) : null
    },
    /** Fetches all matching rows. Returns an empty array if none match. */
    all: (params: z.infer<P>): z.infer<R>[] => {
      const parsed = paramSchema.parse(params) as Record<string, unknown>
      const serialized = prefixParamKeys(serializeRow(parsed), paramPrefix)
      const rows = statement.all(serialized)
      return rows.map((row, rowIndex) => parseResult(row, rowIndex))
    },
    /** Executes a write statement (INSERT, UPDATE, DELETE). */
    run: (params: z.infer<P>): void => {
      const parsed = paramSchema.parse(params) as Record<string, unknown>
      const serialized = prefixParamKeys(serializeRow(parsed), paramPrefix)
      statement.run(serialized)
    },
  }
}
