---
title: Hoist Static I/O to Module Level
impact: HIGH
impactDescription: avoids repeated file/network I/O per request
tags: server, io, performance, route-handlers
---

## Hoist Static I/O to Module Level

**Impact: HIGH (avoids repeated file/network I/O per request)**

When loading static assets (fonts, templates, config files) in route handlers, hoist the I/O operation to module level. Module-level code runs once when the module is first imported, not on every request.

**Incorrect: reads file on every request**

```typescript
// routes/email.ts
export const emailRoute = new Hono()

emailRoute.post('/send', async (c) => {
  // Runs on EVERY request — expensive!
  const template = await Bun.file('./templates/welcome.html').text()
  const config = await Bun.file('./email-config.json').json()

  return sendEmail(template, config, await c.req.json())
})
```

**Correct: loads once at module initialization**

```typescript
// routes/email.ts
export const emailRoute = new Hono()

// Module-level: runs ONCE when module is first imported
const templatePromise = Bun.file('./templates/welcome.html').text()
const configPromise = Bun.file('./email-config.json').json()

emailRoute.post('/send', async (c) => {
  // Await the already-started promises
  const [template, config] = await Promise.all([templatePromise, configPromise])

  return sendEmail(template, config, await c.req.json())
})
```

**When to use this pattern:**

- Loading email or notification templates
- Reading configuration files that don't change at runtime
- Loading static assets that are the same for every request

**When NOT to use this pattern:**

- Assets that vary per request or user
- Files that may change during runtime (use caching with TTL instead)
- Large files that would consume too much memory if kept loaded
