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
- `scanner:tsdoc-presence` — `bun scripts/detect-tsdoc.ts`, runs in pre-commit + CI via `scripts/scan.ts`. Flags **exported top-level declarations** missing a preceding `/** */` block under the scoped roots (scope: `packages/**/*.ts` + `.tsx`, excluding tests / scripts / generated route tree). Carve-outs (encoded in the scanner, not per-file): `db/tables/**` accepts a file-level packageDocumentation block in lieu of per-export TSDoc; Zod-literal `const XSchema = z.object(…)` and `type X = z.infer<typeof XSchema>` shapes are skipped wherever they appear (universal carve-out); `hookFor({...})` factory hooks in the dashboard are skipped (template-shape); TanStack Router `Route` declarations are skipped (file path is the URL); function overload signatures without a body are skipped (the implementation signature carries the doc). Closes the previously review-only "TSDoc presence" gap.
- `package.json` peerDeps lock — Zod 4.x (not lint-gated; structural)
- review-only — TSDoc *content* quality across all exported symbols. The scanner checks presence only; reviewers still weigh whether each block captures the WHY rather than restating the signature. Issue #311 tracks adding `@microsoft/tsdoc` syntax validation as a second pass on top of presence.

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

**Rule**: All **exported** top-level functions, classes, interfaces, types, enums, and `const`/`let`/`var` declarations need a `/** */` block comment explaining WHY/context, not restating the signature.

Inside function bodies, `//` line comments are the canonical format for inline rationale — TSDoc is reserved for declaration-level documentation. Module-internal helpers (non-exported declarations) are review-only — adding TSDoc is encouraged when the WHY is non-obvious, but not gated.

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
