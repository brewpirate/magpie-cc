---
title: Use Activity Component for Show/Hide
impact: MEDIUM
impactDescription: preserves state/DOM
tags: rendering, activity, visibility, state-preservation
---

## Use Activity Component for Show/Hide

> **Warning:** `<Activity>` is an **experimental/canary-only** React API (not available in stable React 19). Only use this in projects running React canary builds. For stable React, use CSS `display: none` or conditional rendering with state preservation via a ref or key pattern.

Use React's `<Activity>` to preserve state/DOM for expensive components that frequently toggle visibility.

**Usage (React canary only):**

```tsx
import { Activity } from 'react'

function Dropdown({ isOpen }: Props) {
  return (
    <Activity mode={isOpen ? 'visible' : 'hidden'}>
      <ExpensiveMenu />
    </Activity>
  )
}
```

**Stable alternative (CSS-based):**

```tsx
function Dropdown({ isOpen }: Props) {
  return (
    <div style={{ display: isOpen ? 'block' : 'none' }}>
      <ExpensiveMenu />
    </div>
  )
}
```

Both approaches avoid expensive re-renders and state loss.
