---
paths:
  - "packages/**/*.{ts,tsx}"
trigger_phrase:
  haiku: "relative imports alias path conventions"
  opus: "import paths alias relative module conventions"
  sonnet: "import path conventions alias relative"
---

# Imports and Modules

## Monorepo Structure

Two packages, no shared `packages/core`:

- `packages/server/` — Hono API server, SQLite, session sync, OTEL ingest
- `packages/dashboard/` — React SPA (TanStack Router + Query)

There are **no `@barf/*` path aliases**. Each package uses its own convention.

## Server Package: Relative Imports

Server code (`packages/server/`) uses **relative imports** for all intra-package references. No `@/` alias is configured in the server tsconfig.

```typescript
// CORRECT — relative within packages/server/
import { getDb } from '../db'
import { execWrite } from '../db'
import { ErrorSchema } from '../lib/openapi_schemas'
import type { Database } from 'bun:sqlite'

// WRONG — @/ alias does not exist in server
import { getDb } from '@/db'
```

## Dashboard Package: `@/` Alias

Dashboard code (`packages/dashboard/src/`) uses the `@/` alias (maps to `packages/dashboard/src/`):

```typescript
// CORRECT
import { Card } from '@/components/ui/Card'
import { useHealth } from '@/hooks/useQueries'
import type { Session } from '@/lib/schemas'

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
