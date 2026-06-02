---
paths:
  - "packages/server/tests/**/*.test.ts"
  - "packages/dashboard/tests/**/*.spec.ts"
trigger_phrase:
  haiku: "bun test behavior newMemoryDb patterns"
  opus: "bun test rules newMemoryDb route testing"
  sonnet: "bun test conventions newMemoryDb route tests"
---

# Testing

## Enforcement

- `bun test` — actual test execution gates the build (pre-commit + CI)
- `biome:noExcessiveNestedTestSuites` — limits `describe()` depth
- review-only — `newMemoryDb()` over global mocks, test-naming conventions, "don't weaken tests to pass the suite" (see `agent-discipline.md`)

## Framework: `bun:test`

This project uses Bun's built-in test runner. No Jest, Vitest, or Mocha.

```typescript
import { describe, test, expect, beforeEach, mock } from 'bun:test'
```

## Test Location

Server tests live flat in `packages/server/tests/`. There are no subdirectories. Test files mirror the source module they cover:

```
packages/server/tests/
  accounts.test.ts        ← routes/accounts.ts
  cc_settings.test.ts     ← routes/cc_settings.ts
  field-notes.test.ts       ← routes/field-notes.ts
  field-notes-links.test.ts ← lib/field-notes-links.ts
  heartbeat.test.ts       ← lib/heartbeat.ts
  mcp_analyzer.test.ts    ← lib/mcp_analyzer.ts
  migrations.test.ts      ← db.ts (migrateAddColumn, execWrite)
  otlp_parse.test.ts      ← lib/otlp.ts
  scheduler.test.ts       ← lib/scheduler.ts
  sessions_timeline.test.ts ← routes/sessions.ts
  sync_sessions.test.ts   ← lib/sync_sessions.ts
  sync_subagents.test.ts  ← lib/sync_subagents.ts
  tasks_api.test.ts       ← routes/tasks.ts
  tokens_api.test.ts      ← routes/tokens.ts
```

E2E tests live in `packages/dashboard/tests/e2e/` and run with Playwright (`bun run test:e2e`).

## In-Memory Database

Use `newMemoryDb()` from `../db` for all route and lib tests. Never touch the real database:

```typescript
import { newMemoryDb } from '../db'
import type { Database } from 'bun:sqlite'

let db: Database
beforeEach(() => { db = newMemoryDb() })
```

## Route Testing Pattern

Instantiate routers directly, send `Request` objects, assert on `Response`:

```typescript
import { tasksRouter } from '../routes/tasks'

const app = tasksRouter(db)
const res = await app.fetch(new Request('http://localhost/', { method: 'GET' }))
expect(res.status).toBe(200)
const body = await res.json() as { total: number }
expect(body.total).toBe(2)
```

No HTTP server needs to start — Hono routers expose `.fetch()` directly.

## Rule: Test Behavior, Not Implementation

```typescript
// WRONG — testing implementation details
test('calls db.prepare with correct SQL', () => { ... })

// CORRECT — testing behavior
test('returns 404 when account id not in accounts.json', async () => {
  const res = await post('/99/switch')
  expect(res.status).toBe(404)
})
```

## Rule: Descriptive Test Names

```typescript
// WRONG
test('should work', () => { ... })
test('test migration', () => { ... })

// CORRECT — describes behavior and context
test('adds missing column', () => { ... })
test('no-op if column already exists', () => { ... })
test('swaps credentials and updates active file', async () => { ... })
```

## `mock.module()` Rules

**Critical**: module paths must match the exact string used in the production import.

```typescript
// CORRECT — matches the exact relative path used in routes/tasks.ts
mock.module('../lib/dispatcher', () => ({
  enqueue: () => {},
  emergencyStop: () => {},
  runningCount: () => 0,
  queueDepth: () => 0,
  runningTaskIds: () => [],
  emergencyStopAll: () => {},
}))
```

**Full surface required** — a partial mock makes un-stubbed exports `undefined` for all subsequent test files in the same run. Stub every named export of the target module.

**The module consuming the mock must be dynamically imported** after the mock is registered:

```typescript
mock.module('../lib/dispatcher', () => ({ ... }))
// then import the route that depends on it:
const { tasksRouter } = await import('../routes/tasks')
```

Exception: if the mock targets a transitive dependency (not the module under test), static import is acceptable because Bun hoists `mock.module` before static imports.

## No Snapshot Testing

Assert on specific values. No snapshot tests.

## No Shared Fixtures Directory

This codebase has no `tests/fixtures/` directory. Set up test state inline using `beforeEach`, temp directories (`mkdtempSync`), and `newMemoryDb()`.
