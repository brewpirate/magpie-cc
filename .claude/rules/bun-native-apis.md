---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "bun native file api rules"
  opus: "bun over node fs migration"
  sonnet: "prefer bun over node fs"
---

# Bun Native APIs

## Enforcement

- review-only — "prefer Bun.file over node:fs in new code", `node:` allowlist
- Future candidate for `biome:noRestrictedImports` once the path-pattern config lands (deferred follow-up #204).

## Rule: Use Bun APIs for File Operations in New Code

New code must use Bun's native file APIs instead of `node:fs`:

```typescript
// WRONG — node:fs
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
const content = readFileSync(path, 'utf-8')
writeFileSync(path, content)
if (existsSync(path)) { ... }

// CORRECT — Bun native
const content = await Bun.file(path).text()
await Bun.write(path, content)
if (await Bun.file(path).exists()) { ... }
```

## When This Applies

- **New files**: Always use Bun native APIs
- **Existing files**: Use `node:fs` if that's what the file already uses — don't mix patterns within a file
- **Significant rewrites**: If you're rewriting most of a file, migrate its file ops to Bun native

## Acceptable node: Imports

- `node:path` — Bun has no native replacement; `resolve`, `join`, `basename`, `dirname`, `relative` are all fine
- `node:child_process` — only for `execFileSync` in startup-only checks (see `async-patterns.md`)

## Bun-Specific APIs to Prefer

| Operation | Bun API | node: equivalent |
|-----------|---------|-----------------|
| Read file | `Bun.file(path).text()` | `readFileSync(path, 'utf-8')` |
| Read JSON | `Bun.file(path).json()` | `JSON.parse(readFileSync(...))` |
| Write file | `Bun.write(path, content)` | `writeFileSync(path, content)` |
| File exists | `Bun.file(path).exists()` | `existsSync(path)` |
| File size | `Bun.file(path).size` | `statSync(path).size` |
| Glob scan | `new Glob(pattern).scanSync()` | `glob` package |
| Subprocess | `Bun.spawn(['cmd', arg])` | `child_process.exec` |
| Test runner | `bun:test` | Jest / Vitest |
