# Knip dead-code cleanup loop

[Knip](https://knip.dev) finds unused files, exports, dependencies, and types
across the helios workspace. It's wired into `package.json` as a set of scoped
scripts (and a single CI gate, when the local run is clean). This doc covers
when to use which script, the commit-before-fix discipline that auto-fix runs
require, the `@knip-preserve` protocol for exports knip can't see, and the
blind spots to check before deleting flagged code.

## TL;DR — choose the script based on the question

| Question | Script | Notes |
|---|---|---|
| *"What's unused across the workspace?"* | `bun run knip` | Default sweep with caching. Read-only. Run this first. |
| *"Give me a markdown report I can paste."* | `bun run knip:report` | Same analysis, `markdown` reporter. |
| *"Are barrel re-exports being checked?"* | `bun run knip:strict-exports` | Adds `--include-entry-exports`. Run as a separate audit pass. |
| *"What's unused in production source only?"* | `bun run knip:prod` | Excludes tests + devDependencies. "Dead in shipped code." |
| *"Aggressive audit — direct deps only."* | `bun run knip:strict` | Highest false-positive risk. Occasional check, not default. |
| *"Just the file findings."* | `bun run knip:files` | Narrows output to `Unused files`. |
| *"Just the export findings."* | `bun run knip:exports` | Narrows output to `Unused exports`. |
| *"Just the dependency findings."* | `bun run knip:deps` | Narrows output to `Unused dependencies`. |
| *"Watch mode while cleaning."* | `bun run knip:watch` | Re-runs on file changes. |
| *"CI gate (max-issues = 0)."* | `bun run knip:ci` | Strict; what CI runs once the baseline is clean. |

There is no `knip:fix-*` script — auto-fix is opt-in per invocation
(`bun x knip --fix --fix-type=exports` etc.) so it never runs on a dirty tree
by mistake. See the cleanup-loop section below for the discipline.

## The cleanup-loop progression

Knip's auto-fix commands are bisected by risk. Each phase is a separate commit,
gated by `bun run check` + `bun run lint` + `bun test` before commit.

### Phase 1 — `bun run knip` baseline

Read-only. Captures the current state of the tree. Output is the working list
for the rest of the loop.

```bash
bun run knip                                  # default sweep
bun run knip:report > /tmp/knip-baseline.md   # markdown to share
```

### Phase 2 — auto-fix unused exports (low-risk)

Removes unused `export` declarations. Does **not** delete whole files. Lowest
risk because file structure stays intact — only the unused declarations are
stripped.

**Discipline (load-bearing):**

1. **Commit pending work first.** This modifies files in place. Mixing it with
   uncommitted work makes review ambiguous.
2. **Review the diff before re-staging.** Exports used via dynamic patterns
   (string-key lookups, mock targets, JSX-as-string) can be misclassified.
3. **Run the gates before committing.** Smaller per-phase scope means easy
   revert if a regression shows up.

```bash
git status                                    # tree must be clean
bun x knip --fix --fix-type=exports --format  # auto-fix
git diff                                      # review every change
bun run check && bun run lint && bun test     # gates
git add -p && git commit -m "chore: knip --fix-exports sweep"
```

### Phase 3 — auto-fix unused dependencies (medium-risk)

Removes unused entries from `package.json` files. Higher risk than Phase 2
because deps can be consumed via patterns knip's TS/JS analysis can't see —
**run the config-resolved-consumer audit (Phase 3.5) first.**

```bash
git status
bun x knip --fix --fix-type=dependencies
git diff package.json packages/*/package.json
bun install                                   # let lockfile catch up
bun run check && bun run lint && bun test
git add -p && git commit -m "chore: knip --fix-deps sweep"
```

### Phase 3.5 — config-resolved-consumer audit (before Phase 3)

Knip is TS/JS-only. Deps consumed via a **string package name in a config file**
are invisible to it. Before removing any dep, grep these surfaces:

| Consumer surface | Pattern to grep |
|---|---|
| Tailwind v4 CSS | `@plugin "..."` / `@import "..."` in `**/*.css` |
| PostCSS / Vite plugin arrays | string entries in `postcss.config.*`, `vite.config.*` |
| Biome plugin arrays | string entries in `biome.json` |
| TypeScript paths | `compilerOptions.paths`, `references[].path` in `tsconfig.json` |

For each dep knip wants to remove, run a targeted grep:

```bash
grep -rn "@plugin \"$DEP\"\|@import \"$DEP\"" packages/*/src --include="*.css"
```

If the grep hits, add the dep to `knip.jsonc:ignoreDependencies` with an inline
comment naming the consumer file. Don't try to teach knip about CSS — it's the
wrong layer.

### Phase 4 — manual unused-files triage

Each file in the `Unused files` report is a per-finding manual decision. Some
"unused" files are entry points knip can't see (Bun.spawn targets, dynamic
imports, future-feature stubs, test fixtures).

