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
- review-only — "schema-first" pattern (no parallel interface), discriminated-union usage, parsing-at-boundary discipline (`.parse()` vs cast at API/JSON boundaries)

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

## Discriminated Unions

Use `z.discriminatedUnion()` for shapes that vary by a literal field:

```typescript
// CORRECT — Zod discriminated union
export const DiarySessionLinkSchema = z.discriminatedUnion('tier', [
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('active-during') }),
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('adjacent'), delta_seconds: z.number() }),
  DiarySessionLinkBaseSchema.extend({ tier: z.literal('same-day') }),
])

// WRONG — hand-written type union
type DiarySessionLink =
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
