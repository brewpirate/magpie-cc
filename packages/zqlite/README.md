# zqlite

Schema-first SQLite for TypeScript. Write Zod schemas once — get DDL, TypeScript types, and validated queries with zero redundancy.

```ts
import { zodToSqliteDDL, defineQuery, createInsertSchema, zJsonSchema } from 'zqlite'

const SessionSchema = z.object({
  session_id: z.string(),
  model: z.string(),
  total_tokens: z.number().int(),
  is_active: z.boolean(),
  metadata: zJsonSchema(z.object({ tags: z.array(z.string()) })).optional(),
})

// DDL from schema
const ddl = zodToSqliteDDL({
  table: 'sessions',
  schema: SessionSchema,
  primaryKey: ['session_id'],
})

// Type-safe queries — params validated in, results coerced and validated out
const findSession = defineQuery({
  db,
  params: z.object({ session_id: z.string() }),
  result: SessionSchema,
  sql: 'SELECT * FROM sessions WHERE session_id = $session_id',
})

const session = findSession.one({ session_id: 'abc' })
// session: Session | null — boolean is true/false, date is Date, metadata is parsed
```

## Why

SQLite in TypeScript projects is usually raw `db.prepare(...).get(...)` with `as YourType` casts. That works until it doesn't: a column type changes, a boolean comes back as `0`, a JSON field arrives as a string. Bugs at the DB boundary are silent and only surface at runtime.

zqlite makes the schema the single source of truth:

- **One schema** defines TypeScript types, the `CREATE TABLE`, and query validation.
- **Both boundaries** are validated: params before binding, results before returning.
- **Type coercion** is automatic: `boolean` ↔ `0`/`1`, `Date` ↔ ISO string, JSON columns ↔ parsed objects.
- **No ORM**: you write raw SQL. zqlite handles the type boundary, not the query.

## SQLite Drivers

zqlite is not coupled to any specific SQLite driver. It works with any driver that satisfies the `SqliteAdapter` interface:

```ts
import type { SqliteAdapter } from 'zqlite'

interface SqliteAdapter {
  prepare(sql: string): SqliteStatement
  transaction<T>(fn: () => T): () => T
}
```

### Supported drivers