For each file:

1. Grep the basename: `grep -rn "filename-without-ext" packages/ --include="*.ts" --include="*.tsx"`
2. Look for dynamic imports: `grep -rn "import(" packages/ --include="*.ts"`
3. Check for Bun.spawn / Worker entry: any file passed as a string argument.
4. **Use `--trace-file`** (see Trace flags below) — knip's native explanation.
5. If genuinely dead → delete in a focused commit. If reachable via a pattern
   knip can't see → add to `knip.jsonc:ignore` with a comment explaining why.

When confident a batch is deletable:

```bash
bun x knip --fix --fix-type=files --allow-remove-files --format
```

Same commit-before-fix discipline. `--allow-remove-files` is the explicit
opt-in for file deletion; it's intentionally not in any default script.

## Trace flags — receipts for arguing with a finding

Knip's three trace flags are how you debug a finding before deleting code based
on it. Use them per finding type — don't grep-by-hand when knip's native
answer is one flag away.

| Flag | When to use |
|---|---|
| `--trace-export <name>` | Knip says an export is unused. Trace shows where it's exported and every import location knip considered. Empty trace = genuinely unused; non-empty trace that knip then dismissed = config/entry gap. |
| `--trace-dependency <name>` | Knip lists a dep as unused (or unlisted). Trace shows every file knip considered importing it. Useful for dynamic, type-only, or string-key resolution. |
| `--trace-file <path>` | Knip says a file is unused. Trace shows knip walking from entry → consumers and what failed to reach this file. The most common diagnostic for the "load-bearing shim flagged as dead" failure mode. |

Run trace flags **before** `--fix-type=files --allow-remove-files`. The trace is
the manual triage step Phase 4 prescribes.

## What knip can't see — blind-spot table

Several real-consumer patterns are invisible to knip. When a finding looks
wrong, check this table before deleting:

| Blind spot | Example | Mechanism to preserve |
|---|---|---|
| **CSS `@plugin` / `@import`** | `tailwindcss` resolved at CSS-compile time | `knip.jsonc:ignoreDependencies` with inline comment |
| **`npx` / external-PATH binaries** | `playwright` invoked from `test:e2e` | `knip.jsonc:ignoreBinaries` |
| **CLI route generators** | `@tanstack/router-cli` invoked by `tsr` | `knip.jsonc:ignoreDependencies` |
| **String-key `mock.module()` targets** | `mock.module('../lib/dispatcher', () => ({...}))` in tests | `@knip-preserve` tag on the export(s) with rationale |
| **Mock objects matching a module's export shape** | Test mocks listing exports as property keys to satisfy the contract | `@knip-preserve` tag |
| **Planned production wiring blocked on an open issue** | A hook awaiting a UI feature PR | `@knip-preserve` tag with `until #NNN closes` |
| **Bun.spawn / new Worker() with string-path targets** | Worker entry passed as a path argument | `knip.jsonc:entry` for that workspace |
| **Dynamic `import('./foo')` resolved at runtime** | Plugin loader walking a directory | Add resolved files to `knip.jsonc:entry` |
| **TypeScript `paths` + project references** | Cross-package type-only imports | Verify `knip.jsonc:workspaces.<pkg>.entry` covers the consumer |

The blind spots fall into two categories:

- **String-resolved at runtime / config time** — knip's static lens never sees
  the consumer. Preserve permanently or until the resolution mechanism changes.
- **Open-issue-blocked** — knip sees no consumer because none has been wired
  yet. Preserve with `@knip-preserve` until the issue closes; remove the tag in
  the same PR that wires the consumer.

## Per-export preserves — the `@knip-preserve` tag protocol

Some exports look unused to knip but exist for reasons knip's static lens can't
see — test-mock contracts, planned wiring, disabled-test consumers, intentional
aliases. File-level `knip.jsonc:ignore` is the wrong tool for these: ignoring
the whole file would shadow real findings in adjacent exports.

The right tool is the **`@knip-preserve` TSDoc tag** + the negative tag-filter
in `knip.jsonc`:

```jsonc
// knip.jsonc
"tags": ["-knip-preserve"]
```

```typescript
// At the export site:
/**
 * Resets the in-memory session-reader cache for tests.
 *
 * @knip-preserve test-mock contract — referenced as a mock-shape key in
 *   `packages/server/tests/triage_signals_api.test.ts:76`. Knip can't see
 *   string-key mock targets; preserve until the test fixture refactors.
 */
export function _resetCache(): void { ... }
```

