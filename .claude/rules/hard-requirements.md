---
trigger_phrase:
  haiku: "zod typescript tsdoc biome enforcement"
  opus: "zod4 strict tsdoc biome non-negotiable gates"
  sonnet: "non-negotiable code standards enforcement"
---

# Hard Requirements

These requirements are **non-negotiable**. Violations must be flagged and corrected immediately.

## Enforcement

- `tsc` — TypeScript 6.x `strict: true` (covers no-`any`, explicit return types, etc.)
- `biome:noConsole` — `createLogger()` enforced; explicit overrides in `biome.json` for exempt paths
- `biome:noNestedTernary` / `noUselessTernary` / `noUselessTypeConstraint` — auto-fixable
- `scanner:discipline` — no commented-out code (TODO/FIXME/HACK + `@ts-ignore` substring; commented-out *blocks* remain review-only because the heuristic isn't reliable)
- `scanner:tsdoc-presence` — `bun scripts/detect-tsdoc.ts`, runs in pre-commit + CI via `scripts/scan.ts`. Flags **top-level declarations** (exported AND module-internal) missing a preceding `/** */` block under the scoped roots. First-turn scope: `packages/core/src/**`. Carve-outs (encoded in the scanner, not per-file): `db/tables/**` accepts a file-level packageDocumentation block in lieu of per-export TSDoc; Zod-literal `const XSchema = z.object(…)` and `type X = z.infer<typeof XSchema>` shapes are skipped wherever they appear (universal carve-out); `hookFor({...})` factory hooks in the dashboard are skipped (template-shape); function overload signatures without a body are skipped (the implementation signature carries the doc). Closes the previously review-only "TSDoc presence" gap; ratchet widens scope in follow-ups (`packages/zqlite/src/**`, then `packages/server/**`, then `packages/dashboard/src/**`).
- `package.json` peerDeps lock — Zod 4.x (not lint-gated; structural)
- review-only — TSDoc *content* on exported symbols outside `packages/core/src/**` (until the scanner scope widens). The scanner checks presence only; reviewers still weigh whether the WHY is captured.

## Technology Versions

### Zod 4.x (MANDATORY)

**Rule**: All schema validation MUST use Zod ^4.0.0. Zod 3.x is prohibited.

```typescript
// CORRECT
import { z } from 'zod'  // version ^4.x in package.json

// WRONG — Zod 3 error syntax
z.string().min(1, { message: 'required' })  // use { error: 'required' } in Zod 4
```

### TypeScript 6.x Strict Mode (MANDATORY)

**Rule**: TypeScript must be 6.x with `"strict": true`. Both `packages/server/tsconfig.json` and `packages/dashboard/tsconfig.json` enforce this.

See `typescript-patterns.md` for rules (no `any`, explicit return types, etc.)

## TSDoc Comments

Use **TSDoc** format, not JSDoc closure style. Types come from the TypeScript signature — never repeat them in tags.

**Rule**: All **top-level** functions, classes, interfaces, types, enums, and `const`/`let`/`var` declarations need a `/** */` block comment explaining WHY/context, not restating the signature. This applies regardless of `export` status — module-internal helpers (`function isToolUseBlock`, `const SEARCH_MINUTES = 8 * 24 * 60`) benefit from the WHY just as much as public API, because the next reader is a fresh agent with no priors. The "exported only" scope is a human-codebase reflex; this codebase wants the wider check.

Inside function bodies, `//` line comments are the canonical format for inline rationale — TSDoc is reserved for declaration-level documentation.

**Rule**: `@param name - desc` (TSDoc style, no `{Type}` in the tag). Required when purpose is non-obvious.

**Rule**: `@returns` when the return value needs explanation beyond the type.

**Rule**: Use `{@link SymbolName}` for cross-references to symbols in this codebase.

```typescript
// WRONG — restates the signature
/** Returns the database singleton. */
export function getDb(): Database { ... }

// CORRECT — explains WHY and context
/**
 * Returns the process-wide SQLite singleton, creating and configuring it on
 * first call. Sets WAL mode, normal sync, busy timeout, and foreign keys, then
 * applies the full schema DDL so callers never need to think about init order.
 */
export function getDb(): Database { ... }
```

```typescript
// WRONG — JSDoc closure style
/**
 * @param {Database} db - The database
 * @param {string} table - Table name
 */
export function migrateAddColumn(opts: { db: Database; table: string }): void

// CORRECT — TSDoc, types from signature
/**
 * Idempotent column add. Harmless if the column already exists.
 *
 * @param opts.db - The SQLite database connection
 * @param opts.table - Table to alter
 */
export function migrateAddColumn(opts: { db: Database; table: string }): void
```

## Logging

### Rule: Use `createLogger()` from `@helios/core`

All structured logging uses `createLogger(moduleName)` from `@helios/core` (pino backend, NDJSON stdout).

```typescript
import { createLogger } from '@helios/core'

const logger = createLogger('my-module')

// Fields first, message last — always
logger.info({ sessionId, count }, 'sync complete')
logger.warn({ error: err.message, file }, 'parse error')
logger.debug({ taskId, pid }, 'task spawned')
```

**Acceptable uses of `console.*`** (Biome `noConsole: warn` exemptions):
- Server startup messages (`index.ts`)
- Script output (`scripts/doctor.ts`, `scripts/setup_otel.ts`)
- Dashboard dev server (`scripts/dev.ts`)
- Build scripts (`scripts/build.ts`, `scripts/build-once.ts`)

**Avoid `console.*` in**:
- Route handlers
- Library functions (`lib/`)
- Any hot path that runs per-request

## No Commented-Out Code

Delete dead code — git has history. No `// const oldThing = ...` blocks, no `// TODO: remove` left behind.

## Biome Enforcement

These rules are enforced by Biome linter (`biome.json`) and are CI gates:

- `noConsole: warn`
- `noNestedTernary: error`
- `noUselessTernary: error`
- `noUselessTypeConstraint: error`

Run: `bun run lint` to check, `bun run lint:fix` to auto-fix.

## Violation Response

When a hard requirement violation is detected:

1. **Stop** — do not proceed with the current task
2. **Flag** — clearly identify the violation
3. **Fix** — correct the violation before continuing
4. **Verify** — ensure the fix meets the requirement
