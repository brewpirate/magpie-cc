---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "error json response status route handling"
  opus: "route error json status code handling"
  sonnet: "route error response status code pattern"
---

# Error Handling

## Enforcement

- `biome:useThrowOnlyError` — `throw` only accepts `Error` (or subclasses)
- `biome:useThrowNewError` — `throw new Error(...)`, not `throw Error(...)`
- `scanner:duplication` — `errorMessage()` consolidation (no inline `instanceof Error ? .message : String(...)`)
- review-only — try-catch *scope* narrowing, inline JSON error shape, fire-and-forget pattern shape, "no Result types"

## Pattern: Inline JSON Errors in Routes

This codebase does not use a global error handler or typed error classes. Routes return JSON error responses directly:

```typescript
// CORRECT — explicit status + JSON error body
if (!account) return c.json({ error: 'not found' }, 404)
if (!body.prompt) return c.json({ error: 'prompt required' }, 400)
return c.json({ error: String(e) }, 500)
```

There is no `AppError`, `ProviderError`, or HTTP middleware that maps error codes to statuses.

## Try-Catch Scope

Use try-catch narrowly around the specific I/O that can fail. Do not wrap entire route handlers:

```typescript
// CORRECT — narrow try-catch around file I/O
let content: string
try {
  content = await Bun.file(path).text()
} catch {
  return c.json({ error: 'file not found' }, 404)
}

// WRONG — catching everything including programmer errors
try {
  const rows = db.prepare(...).all()
  const filtered = rows.filter(...)
  return c.json(filtered)
} catch (e) {
  return c.json({ error: String(e) }, 500)
}
```

## Unknown Catches

When catching `unknown`, coerce before using:

```typescript
catch (err) {
  return c.json({ error: err instanceof Error ? err.message : String(err) }, 500)
}
```

## Fire-and-Forget Background Work

Background operations (sync loops, intervals) swallow errors silently to avoid crashing the server. Use empty catch blocks and keep the scope minimal:

```typescript
syncSessions(db).catch((_e) => {})

setInterval(async () => {
  try {
    await syncSessions(db)
  } catch (_e) {}
}, SYNC_INTERVAL)
```

## No Result Types

This codebase uses standard `async/await` + `throw`. Functions return `Promise<T>` and throw on failure. Do not introduce Result types or neverthrow.
