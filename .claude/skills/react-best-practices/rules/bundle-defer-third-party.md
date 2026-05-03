---
title: Defer Non-Critical Third-Party Libraries
impact: MEDIUM
impactDescription: loads after hydration
tags: bundle, third-party, analytics, defer
---

## Defer Non-Critical Third-Party Libraries

Analytics, logging, and error tracking don't block user interaction. Load them after hydration using `React.lazy` and a `useEffect` mount guard.

**Incorrect (blocks initial bundle):**

```tsx
import { Analytics } from './analytics'

export function App() {
  return (
    <>
      <Router />
      <Analytics />
    </>
  )
}
```

**Correct (loads after hydration):**

```tsx
import { lazy, Suspense, useEffect, useState } from 'react'

const Analytics = lazy(() => import('./analytics').then(m => ({ default: m.Analytics })))

export function App() {
  const [isMounted, setIsMounted] = useState(false)

  useEffect(() => { setIsMounted(true) }, [])

  return (
    <>
      <Router />
      {isMounted && (
        <Suspense fallback={null}>
          <Analytics />
        </Suspense>
      )}
    </>
  )
}
```
