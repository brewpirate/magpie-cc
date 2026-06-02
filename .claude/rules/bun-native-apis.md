---
paths:
  - "packages/server/**/*.ts"
trigger_phrase:
  haiku: "filesystem facade no node fs imports"
  opus: "use magpie core fs facade no node fs"
  sonnet: "use facade not node fs"
---

# Filesystem Access via the Facade

## Enforcement

- `biome:plugin .biome-plugins/node-fs-facade.grit` — flags `import … from 'node:fs'` / `'node:fs/promises'` anywhere except the path-aware allowlist (facade itself, `*/scripts/**`, `*/tests/**`). Closes Tier-1 plugin #2 of #282. Scope + allowlist live in `biome.json` `overrides`.
- `biome:plugin .biome-plugins/bun-file-facade.grit` — flags direct `Bun.file` / `Bun.write` / `Bun.Glob` use AND `import { Glob } from 'bun'` outside the same allowlist (type-only imports excluded per the `node-fs-facade` precedent). Closes the "use the facade" half of the rule (node-fs-facade covers "don't import node:fs"). **Landed warn-only with ~45 existing fires**; cleanup is per-site in normal work since one site (`dispatcher.ts` uses `Bun.file(...)` as a `Bun.spawn` stream sink) may require a facade extension rather than a 1:1 rewrite.
- `biome:plugin .biome-plugins/bun-spawn-facade.grit` — flags direct `Bun.spawn` / `Bun.spawnSync` / `Bun.which` use AND value-imports of `node:child_process` / `child_process` outside the same allowlist (type-only imports excluded per the same precedent). Closes the subprocess half of the rule. **Landed warn-only with 1 existing production fire** (`packages/server/lib/terminal_ws.ts:65` — PTY shell spawn); migration to `spawnSubprocess` is a per-site follow-up.
- Native `biome:noRestrictedImports` (for the node:fs half) is still a candidate to replace the custom plugin once Biome's path-pattern config lands (deferred follow-up #204), but the GritQL plugins already cover the rule today.

## Rule: Use `@magpie/core/fs` for All Filesystem Operations

Every filesystem operation in production code goes through the
`@magpie/core/fs` facade. Direct imports of `node:fs` or
`node:fs/promises` are not allowed outside the facade itself, build
tooling, and test setup.

```typescript
// WRONG — direct node:fs
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
const content = readFileSync(path, 'utf-8')
writeFileSync(path, content)
if (existsSync(path)) { ... }

// WRONG — even one direct import "for one thing"
import { renameSync } from 'node:fs'
renameSync(tmp, real)

// CORRECT — facade only
import {
  readFileSync,
  writeFileSync,
  existsSync,
  renameFileSync,
} from '@magpie/core/fs'
const content = readFileSync(path)
writeFileSync(path, content)
if (existsSync(path)) { ... }
renameFileSync(tmp, real)
```

## Why

The facade is the single seam between the codebase and the underlying
filesystem runtime. Two recent migrations (#215 `node:fs` → Bun-native;
#220 facade scaffold) showed that letting `node:fs` sprawl across N
callers means every future swap touches N files. Centralising the
imports means the next migration (Bun ships sync APIs, we move off Bun,
etc.) touches one file.

See `feedback_isolate_dependency_boundaries` memory.

## What the Facade Covers

Anything filesystem-related. Read the facade module header at
`packages/core/src/fs/index.ts` for the full op map. Highlights:

| Need | Facade op |
|---|---|
| Read text | `readFile` / `readFileSync` |
| Read bytes | `readBytes` / `readBytesSync` |
| Read range of bytes (tail / seek) | `readBytesRange` / `readBytesRangeSync` |
| Write text | `writeFile` / `writeFileSync` |
| Write bytes | `writeBytes` / `writeBytesSync` |
| Atomic concurrent append | `appendFileSync` (sync only — atomicity is a sync-syscall property) |
| Non-atomic append | `appendFile` (async, single-writer paths only) |
| Copy file | `copyFile` |
| Atomic rename | `renameFile` / `renameFileSync` |
| Set file mode | `chmodFile` |
| Delete file | `unlink` |
| File exists | `exists` / `existsSync` |
| Size only | `fileSize` |
| Mtime only | `lastModifiedMs` |
| Combined stat (mtime+size+isDir, ENOENT-aware) | `stat` / `statSync` |
| Recursive mkdir | `ensureDir` / `ensureDirSync` |
| Glob scan | `globFiles` |
| Directory list with entry types | `listEntries` / `listEntriesSync` |

## Sync vs Async

- **Async by default.** Most callers are inside route handlers, lib
  functions, or sync loops that can use `await`.
- **Sync variants for module-init paths.** `db.ts` runs at import time;
  `index.ts` startup checks run before the server starts; these use
  `*Sync` variants.
- **Sync `appendFileSync` for atomic appenders.** `O_APPEND`'s atomicity
  is a sync-syscall property — async wrappers cannot provide it. The
  dispatcher queue, field notes, and OTEL debug sink use `appendFileSync` on
  purpose.

## Acceptable `node:` Imports

- `node:path` — Bun has no native replacement; `resolve`, `join`,
  `basename`, `dirname`, `relative` are all fine
- `node:os` — `homedir`, `tmpdir`, etc.
- Tests — `node:fs` and `node:child_process` are fine for test setup
  (e.g. `chmodSync` to test EACCES paths, ad-hoc `spawn` for fixtures);
  production rule does not apply to `packages/*/tests/`
- Build scripts — `dashboard/scripts/build*.ts` may use `node:fs/promises`
  for build-output operations

**Removed from this allowlist** (now covered by the facade):

- `node:child_process` — production code uses `spawnSubprocess` /
  `whichBinary` from `@magpie/core/fs`. The previous carve-out is
  obsolete; gated by `.biome-plugins/bun-spawn-facade.grit` (warn-only
  outside the path-aware allowlist).
