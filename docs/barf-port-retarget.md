# Porting tooling from barf-ts: retarget checklist

Helios shares ancestry with [barf-ts](https://github.com/viaanix/barf-ts). When
we lift a script, config, or rule from there, the copy lands with barf-shaped
config baked in — package names, glob extensions, data tables, ignore lists.
**The same bug has now shipped three times**:

- `knip` config arrived with barf workspace names and ignore-deps lists (#193 cleanup loop).
- `scripts/detect-duplication.ts` `KNOWN_PATTERNS` referenced `config.barfDir`, `'journals'`, `'streams'` — none of which exist in this tree (#195 item 1).
- `scripts/detect-orphan-duplicates.ts` `DEFAULT_PAIRS` was sized for `@barf/server ↔ @barf/worker`; the comments still referenced `packages/mastra/` which doesn't exist here (also #195 item 1).

Each time, the script *type-checked* and *ran* without error — it just didn't do anything useful, because every grep returned zero hits against a tree that doesn't contain `barfDir` or `journals`. The failure mode is silent.

This doc is the checklist. Follow it before adding any port to `git add`.

## TL;DR

Any leftover `barf` / `mastra` / `worker` / `journals` / `streams` token in a freshly-ported file is a **stale-port smell**. Grep the file. Don't ship if it has any.

```bash
grep -E 'barf|mastra|@barf|journals|streams|worker' <ported-file>
```

If grep returns nothing, the port is at least syntactically clean. Then walk the checklist below to confirm it's also *semantically* targeted at helios.

## The checklist

### 1. Package & workspace names

- Replace `@barf/<name>` with the helios equivalent or delete if no analogue exists.
- Helios packages are: `@helios/core`, `packages/dashboard`, `packages/server`, `packages/zqlite`. There is **no** `@helios/server` import alias; server uses relative imports (see `.claude/rules/imports-and-modules.md`).
- Check `package.json` `name` fields and any workspace globs (`workspaces: ["packages/*"]`).

### 2. Data tables (the silent-failure surface)

Tooling often ships with seed data that defines what it scans for. These are the most common silent-failure sources:

| Where | Shape | Helios fix |
|---|---|---|
| `KNOWN_PATTERNS` (scanners) | Array of `{ label, pattern }` | Replace with patterns that actually exist in this tree |
| `DEFAULT_PAIRS` (orphan scanner) | Array of `{ a, b, label }` | Set to `[]` unless there's an in-flight extraction; coincidental basename collisions across unrelated packages do **not** belong here |
| `ignoreDependencies` / `entry` (knip) | List of names / globs | Drop barf-only names; add helios-only entries; verify with a dry run |
| `paths` / `trigger_phrase` (`.claude/rules/`) | Frontmatter | Retarget globs to `packages/server/**` etc.; rewrite trigger phrases for helios concepts |

### 3. Glob extensions

barf-ts is `.ts`-only in places where helios has React and uses `.tsx`. Check every file glob in a ported tool:

```typescript
// WRONG — misses dashboard
const FILE_GLOB = 'packages/**/*.ts'

// CORRECT — covers both
const FILE_GLOB = 'packages/**/*.{ts,tsx}'
```

This was the bug at the core of [#192 §F4](https://github.com/brewpirate/helios/issues/192) — duplication detection silently skipped ~46% of the source.

### 4. Comments and examples

Doc comments often outlive the code they describe. Look for:

- File-header docblock that names `@barf/server` or other barf packages
- Inline examples (`// e.g. config.barfDir`)
- Issue references (`#205`, `#220` — these are barf issues unless verified)

Rewrite to helios terms or strip if the example carries no information here.

### 5. Run it once

Before staging:

```bash
# Whatever the ported script's entry point is — actually invoke it.
bun scripts/<ported-file>.ts
```

If it exits 0 and prints "no hits / no issues / etc.", that's the **expected silent-failure mode** if you skipped step 2. Eyeball the output: does it match what the script *should* be finding given your knowledge of this tree? Zero hits from a scanner that targets a real pattern is fine; zero hits from a scanner whose pattern doesn't exist here is a stale port.

### 6. Wire it up

If the tool is meant to be a CI gate (not just an ad-hoc command):

- Add to `.githooks/pre-commit` after a similar gate
- Add to `.github/workflows/ci.yml` `quality` job after a similar step
- Reference it from the relevant `.claude/rules/*.md` `## Enforcement` section
- Update its `KNOWN_PATTERNS` / config when you find a new candidate (so the gate keeps catching regressions of patterns you've already consolidated)

## Why this matters

The reason the same bug shipped three times is that the ported tooling *worked* — `bun knip` exited cleanly with the wrong config, the duplication scanner exited 0 because it was looking for the wrong strings. Failure was silent. The only way to catch it is to verify the tool against the tree it's now running on, not against the tree it was written for.

When in doubt, grep for `barf|mastra|worker|journals|streams` and read the hits.

## Cross-references

- `.claude/rules/broken-windows.md` — references this doc from the "duplication scanner" section
- `docs/knip-cleanup.md` — the original port that motivated this checklist
- [#193](https://github.com/brewpirate/helios/issues/193) — knip cleanup loop
- [#195](https://github.com/brewpirate/helios/issues/195) — tooling alignment tracker (this doc closes item 2)
