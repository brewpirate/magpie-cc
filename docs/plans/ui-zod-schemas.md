# Convert UI type interfaces to Zod schemas

## Context
`ui/src/lib/api.ts` defines ~60 TypeScript interfaces for all API response types. These are plain TS interfaces — no runtime validation, so API contract drift is invisible until a component crashes. Zod is already in `ui/package.json` but unused. The goal is to replace the interfaces with Zod schemas so types are inferred from schemas (`z.infer<>`), and optionally validate at the `apiFetch` boundary.

## Approach

### Step 1 — Create `ui/src/lib/schemas.ts`
Extract all type definitions from `api.ts` into a new `schemas.ts` file as Zod schemas.

Schema-by-schema notes:
- Simple flat objects → `z.object({...})`
- `string | null` → `z.string().nullable()`
- `string | null | undefined` → `z.string().nullish()`
- Optional fields → `.optional()`
- `Record<string, string>` → `z.record(z.string())`
- `Record<string, number>` (ProductivityTotals) → `z.record(z.number())`
- `[key: string]: unknown` index signatures (SessionEvent, ClaudeSettings) → `.passthrough()` on the schema
- `DiarySessionLink` discriminated union (tiers: 'active-during', 'adjacent', 'same-day') → `z.discriminatedUnion('tier', [...])`
- `WindowQuery` union (range OR from+to) → `z.union([z.object({range:...}), z.object({from:..., to:...})])`
- Inline array shapes in larger interfaces (SessionTimeline.main_lane, etc.) → `z.array(z.object({...}))`
- `'ok' | 'warn' | 'alert'` etc. → `z.enum([...])`
- `ClaudeSettings` optional fields + open index → `.passthrough()`

Export both the schema (`export const FooSchema = z.object(...)`) and its inferred type (`export type Foo = z.infer<typeof FooSchema>`).

### Step 2 — Update `ui/src/lib/api.ts`
- Remove all interface/type definitions in the `// ---- Types ----` block (lines ~26–488)
- Add `import { ... } from './schemas'` for all the types used in the `api` object and `apiFetch` calls
- Keep `tokensQs`, `apiFetch`, and `api` object unchanged

### Step 3 (optional, recommended) — Runtime parsing in `apiFetch`
Currently `apiFetch<T>` casts the result as `Promise<T>` without checking. Optionally convert callers to pass a Zod schema and parse at the boundary:

```ts
async function apiFetch<S extends z.ZodTypeAny>(
  schema: S,
  path: string,
  init?: RequestInit,
): Promise<z.infer<S>> {
  ...
  return schema.parse(await res.json())
}
```

This is a larger refactor (every `api.*` call changes signature) — treat as a follow-up or separate PR unless user wants it now.

## Files to modify
- **Create**: `ui/src/lib/schemas.ts`
- **Modify**: `ui/src/lib/api.ts` — delete interfaces block, add import

## Files NOT touched
- `src/lib/openapi_schemas.ts` (backend) — separate schema set, not shared
- All component files — they import named types from `api.ts`; those re-exports remain unchanged

## Tricky conversions checklist
| Interface | Zod pattern |
|-----------|-------------|
| `SessionEvent` | `.passthrough()` for `[extraField: string]: unknown` |
| `ClaudeSettings` | `.passthrough()` for `[key: string]: unknown` |
| `DiarySessionLink` | `z.discriminatedUnion('tier', [...])` |
| `WindowQuery` | `z.union([...])` (no discriminant key) |
| `ProductivityTotals` | `z.record(z.number())` |
| `SessionTimeline` nested arrays | inline `z.object` inside `z.array` |

## Verification
1. `bun run check` (TypeScript) passes with no errors
2. `bun run dashboard:dev` starts without errors
3. Open the UI in browser — Sessions, Tokens, Diary pages load data correctly
4. Optional: add a `.safeParse()` call in apiFetch on one endpoint and confirm Zod errors surface on shape mismatch