Knip's `-tag` exclusion suppresses **only** the tagged export, not its
containing file. Adjacent exports in the same file remain analyzed.
(Source: [knip.dev/reference/configuration#tags](https://knip.dev/reference/configuration#tags).)

### Required content of every `@knip-preserve` tag

1. **Reason** in 1–3 words (`test-mock contract`, `planned production wiring`,
   `disabled-test context`, `intentional named alias`).
2. **Receipt** — file:line of the consumer knip can't see, OR issue reference
   (`#160`, `#175 / #219`).
3. **Expected lifetime** — `until <issue> closes`, `until fixture refactors`,
   or `permanent intentional`.

A tag without rationale is a code-review failure, not a knip failure.

### Primary blocker convention — first-ref-is-primary

When a rationale cites multiple issue references, the **first `#NNN`** is the
**primary blocker**. Subsequent refs are historical context. The audit's
staleness check tests **only the primary**, so an OPEN audit-trail ref cannot
mask a CLOSED primary blocker.

**Ordering rule for new rationales:** the actual blocker comes first, even when
prose flow would put context earlier.

### Periodic re-validation — `bun run audit:knip-preserves`

`@knip-preserve` is a one-way valve: once tagged, knip stops monitoring that
export. When the blocker closes, the tag should be removed (or its rationale
corrected, if the closed issue wasn't the actual blocker).

The audit script reports every `@knip-preserve` tag and classifies them:

- **OK** — primary blocker OPEN, OR no issue refs and at least one file:line
  receipt.
- **Stale** — primary blocker CLOSED. Re-validate per-finding.
- **Anchorless** — no issue ref AND no file:line receipt. Add an anchor or
  remove the tag.

The audit is **a report tool, not a gate** — it exits 0 in all cases and is
not wired into CI. Cadence: quarterly, alongside the dead-code sweep.

It depends on `gh issue view`, which inherits whatever account `gh` is
currently authenticated as. If every issue returns NOT_FOUND, run with
`GH_TOKEN="$(gh auth token --user brewpirate)"` so lookups hit the account
that can see this repo.

### When NOT to use `@knip-preserve`

- The export is genuinely dead → delete it.
- Multiple exports in the same file are all unused for the same reason →
  file-level `knip.jsonc:ignore` is appropriate.
- The duplicate is a re-export aliasing pattern → collapse via import-side
  rename (`import { foo as bar }`), eliminating the duplicate entirely.

## Workspace coverage — keep `knip.jsonc` in sync with `package.json:workspaces`

Knip's analysis is per-workspace; missing a workspace produces silent false
positives. When adding a member to `package.json:workspaces`:

1. Add a corresponding entry to `knip.jsonc:workspaces` if it needs override
   beyond defaults (library packages with `main`/`exports` typically don't —
   knip auto-detects).
2. If the new package is consumed only as a workspace dep, ensure the
   consumer's workspace `entry` covers the consuming file so the dep doesn't
   look unused from the root.
3. Re-run `bun run knip` and verify the new workspace's findings appear.

## Workspace-scoped runs

For targeted cleanup against a single workspace:

```bash
bun x knip --cache --workspace packages/server
bun x knip --cache -W packages/server -W packages/dashboard   # multiple
```

Useful when working through one package's findings without monorepo noise. Not
baked into a `package.json` script — scope-as-needed is the right default.

## CI regression gate — `knip:ci`

Once the baseline is clean (`bun run knip` reports zero findings), knip
becomes useful as a CI regression gate. Any PR that introduces a new finding
fails CI with native GitHub Actions annotations on the offending line.

The gate is wired via `bun run knip:ci`:

```jsonc
"knip:ci": "knip --cache --max-issues 0 --reporter github-actions"
```

In `.github/workflows/ci.yml`, the step runs in the **quality** job after
`bun run check`. Failures emit as `::error` annotations; configuration hints
emit as `::notice` and do NOT fail CI.

**Current state:** the gate is **not** wired into CI yet. The initial knip run
on this tree reports a baseline of pre-existing findings (unused
dependencies, exports, and one unused file). Acting on those is downstream
triage. The CI step in `ci.yml` carries a TODO referencing the tracking issue
for that triage; the gate gets wired once the baseline reaches zero.

### Triaging a CI gate failure (once wired)

When CI fails on the knip gate, the PR's annotations name the finding directly.
For each:

1. **Run locally**: `bun run knip` — same analysis, plain-text output.
2. **Use trace flags** when the verdict isn't obvious.
3. **Fix the finding**:
   - **Genuinely dead?** Delete it.
   - **Consumed via something knip can't see?** Use the matching mechanism
     from the blind-spot table.
4. **Re-run**: `bun run knip:ci` locally before pushing — same command as CI.
