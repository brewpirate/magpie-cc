---
paths:
  - "packages/**/*.{ts,tsx}"
trigger_phrase:
  haiku: "zod schema first source of truth"
  opus: "zod schema first boundary validation"
  sonnet: "zod schema first source of truth"
---

# Zod Schemas

## Enforcement

- `tsc strict` — Zod-inferred types must match consumers; `as` casts (which this rule bans) tend to surface as `tsc` errors when schemas evolve
- `package.json` — Zod 4.x peer dep pin (structural, not lint-gated)
- `scanner:duplication` — bans `.all()/.get(...) as <Type>` casts that bypass `defineQuery` + a validated row schema (per #236); also bans bare `z.string()` (or Zod-3 `z.string().datetime()`) on timestamp-named fields — use `z.iso.datetime()` (per #238)
- review-only — "schema-first" pattern (no parallel interface), discriminated-union usage, parsing-at-boundary discipline (`.parse()` vs cast at API/JSON boundaries), the four "Source of Truth & Derivation" rules below (row-schema-is-truth, derive-don't-parallel, query-results-derive, dashboard-re-exports)
- **deferred ratchet candidate** — a `scanner:duplication` pattern for "inline `defineQuery` `result` schema that mirrors a row schema's columns instead of deriving via `.pick()`/`.omit()`" is hard to express as a regex (it must match the *shape* against a row schema, not a fixed string). Until a clean detector exists, the query-results-derive rule is review-only. `lib/queries/tasks.ts` is the canonical example to point reviewers at.

## Rule: Schema-First Development

Zod schemas are the **single source of truth** for data types. Never define TypeScript interfaces separately for data that crosses API or module boundaries.

**Exemptions**: plain function parameter bags (`*Opts`) and behavior contracts (Hono route handler types) may use plain interfaces.

```typescript
// WRONG — separate interface
interface Session {
  session_id: string
  total_tokens: number
}

// CORRECT — type inferred from schema
const SessionSchema = z.object({
  session_id: z.string(),
  total_tokens: z.number(),
})
type Session = z.infer<typeof SessionSchema>
```

## Schema Locations

- **Dashboard API types** — `packages/dashboard/src/lib/schemas.ts` (all response types as Zod schemas + inferred types)
- **Server OpenAPI schemas** — inline in route files via `@hono/zod-openapi` (`createRoute`, `z.object()`)
- **Table row schemas** — `packages/core/src/db/tables/*.ts` (`*RowSchema`), the source of truth for table shape (see below)

## Source of Truth & Derivation

These four rules describe how schemas relate to each other across the codebase. They are the load-bearing patterns the schema architecture already follows; they are written down here so a fresh session doesn't accidentally dismantle them. All four are review-only today (see Enforcement).

### Row Schemas Generate DDL

Row schemas (`*RowSchema` in `@magpie/core/src/db/tables/`) are the single source of truth for table shape. DDL is **generated** from the schema via `zqlite`'s `zodToSqliteDDL`; do not hand-write `CREATE TABLE` SQL alongside a Zod schema.

If a column shape needs to change, edit the row schema and let the generated DDL follow. Migrations that ALTER a generated table are written by hand in `packages/server/migrations/` — that's the only place raw DDL is acceptable (per `database-access.md`).

### Derive, Don't Parallel-Declare

Consumer-facing schemas in `@magpie/core/src/schemas/` derive from row schemas via `.omit()` / `.extend()` / `.pick()`. Never write a separate Zod schema that re-lists a row schema's fields by hand — a parallel declaration drifts silently when the row schema evolves.

```typescript
// CORRECT — derived from the row schema
export const SessionSchema = SessionRowSchema.omit({ raw_blob: true })
export const LiveSessionSchema = SessionSchema.extend({
  state: z.string().nullable(),
})

// WRONG — parallel declaration that drifts when SessionRowSchema changes
export const SessionSchema = z.object({
  session_id: z.string(),
  started_at: z.iso.datetime(),
  // ...re-listing every column by hand
})
```

### Query Result Schemas Derive from Row Schemas

Every `defineQuery({ result: ... })` whose result represents row data uses `RowSchema.pick({...})` or `RowSchema.omit({...})`. This keeps the row schema as the truth-source for both DDL and query shapes: a future column rename or enum-tightening propagates to the query boundary automatically, and the picked schema is *stricter* than a hand-written `z.string()` (e.g. an enum column stays an enum at the result boundary).

```typescript
// CORRECT — derived; status stays the OpsTaskRow enum, not a bare string
result: OpsTaskRowSchema.pick({ task_id: true, status: true })

// WRONG — hand-written partial copy drifts when the row schema evolves
result: z.object({ task_id: z.string(), status: z.string() })
```

Canonical example: `packages/server/lib/queries/tasks.ts` (`createFindTaskStatus`).

**Aggregate carve-out.** Queries that compute aggregates (`COUNT`, `SUM`, `AVG`, `MAX`, `MIN`, day-bucket rollups, joined projections) keep ad-hoc `z.object({...})` result schemas — their shapes aren't row data and there's nothing to derive from. The shared `CountRowSchema` in `lib/queries/common.ts` covers the most common one (`SELECT COUNT(*) AS count`). Add a one-line comment on other aggregate result schemas explaining the aggregate so a future reader doesn't try to "fix" them into a row-pick.

### Dashboard Re-exports, Never Redeclares

`packages/dashboard/src/lib/schemas.ts` imports from `@magpie/core` and re-exports. Dashboard-only schemas (response shapes the server defines but core doesn't yet host) are allowed inline; mirrors of core schemas are not.

If a schema needs to live in core, add it there and re-export through the dashboard schemas module. Core's tests verify the derivation; the dashboard side just passes the shape through.

## Discriminated Unions

Use `z.discriminatedUnion()` for shapes that vary by a literal field:

```typescript
// CORRECT — Zod discriminated union
export const FieldNotesSessionLinkSchema = z.discriminatedUnion('tier', [
  FieldNotesSessionLinkBaseSchema.extend({ tier: z.literal('active-during') }),
  FieldNotesSessionLinkBaseSchema.extend({ tier: z.literal('adjacent'), delta_seconds: z.number() }),
  FieldNotesSessionLinkBaseSchema.extend({ tier: z.literal('same-day') }),
])

// WRONG — hand-written type union
type FieldNotesSessionLink =
  | { tier: 'active-during'; session_id: string }
  | { tier: 'adjacent'; session_id: string; delta_seconds: number }
```

## Schema Composition

```typescript
// Extend an existing schema
const LiveSessionSchema = SessionSchema.extend({
  state: z.string().nullable(),
  current_tool: z.string().nullable(),
})

// Passthrough for partial JSON (accept unknown fields)
const ClaudeSettingsSchema = z.object({ ... }).passthrough()
```

## Zod 4 Syntax

```typescript
// CORRECT — Zod 4 error customization
z.string().min(1, { error: 'Name is required' })

// WRONG — Zod 3 syntax
z.string().min(1, { message: 'Name is required' })
```

## Shared Schema Extraction

When the same schema pattern appears in 2+ places, extract to a shared schema:

```typescript
// BEFORE — repeated nullable timestamp
z.string().nullable()  // session.started_at
z.string().nullable()  // session.ended_at

// AFTER — named if truly shared across unrelated schemas
const NullableTimestamp = z.string().nullable()
```

## API Boundary Validation

When parsing a JSON response from the server, use `.parse()` or `.safeParse()` on the schema — never cast:

```typescript
// WRONG — unsafe cast
const data = (await res.json()) as Session

// CORRECT — validated parse
const data = SessionSchema.parse(await res.json())
```
