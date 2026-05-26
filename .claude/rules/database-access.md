---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "zqlite defineQuery execWrite no raw db prepare"
  opus: "zqlite db layer defineQuery execWrite machinery"
  sonnet: "zqlite is the db layer defineQuery execWrite"
---

# Database Access via zqlite

## Enforcement

- `biome:plugin .biome-plugins/db-via-zqlite.grit` — flags raw `db.prepare()` / `db.exec()` / `db.query()` / `db.run()` / `db.transaction()` calls in `packages/server/**/*.ts` outside `db.ts`, `migrations/**`, `scripts/**`, and `tests/**`. Closes the previously review-only rule. Detection-only (no autofix); migrate per call site to `defineQuery` + `execWrite` (the latter wraps `BEGIN IMMEDIATE` with proper rollback semantics, replacing direct `db.transaction()` use).
- `scanner:duplication` (existing) — bans `.all() / .get(...) as <Type>` casts that bypass `defineQuery` + a validated row schema (per #236). Complement to this plugin: the scanner catches the validated-row-schema half, the plugin catches the validated-call-shape half.
- review-only — the *semantic* choice of how to split a complex query across multiple `defineQuery` handles vs. extending zqlite to support a missing pattern.

## Rule: zqlite Is the Database Layer

`zqlite` exists specifically to be the database access layer for this codebase. Every read and write transaction goes through it:

- **Reads**: `defineQuery({ db, params, result, sql })` returns a handle with `.one(params)` / `.all(params)` methods. Both ends are Zod-validated.
- **Writes**: `defineWrite({ db, params, sql })` returns a handle with `.run(params)` and `.runInTransaction(params)`. Both return the driver's `{ changes, lastInsertRowid }`. Use `.runInTransaction` for a single-statement write (wraps `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` inline); use `execWrite(db, () => { … })` only when batching two or more `.run()` calls into one transaction.
- **Schema-derived**: when a row schema already exists (e.g. `SkillRowSchema`), prefer `createInsertSchema(RowSchema)` / `createSelectSchema(RowSchema)` / `createUpdateSchema(RowSchema)` over hand-writing the params schema.
- **Migrations**: `migrate(db, migrations)` runs versioned migrations from `packages/server/migrations/`.

```typescript
// CORRECT — single-statement write uses .runInTransaction
import { defineWrite } from 'zqlite'

const updateSkillAutonomy = defineWrite({
  db,
  params: z.object({
    name: z.string(),
    autonomy_level: z.enum(['auto', 'review', 'manual']),
  }),
  sql: 'UPDATE skills SET autonomy_level = $autonomy_level WHERE name = $name',
})

updateSkillAutonomy.runInTransaction({ name, autonomy_level })
```

```typescript
// CORRECT — multi-statement write keeps execWrite around the .run() calls
import { defineWrite, execWrite } from 'zqlite'

const deleteAllSkills = defineWrite({
  db,
  params: z.object({}),
  sql: 'DELETE FROM skills',
})

const insertSkill = defineWrite({
  db,
  params: z.object({
    name: z.string(),
    environment: z.string(),
    description: z.string().nullable(),
  }),
  sql: 'INSERT INTO skills (name, environment, description) VALUES ($name, $environment, $description)',
})

execWrite(db, () => {
  deleteAllSkills.run({})
  for (const skill of skills) {
    insertSkill.run({
      name: skill.name,
      environment: skill.environment,
      description: skill.description,
    })
  }
})
```

```typescript
// WRONG — raw db.prepare bypasses zqlite
execWrite(db, () => {
  db.exec('DELETE FROM skills')  // bun:sqlite-specific; unvalidated SQL string
  const stmt = db.prepare('INSERT INTO skills (name, environment) VALUES (?, ?)')
  for (const skill of skills) {
    stmt.run(skill.name, skill.environment)  // unvalidated positional bind
  }
})
```

## Why

Raw `db.prepare()` / `db.exec()` / `db.query()` / `db.run()` / `db.transaction()` calls reintroduce the very problems `zqlite` was built to solve:

- **Unvalidated input**: positional `?` binds accept any value the caller hands them; named `$param` binds via `defineQuery` parse through a Zod schema first.
- **Unvalidated row shape**: `.all() as Foo[]` is a lie the type system enables; `.all(params)` via `defineQuery` returns the row schema's `z.infer<...>` *because the rows were actually parsed*.
- **Ad-hoc transactions**: hand-rolled `BEGIN` / `COMMIT` blocks miss the `IMMEDIATE` mode + rollback semantics `execWrite` provides.

Two recent migrations (the duplication scanner ratchet for `.all() as Foo` casts in #236, and the broader zqlite scaffold in #218) showed that letting raw `db.*` calls sprawl across N callers means every future hardening (a new Zod field type, a new transaction option, a driver swap) touches N files. Routing through zqlite means it touches one file.

## Dynamic SQL

When a `WHERE` clause varies based on optional predicates, write one `defineQuery` handle per shape — don't reach for raw `db.prepare()` with concatenated SQL strings:

```typescript
// CORRECT — one handle per shape
const listSkillsAll = defineQuery({ db, params: ..., result: ..., sql: 'SELECT ... ORDER BY name' })
const listSkillsByEnv = defineQuery({ db, params: ..., result: ..., sql: 'SELECT ... WHERE environment = $env ORDER BY name' })
const listSkillsByInvocable = defineQuery({ db, params: ..., result: ..., sql: 'SELECT ... WHERE user_invocable = 1 ORDER BY name' })
const listSkillsByEnvAndInvocable = defineQuery({ db, params: ..., result: ..., sql: 'SELECT ... WHERE environment = $env AND user_invocable = 1 ORDER BY name' })

// In the route:
if (environment && user_invocable === '1') return listSkillsByEnvAndInvocable.all({ env: environment })
if (environment) return listSkillsByEnv.all({ env: environment })
if (user_invocable === '1') return listSkillsByInvocable.all({})
return listSkillsAll.all({})
```

If the variance is unbounded (e.g. a generic filter builder), the right move is to extend `zqlite` to support the pattern — not to fall back to raw `db.prepare()` with string concatenation. Surface the missing pattern; don't route around the layer.

## SqliteAdapter as the Type

Lib and route code types the `db` parameter as `SqliteAdapter` from `zqlite`, not `Database` from `bun:sqlite`:

```typescript
// CORRECT
import { type SqliteAdapter, defineQuery, execWrite } from 'zqlite'

export function skillsRouter(db: SqliteAdapter): OpenAPIHono { ... }

// WRONG — types the driver, not the seam
import type { Database } from 'bun:sqlite'

export function skillsRouter(db: Database): OpenAPIHono { ... }
```

The `bun:sqlite` `Database` class satisfies `SqliteAdapter` at runtime, so the singleton constructed in `db.ts` flows through unchanged. Future driver swap (Bun → Node sqlite, better-sqlite3, etc.) then touches one file.

## Acceptable Raw Access

- `packages/server/db.ts` — the singleton's home. Uses `db.exec()` for connection-init PRAGMAs (`journal_mode`, `synchronous`, `busy_timeout`, `foreign_keys`).
- `packages/server/migrations/**` — migration files run raw DDL by design. Versioned migrations are zqlite's input via `migrate(db, migrations)`, not its output.
- `packages/server/scripts/**` — one-shot scripts may use raw access (e.g. `setup_totp.ts`).
- `packages/server/tests/**` — tests assert on rows via raw queries.

If a fire under any of these paths surfaces in a new diagnostic format, allowlist the path in `biome.json` (matches the existing override-block pattern), not the plugin file itself.

## Related

- `dependency-injection.md` — `db` is the primary injectable; routes/lib receive it as a parameter. This rule covers *what to do with `db` once you have it*.
- `zod-schemas.md` — schemas are the single source of truth for data types; `defineQuery` builds on this directly.
- `bun-native-apis.md` — sibling rule for filesystem + subprocess seams; same isolation principle applied to a different primitive.
- Memory: `feedback-zqlite-is-the-db-layer`.
