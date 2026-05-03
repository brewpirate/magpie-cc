---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "newMemoryDb db injection test pattern"
  opus: "db injection newMemoryDb route test pattern"
  sonnet: "db injection testing pattern newMemoryDb"
---

# Dependency Injection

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

For modules that can't receive `db` as a parameter (e.g., the dispatcher which manages background processes), use `mock.module()` in tests:

```typescript
mock.module('../lib/dispatcher', () => ({
  enqueue: () => {},
  emergencyStop: () => {},
  runningCount: () => 0,
  queueDepth: () => 0,
  runningTaskIds: () => [],
  emergencyStopAll: () => {},
}))
```

## No Module-Level Mutable State

Never store request-scoped or operation-scoped state in module-level variables. The one acceptable exception is the `_db` singleton in `db.ts`, which is process-global by design.
