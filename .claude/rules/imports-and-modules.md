---
paths:
  - "packages/**/*.{ts,tsx}"
trigger_phrase:
  haiku: "relative imports alias path conventions"
  opus: "import paths alias relative module conventions"
  sonnet: "import path conventions alias relative"
---

# Imports and Modules

## Enforcement

- `biome:noReExportAll` — disallows `export *`
- `knip` — surfaces unused exports + dead modules across the package graph
- `tsc` — module resolution for `@helios/core`, `@/` alias, relative paths
- `scanner:discipline` — bans cross-directory `from '../...'` imports in `packages/dashboard/src/` (forces `@/` alias usage)
- review-only — `node:` allowlist, `mock.module()` path-string matching, group ordering of imports

## Monorepo Structure

Three packages:

- `packages/core/` — `@helios/core` shared schemas, logger factory, and cron utilities
- `packages/server/` — Hono API server, SQLite, session sync, OTEL ingest
- `packages/dashboard/` — React SPA (TanStack Router + Query)

There are **no `@barf/*` path aliases**. Each package uses its own convention.

## Shared Package: `@helios/core`

Domain Zod schemas, the `createLogger()` factory, and cron utilities live in `@helios/core`. Both `packages/server` and `packages/dashboard` depend on it.

```typescript
// Import domain types and schemas — both packages
import { SessionSchema, type Session } from '@helios/core'
import { parseCron, nextFireAt } from '@helios/core'
import { createLogger } from '@helios/core'

// Schemas that live in core:
//   SessionSchema, LiveSessionSchema, SkillSchema
//   McpServerSchema, McpToolSchema
//   TaskSchema, ScheduleSchema, CreateTaskBody, CreateScheduleBody, PatchScheduleBody
//   DecisionSchema, AnswerBody, InboxMessageSchema
//   ErrorSchema, OkSchema, RangeQuery, UuidParam
```

## Server Package: Relative Imports

Server code (`packages/server/`) uses **relative imports** for all intra-package references. No `@/` alias is configured in the server tsconfig.

```typescript
// CORRECT — relative within packages/server/
import { getDb } from '../db'
import { execWrite } from 'zqlite'
import { ErrorSchema, TaskSchema } from '@helios/core'
import type { Database } from 'bun:sqlite'

// WRONG — @/ alias does not exist in server
import { getDb } from '@/db'

// WRONG — execWrite, migrateAddColumn, migrateDropColumn live in zqlite,
// not in ../db (the duplicate ../db copies were removed in #98).
import { execWrite } from '../db'
```

## Dashboard Package: `@/` Alias

Dashboard code (`packages/dashboard/src/`) uses the `@/` alias (maps to `packages/dashboard/src/`):

```typescript
// CORRECT — shared types from core
import type { Session } from '@helios/core'

// CORRECT — dashboard-specific types from local schemas
import type { SessionsResponse } from '@/lib/schemas'

// CORRECT — local component
import { Card } from '@/components/ui/Card'

// WRONG — relative cross-directory import
import { Card } from '../../components/ui/Card'
```

Within the same directory, `./sibling` relative imports are fine.

## Import Organisation

Group imports in this order, separated by blank lines:

1. External dependencies (`bun:sqlite`, `hono`, `zod`, `react`, etc.)
2. `node:` built-ins (`node:fs`, `node:path`, `node:os`)
3. Intra-package imports (`../db`, `@/lib/schemas`, etc.)
4. Type-only imports (`import type { ... }`) — inline `type` qualifiers on value imports (`import { type Foo, bar }`) are also acceptable

## `mock.module()` Path Matching

`mock.module()` paths must match the **exact string** used in production imports. Server tests use relative paths because server production code uses relative paths:

```typescript
// CORRECT — matches the string in the route file being tested
mock.module('../lib/dispatcher', () => ({
  enqueue: () => {},
  emergencyStop: () => {},
  runningCount: () => 0,
  queueDepth: () => 0,
  runningTaskIds: () => [],
  emergencyStopAll: () => {},
}))

// WRONG — different path form, mock silently does nothing
mock.module('lib/dispatcher', () => ({ ... }))
```

## No Barrel Files

This codebase does not use `index.ts` barrel re-exports. Import from the specific module file directly.