| Driver | Status | Notes |
|---|---|---|
| [`bun:sqlite`](https://bun.sh/docs/api/sqlite) | **Tested** | Pass `new Database(path)` directly — no wrapper needed |
| [`better-sqlite3`](https://github.com/WiseLibs/better-sqlite3) | **Compatible** | Satisfies the interface; not tested in CI |

### `better-sqlite3`

`better-sqlite3` satisfies the `prepare` and `transaction` interface directly, but uses different named-parameter key formatting: `bun:sqlite` requires `{ $name: value }` for a `$name` placeholder; `better-sqlite3` requires `{ name: value }` (no prefix). Pass `paramPrefix: ''` on the adapter so zqlite uses the correct format:

```ts
import Database from 'better-sqlite3'
import type { SqliteAdapter } from 'zqlite'

const db: SqliteAdapter = Object.assign(new Database('app.db'), { paramPrefix: '' })
```

Omitting `paramPrefix` silently binds NULL for every parameter — no error, wrong results.

### `node:sqlite` (Node 22+)

`node:sqlite`'s `DatabaseSync` does **not** satisfy `SqliteAdapter` — it has no `.transaction()` method. You can use it with a thin wrapper:

```ts
import { DatabaseSync } from 'node:sqlite'
import type { SqliteAdapter } from 'zqlite'

function adaptNodeSqlite(database: DatabaseSync): SqliteAdapter {
  return {
    paramPrefix: '',
    prepare: (sql) => database.prepare(sql),
    transaction: (fn) => () => {
      database.exec('BEGIN IMMEDIATE')
      try {
        const result = fn()
        database.exec('COMMIT')
        return result
      } catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
    },
  }
}

const database = new DatabaseSync('app.db')
const db: SqliteAdapter = adaptNodeSqlite(database)
```

## Requirements

- A supported SQLite driver (see above)
- [Zod](https://zod.dev) ^4.0.0 (peer dependency)

## Installation

```bash
# Bun
bun add zqlite zod

# Node (with better-sqlite3)
npm install zqlite zod better-sqlite3
```

## Core concepts

### Schema as source of truth

A single `z.object()` schema drives everything: TypeScript types, DDL generation, and query validation. Define it once, derive everything else.

```ts
const ProductSchema = z.object({
  product_id: z.string(),
  name: z.string(),
  price: z.number(),          // REAL
  stock: z.number().int(),    // INTEGER
  is_available: z.boolean(),  // INTEGER 0/1, coerced to boolean on read
  created_at: z.date(),       // TEXT ISO 8601, coerced to Date on read
})

type Product = z.infer<typeof ProductSchema>
```

### DDL generation

`zodToSqliteDDL` converts your schema to a `CREATE TABLE IF NOT EXISTS` statement. Run it at startup alongside your migration logic.

```ts
import { zodToSqliteDDL } from 'zqlite'

const ddl = zodToSqliteDDL({
  table: 'products',
  schema: ProductSchema,
  primaryKey: ['product_id'],
})

// CREATE TABLE IF NOT EXISTS products (
//   product_id TEXT PRIMARY KEY,
//   name TEXT NOT NULL,
//   price REAL NOT NULL,
//   stock INTEGER NOT NULL,
//   is_available INTEGER NOT NULL,
//   created_at TEXT NOT NULL
// )

db.prepare(ddl).run()
```

#### Zod → SQLite type mapping

| Zod type | SQLite type | Notes |
|---|---|---|
| `z.string()` | `TEXT` | |
| `z.number()` | `REAL` | |
| `z.number().int()` | `INTEGER` | |
| `z.boolean()` | `INTEGER` | Stored as 0/1, coerced to boolean on read |
| `z.date()` | `TEXT` | Stored as ISO 8601, coerced to Date on read |
| `z.enum(['a','b'])` | `TEXT` | Adds `CHECK(col IN ('a','b'))` |
| `z.literal('x')` | `TEXT` | Adds `CHECK(col = 'x')` |
| `z.literal(1)` | `INTEGER` | Adds `CHECK(col = 1)` |
| `zJsonSchema(...)` | `TEXT` | JSON-serialized; parsed on read |
| `zJsonArray()` | `TEXT` | JSON-serialized array; parsed on read |
| `z.optional(...)` | — | Column allows NULL |

`z.object()` and `z.array()` used directly as field types throw at DDL generation time. Use `zJsonSchema()` or `zJsonArray()` to opt into JSON storage explicitly.

#### Composite primary keys

```ts
zodToSqliteDDL({
  table: 'tool_calls',
  schema: ToolCallSchema,
  primaryKey: ['session_id', 'tool_use_id'],
})
// Adds: PRIMARY KEY (session_id, tool_use_id)
```

### Defining queries

`defineQuery` compiles the statement once and returns `.one()`, `.all()`, and `.run()` methods. Pass `db` at definition time — not per call.

```ts
import { defineQuery } from 'zqlite'

const findProduct = defineQuery({
  db,
  params: z.object({ product_id: z.string() }),
  result: ProductSchema,
  sql: 'SELECT * FROM products WHERE product_id = $product_id',
})

const product = findProduct.one({ product_id: 'prod_123' })
// product: Product | null

const products = findProduct.all({ product_id: 'prod_123' })
// products: Product[]
```

Use named `$param` placeholders in SQL — keys match the `params` schema.

#### Write queries

Use `.run()` for INSERT, UPDATE, and DELETE. Use `.one()` with `RETURNING` when you need the affected row back.

```ts
const insertProduct = defineQuery({
  db,
  params: ProductInsertSchema,
  result: z.object({ product_id: z.string() }),
  sql: `INSERT INTO products (product_id, name, price, stock, is_available, created_at)
        VALUES ($product_id, $name, $price, $stock, $is_available, $created_at)
        RETURNING product_id`,
})

const { product_id } = insertProduct.one({ name: 'Widget', price: 9.99, ... })
```

#### What happens at the boundary

**On write** — params are Zod-validated, then serialized before binding:
- `Date` → ISO 8601 string
- `boolean` → `1` or `0`
- objects/arrays → `JSON.stringify()`

**On read** — rows are coerced before Zod validates:
- `0`/`1` → `false`/`true` for `ZodBoolean` fields
- ISO string → `Date` for `ZodDate` fields
- JSON strings → parsed objects for `zJsonSchema` / `zJsonArray` fields

### JSON columns

Use `zJsonSchema` to store a typed object as JSON TEXT. The schema is the source of truth for both the stored shape and the TypeScript type.

```ts
const EventSchema = z.object({
  event_id: z.string(),
  payload: zJsonSchema(
    z.object({ action: z.string(), user_id: z.string() })
  ),
  tags: zJsonArray<string>().optional(),
})
```

On write, `payload` is `JSON.stringify()`-ed automatically. On read, it is `JSON.parse()`-d and validated against the inner schema before being returned.

Prefer `zJsonSchema` with an explicit inner schema over `zJsonArray` when the shape is known — element validation catches corruption at read time.

### Operation schemas

Use `createInsertSchema` and `createUpdateSchema` to derive operation-specific schemas from the base schema. No manual `omit` / `partial` needed.

```ts
import { createInsertSchema, createUpdateSchema } from 'zqlite'

// Insert: nullable → optional, defaulted → optional, required stays required
const ProductInsertSchema = createInsertSchema(ProductSchema, {
  name: (s) => s.min(1).max(200),  // per-field refinement
})

// Update (PATCH): everything optional
// Re-add the WHERE key as required
const ProductUpdateSchema = createUpdateSchema(ProductSchema)
  .extend({ product_id: z.string() })

type ProductInsert = z.infer<typeof ProductInsertSchema>
type ProductUpdate = z.infer<typeof ProductUpdateSchema>
```

| Operation | Nullable field | Field with default | Required field |
|---|---|---|---|
| select | nullable | as-is | required |
| insert | optional | optional | required |
| update | optional | optional | optional |

Refinements are applied after the optionality transform, so they target the already-wrapped type.

### Migrations

#### Version-based (recommended for new schemas)

`migrate` tracks applied versions in a `schema_version` table. Safe to call on every startup — already-applied versions are skipped.

```ts
import { migrate, zodToSqliteDDL } from 'zqlite'

migrate(db, [
  {
    version: 1,
    up: zodToSqliteDDL({
      table: 'products',
      schema: ProductSchemaV1,
      primaryKey: ['product_id'],
    }),
  },
  { version: 2, up: 'ALTER TABLE products ADD COLUMN sku TEXT' },
  {
    version: 3,
    up: zodToSqliteDDL({
      table: 'categories',
      schema: CategorySchema,
      primaryKey: ['category_id'],
    }),
  },
])
```

Each migration runs in its own transaction. A failure rolls back that step and leaves earlier versions committed.

`up` accepts three forms:

```ts
{ version: 1, up: 'CREATE TABLE …' }                          // single statement
{ version: 2, up: ['CREATE TABLE a …', 'CREATE INDEX …'] }    // ordered list
{ version: 3, up: (db) => { /* arbitrary code */ } }          // callback
```

The array form is the right shape for a baseline that needs many CREATE statements (since `db.prepare()` is single-statement only). The callback form gives you intermediate `PRAGMA table_info` checks, conditional logic, and programmatic SQL generation; throwing inside the callback rolls the transaction back and leaves `schema_version` untouched.

#### Additive column migrations (for live databases)

`migrateAddColumn` checks `PRAGMA table_info` before altering — no-op if the column already exists. Throws `MissingTableError` if the table does not exist (so a typo in the table name fails immediately rather than silently at query time).

```ts
import { migrateAddColumn } from 'zqlite'

migrateAddColumn({ db, table: 'products', column: 'sku', definition: 'TEXT' })
migrateAddColumn({ db, table: 'products', column: 'weight_g', definition: 'INTEGER NOT NULL DEFAULT 0' })
```

Useful when you cannot afford downtime or are supplementing an existing version-less migration system.

The inverse — `migrateDropColumn` — drops a column with optional backfill. Idempotent: no-op if the column is already gone. Throws `MissingTableError` for a typo'd table name.

```ts
import { migrateDropColumn } from 'zqlite'

// Plain drop
migrateDropColumn({ db, table: 'products', column: 'legacy_status' })

// Drop with backfill into a replacement column. The backfill SQL runs
// before the drop. The WHERE guard makes the migration safe to retry —
// once `legacy_status` is gone, the helper short-circuits and the
// backfill is skipped.
migrateDropColumn({
  db,
  table: 'products',
  column: 'legacy_status',
  backfill: `UPDATE products
             SET status = legacy_status
             WHERE status IS NULL AND legacy_status IS NOT NULL`,
})
```

Requires SQLite 3.35.0+ (Bun's bundled SQLite is fine; verify your system SQLite if using `better-sqlite3`).

### Write transactions

Most drivers use SQLite's DEFERRED isolation by default for transactions. Under write concurrency — multiple async paths hitting the same WAL database — this can produce `SQLITE_BUSY` errors mid-statement. `execWrite` uses `BEGIN IMMEDIATE` to acquire the write lock upfront, serializing writers at the reserved lock rather than racing at the write lock.

```ts
import { execWrite } from 'zqlite'

execWrite(db, () => {
  insertSession.run({ ... })
  updateStats.run({ ... })
})
```

Use `execWrite` any time multiple writes must be atomic or when concurrent writers share the same database.

## API reference

### `defineQuery(options)`

Compiles a SQL statement and returns a query object.

| Option | Type | Description |
|---|---|---|
| `db` | `SqliteAdapter` | SQLite database connection |
| `params` | `z.ZodObject` | Schema for named parameters (must be an object) |
| `result` | `z.ZodType` | Schema for result rows |
| `sql` | `string` | SQL with `$name` placeholders |

Returns `{ one, all, run }`:
- `.one(params)` → `Result | null`
- `.all(params)` → `Result[]`
- `.run(params)` → `void`

Throws `QueryValidationError` when result-row validation fails. For `.all()` the error includes the offending row's index.

### `zodToSqliteDDL(opts)`

Generates a `CREATE TABLE IF NOT EXISTS` statement.

| Option | Type | Description |
|---|---|---|
| `table` | `string` | Validated against `[a-zA-Z_][a-zA-Z0-9_]*` |
| `schema` | `z.ZodObject` | Column schema |
| `primaryKey` | `string[]` | Primary key column(s) |

Throws `InvalidIdentifierError` for a bad table name, `NestedTypeError` for a `ZodObject`/`ZodArray` field without `zJsonSchema`, or `UnsupportedZodTypeError` for any other unmapped Zod type.

### `createSelectSchema(schema, refine?)`

Returns the base schema with optional per-field refinements.

### `createInsertSchema(schema, refine?)`

Derives an insert schema: nullable → optional, defaulted → optional.

### `createUpdateSchema(schema, refine?)`

Derives a patch schema: all fields optional. Extend with `.extend({ id: z.string() })` to re-add the WHERE key.

### `zJsonSchema(schema, defaultValue?)`

Wraps a Zod schema for a JSON TEXT column. Parses and validates on read; serializes on write.

### `zJsonArray(defaultValue?)`

Schema for an untyped JSON array column. Prefers `zJsonSchema(z.array(...))` when element shape is known.

### `migrate(db, migrations)`

Applies pending migrations in version order. Creates `schema_version` table on first run.

### `migrateAddColumn(opts)`

Idempotent `ALTER TABLE ADD COLUMN`. No-op if the column already exists; throws `MissingTableError` if the table does not exist; throws `ColumnTypeMismatchError` when the existing column's leading SQL type differs from the new `definition`.

| Option | Type | Description |
|---|---|---|
| `db` | `SqliteAdapter` | SQLite database connection |
| `table` | `string` | Validated against identifier regex |
| `column` | `string` | Validated against identifier regex |
| `definition` | `string` | e.g. `"TEXT NOT NULL DEFAULT 'x'"` |

### `migrateDropColumn(opts)`

Idempotent `ALTER TABLE DROP COLUMN` with optional backfill. No-op if the column is already gone; throws `MissingTableError` if the table does not exist. The optional `backfill` SQL runs before the drop and is itself skipped when the column is already gone, so the helper is safe to retry.

| Option | Type | Description |
|---|---|---|
| `db` | `SqliteAdapter` | SQLite database connection |
| `table` | `string` | Validated against identifier regex |
| `column` | `string` | Validated against identifier regex |
| `backfill` | `string?` | Optional SQL run before the drop, typically a guarded `UPDATE` |

Requires SQLite 3.35.0+. Does not wrap the backfill+drop in a transaction — wrap the call in `execWrite` if atomicity is required.

### `execWrite(db, fn)`

Wraps `fn` in `BEGIN IMMEDIATE` / `COMMIT`. Rolls back and re-throws on error. If the rollback itself fails, throws `TransactionRollbackError` carrying both the original error and the rollback failure.

## Errors

All errors thrown by zqlite extend `ZqliteError`, so callers can catch every package-origin failure with one `instanceof` check and narrow with the concrete subtype if they need to.

```ts
import { ZqliteError, MissingTableError, QueryValidationError } from 'zqlite'

try {
  // …zqlite work…
} catch (error) {
  if (error instanceof MissingTableError) { /* … */ }
  else if (error instanceof QueryValidationError) {
    // error.sql, error.rowIndex, error.cause (the underlying ZodError)
  }
  else if (error instanceof ZqliteError) { /* generic zqlite failure */ }
  else throw error
}
```

| Error | Source | Notes |
|---|---|---|
| `InvalidIdentifierError` | DDL, migrations | Table or column name failed identifier validation |
| `InvalidColumnDefinitionError` | `migrateAddColumn` | `definition` contained `;` |
| `UnsupportedZodTypeError` | `zodToSqliteDDL` | Field has no SQLite mapping |
| `NestedTypeError` | `zodToSqliteDDL` | Bare `ZodObject` / `ZodArray` field — use `zJsonSchema` |
| `MissingTableError` | `migrateAddColumn`, `migrateDropColumn` | Target table does not exist |
| `ColumnTypeMismatchError` | `migrateAddColumn` | Column already exists with a different declared type than the new `definition` |
| `DuplicateMigrationVersionError` | `migrate` | Two migrations share the same version number |
| `QueryValidationError` | `defineQuery` | Result row failed Zod validation; carries `sql`, `rowIndex`, `cause` |
| `TransactionRollbackError` | `execWrite` | Both the callback and `ROLLBACK` failed; database may be in an indeterminate state |

### `SqliteAdapter` / `SqliteStatement`

The driver interfaces zqlite depends on. Implement these to support any SQLite driver not covered out of the box. Set `paramPrefix: ''` on the adapter for drivers that expect bare keys in named-parameter bind objects (e.g. `better-sqlite3`, `node:sqlite`).

## Limitations

- **Named params only** — SQL must use `$name` placeholders; positional `?` is not supported.
- **`node:sqlite` requires a wrapper** — `node:sqlite`'s `DatabaseSync` has no `.transaction()` method; see the wrapper example above.
- **Flat schemas** — `ZodObject` / `ZodArray` fields must use `zJsonSchema`; nested schemas are not auto-flattened.
- **No indexes** — define indexes separately alongside `zodToSqliteDDL` output.
- **Sync only** — all supported drivers are synchronous; all methods are synchronous.
