---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "newMemoryDb db injection test pattern"
  opus: "db injection newMemoryDb route test pattern"
  sonnet: "db injection testing pattern newMemoryDb"
---

# Dependency Injection

## Enforcement

- `biome:plugin .biome-plugins/db-singleton-injection.grit` — flags `getDb()` calls AND `import { getDb }` in `packages/server/**/*.ts` outside the entry point (`index.ts`), the singleton's own module (`db.ts`), `scripts/**`, and `tests/**`. Closes the previously review-only gap. Detection-only (no autofix); refactor to accept `db` as a parameter, or — for genuine no-clean-refactor cases — use `mock.module()` per the escape hatch documented below.
- review-only — broader "db as primary injectable" patterns the gate can't catch (e.g. routes that accept `db` but then call into a lib function that re-imports the singleton transitively). Tests would still fail loudly under `newMemoryDb()` swaps in those cases, but the gate is per-file and can't see through indirection.

## Pattern: `db` as the Primary Injectable

Routes and lib functions receive a `Database` instance as a parameter rather than importing a singleton. This allows tests to substitute `newMemoryDb()` without patching globals.

```typescript
// CORRECT — db passed in, not imported
export function tasksRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()
  app.get('/', (c) => {
    const rows = db.prepare('SELECT * FROM ops_tasks').all()
    return c.json(rows)
  })
  return app
}

// WRONG — importing the singleton directly inside the route
import { getDb } from '../db'
export function tasksRouter(): OpenAPIHono {
  const db = getDb()  // untestable without mocking the module
  ...
}
```

## Singleton at the Entry Point Only

`getDb()` is called once in `packages/server/index.ts` and the resulting `Database` instance is threaded into all routes and lib functions. Lib code that needs the db accepts it as a parameter.

```typescript
// index.ts — singleton created here, passed everywhere
const db = getDb()
app.route('/tasks', tasksRouter(db))
app.route('/sessions', sessionsRouter(db))
```

## Module-Level Mocking via `mock.module()`

In rare cases where a module truly cannot accept its dependencies as parameters (no clean refactor available), use `mock.module()` in tests. Most lib modules — including the dispatcher (`createDispatcher`) — now expose a factory that returns an instance, so tests inject a fake instance instead of patching the module:

```typescript
// CORRECT — inject a no-op Dispatcher into the router under test
import type { Dispatcher } from '../lib/dispatcher'

const noopDispatcher: Dispatcher = {
  enqueue: () => {},
  emergencyStop: () => {},
  emergencyStopAll: () => {},
  injectMessage: () => true,
  runningCount: () => 0,
  queueDepth: () => 0,
  runningTaskIds: () => [],
}

const app = tasksRouter(db, noopDispatcher)
```

Reach for `mock.module()` only when no factory seam exists; prefer to add one.

## No Module-Level Mutable State

Never store request-scoped or operation-scoped state in module-level variables. The one acceptable exception is the `_db` singleton in `db.ts`, which is process-global by design.
