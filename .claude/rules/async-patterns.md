---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "promise await fire forget subprocess safety"
  opus: "async promise await subprocess safety patterns"
  sonnet: "await promise subprocess safety patterns"
---

# Async Patterns

## Enforcement

- `biome:noFloatingPromises` — every Promise must be awaited or `.catch()`-ed
- `biome:useAwait` — `async` functions must contain at least one `await`
- review-only — `Promise.all` for independent ops, SSE streaming shape, SQLite write serialisation, background-interval guard variable

## Rule: Always Await Promises

Never fire-and-forget without explicit error handling.

```typescript
// WRONG — errors silently lost
syncSessions(db)

// CORRECT — await
await syncSessions(db)

// CORRECT — explicit fire-and-forget with suppressed error (background task)
syncSessions(db).catch((_e) => {})
```

## Rule: `Promise.all` for Independent Operations

```typescript
// WRONG — sequential when parallel is possible
const sessions = await listSessions(db)
const skills = await listSkills(db)

// CORRECT — parallel execution
const [sessions, skills] = await Promise.all([
  listSessions(db),
  listSkills(db),
])
```

## SSE Streaming

SSE endpoints use `ReadableStream` and return a streaming `Response`. Do not buffer SSE output — stream directly so clients receive events in real time:

```typescript
// CORRECT — streaming SSE response
return new Response(
  new ReadableStream({
    start(controller) {
      const send = (data: string) =>
        controller.enqueue(new TextEncoder().encode(`data: ${data}\n\n`))
      // ... push events
    },
  }),
  { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } },
)
```

## Subprocess Safety

Use `Bun.spawn()` with array arguments for subprocesses — never shell string interpolation:

```typescript
// WRONG — shell injection risk
exec(`git log --oneline ${userInput}`)

// CORRECT — array args, no shell
const proc = Bun.spawn(['git', 'log', '--oneline', userInput], { stdout: 'pipe' })
await proc.exited
```

## SQLite Write Serialisation

Wrap concurrent writes in `execWrite()` from `zqlite` to prevent `SQLITE_BUSY` under load:

```typescript
import { execWrite } from 'zqlite'

execWrite(db, () => {
  db.prepare('INSERT INTO ...').run(...)
  db.prepare('UPDATE ...').run(...)
})
```

`execWrite` uses `BEGIN IMMEDIATE` so concurrent writers queue on the reserved lock rather than racing. If the callback throws AND `ROLLBACK` itself also fails, `execWrite` throws `TransactionRollbackError` (from `zqlite`) preserving both errors — never silently swallow this in a `catch` block; log it and surface it.

## Background Intervals

Background loops in `index.ts` use `setInterval`. Keep them defensive — catch all errors and use a guard variable to prevent overlapping runs:

```typescript
let syncRunning = false
setInterval(async () => {
  if (syncRunning) return
  syncRunning = true
  try {
    await syncSessions(db)
  } catch (_e) {
  } finally {
    syncRunning = false
  }
}, SYNC_INTERVAL)
```
