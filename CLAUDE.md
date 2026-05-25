# CLAUDE.md

## Recalibrate first

This is an **agent-built, agent-maintained codebase**. Conventions
here are deliberately stronger than typical projects because every
session — yours included — starts at week zero with no tribal
knowledge.

**Read `.claude/rules/the-posture.md` before suggesting any change.**
Defaults from your training ("shorten this," "this comment is
redundant," "use the idiom," "DRY this") are wrong here in specific
ways. The principle, after Jeff Atwood: write code a junior developer
or fresh agent can read; do not write code to impress senior
developers. Verbose + plain + boring + heavily-commented wins.

If you would suggest brevity, comment removal, or an "idiomatic
shortcut" — that's the signal it's wrong here. Re-read the-posture
before pushing back.

## Where things live

This is a Bun monorepo with three packages.

| Package | Role |
|---|---|
| `packages/core/` (`@helios/core`) | Shared schemas (Zod), logger factory, runtime facade (`@helios/core/fs` for filesystem + subprocess), cron utilities |
| `packages/server/` | Hono API + SQLite (`bun:sqlite`) + OTEL ingest + session sync + dispatcher (managed task subprocesses) |
| `packages/dashboard/` | React 19 SPA — TanStack Router (file-based routes) + TanStack Query (server state) + Tailwind v4 + Recharts |

Runtime is **Bun**. Direct use of `Bun.file` / `Bun.write` /
`Bun.Glob` / `Bun.spawn` / `Bun.which` / `node:fs` / `node:fs/promises`
in production code is gated — all filesystem and subprocess
primitives flow through the `@helios/core/fs` facade. See
`.claude/rules/bun-native-apis.md`.

## Commands

| Task | Command |
|---|---|
| Type-check (all 5 tsconfigs) | `bun run check` |
| Lint (Biome + GritQL plugins) | `bun run lint` |
| Format check | `bun run format` |
| Format apply | `bun run format:fix` |
| Tests | `bun test` (full suite — 734+ tests across 47 files) |
| Server tests only | `bun test ./packages/server/tests/` |
| Dashboard tests only | `bun test ./packages/dashboard/tests/` |
| Pre-commit gate (manual) | `.githooks/pre-commit` |

`bun run check` passing is **necessary but not sufficient** — per
the-posture rule 10, behavior verification is required for changes
to execution paths.

## Rules

Authoritative rules live in `.claude/rules/`. Read them — they are
not optional.

- **`the-posture.md`** — operating posture (this is an agent codebase,
  defaults invert). Wins over every other rule.
- **`hard-requirements.md`** — Zod 4.x, TypeScript 6.x strict, TSDoc
  on exports, no `console.*` in route/lib code.
- **`naming-and-style.md`** — verbose names, no abbreviations,
  no magic numbers, explicit comparisons over falsy checks.
- **`bun-native-apis.md`** — facade-only filesystem + subprocess
  access (gate-enforced).
- **`broken-windows.md`** — fix what you encounter; don't hand-wave
  pre-existing issues.
- **`agent-discipline.md`** — no TODO/FIXME/HACK in delivered code,
  no gold plating, never weaken tests, STUCK after 2 failed approaches.
- **`zod-schemas.md`** — Schema-first; types derived from Zod.
- **`typescript-patterns.md`** — no `any`, no `@ts-ignore`, explicit
  return types on exports.
- **`error-handling.md`** — inline JSON errors in routes, narrow
  try-catch around specific I/O.
- **`react-patterns.md`** — TanStack Router/Query, no Zustand, no
  global state, query hooks centralized in `useQueries.ts`.
- **`imports-and-modules.md`** — server uses relative imports;
  dashboard uses `@/` alias; no barrel files.
- **`async-patterns.md`** — always await promises (`noFloatingPromises`
  gated), `Promise.all` for independent ops.
- **`options-objects.md`** — functions ≥3 params use a single options
  object (`useMaxParams ≤2` gated).
- **`dry-and-reuse.md`** — grep before writing; extract at 3+ uses;
  feed `KNOWN_PATTERNS` on consolidation.
- **`dependency-injection.md`** — pass `db` as parameter; singleton
  only at entry point.
- **`testing.md`** — `bun:test`; in-memory DB via `newMemoryDb()`;
  test behavior not implementation.

When two rules conflict: **the-posture wins**. Then `hard-requirements`.
Then use judgment, naming which rule you're prioritizing and why.
Never silently pick a side. See `.claude/skills/rule-map/SKILL.md`
for the full rule-to-task mapping.

## Gate ratchet

Rules become gates wherever expressible. Three mechanisms:

1. **Biome built-in rules** (`biome.json`) — auto-fixable structural rules.
2. **GritQL plugins** (`.biome-plugins/*.grit`) — AST patterns scoped
   per-package via `biome.json` `overrides[].plugins`. Currently
   active: `naming.grit` (abbreviations + single-char), `node-fs-facade.grit`,
   `bun-file-facade.grit`.
3. **Scanner scripts** (`scripts/detect-*.ts`) — cross-file patterns
   that span multiple files (`detect-duplication.ts`,
   `detect-discipline.ts`).

Severity tiers:
- **`error`** — fails CI. Required for hard rules.
- **`warn`** — surfaces in lint output; doesn't fail CI. Default for
  most gates so a warn-only ratchet can land cleanly.
- **`info`** — advisory; surfaces only as a nit in the PR reviewer's
  `### Nits` section. Used for generic-but-valid names
  (`index`/`count`/`value`/etc).

Roadmap for new gates: `docs/plans/grit-plugin-roadmap.md` and
tracking issues #282 (Tier 1), #283 (Tier 2), #284 (Tier 3).

## Skills

`.claude/skills/` — invoke proactively, don't wait to be asked.

- **`the-craft/`** — full operating manual. **Invoke at the start of
  any substantial task.** Companion to `the-posture` rule.
- **`the-craft-check/`** — self-evaluation when drift triggers fire
  (same-class repeated mistakes, "I remember from earlier"
  substituting for fresh receipts, end of long working stretch).
- **`rule-map/`** — quick reference for which rules govern the
  current work. Invoke when starting a new task type, touching
  unfamiliar code, or unsure which constraints apply.
- **`pr-workflow/`** — review-takedown protocol (mechanical /
  judgment / disagreement / nit classification + reply convention).
  Invoke after opening a PR or when reviews come in.

## Memory

Per-project memory lives at
`~/.claude/projects/-home-daniel-Projects-ai-projects-command-center/memory/`.
The index file (`MEMORY.md`) lists durable user/feedback/project/
reference entries from prior sessions.

**Memory is load-bearing**, not a nice-to-have. Read it. Update it
when you learn something durable. Notable entries to know:

- `feedback-agent-codebase-inverts-conventions.md` — the inversion
  table for "good code" advice in this codebase.
- `project-rules-to-gates-initiative.md` — the broader direction;
  every rule that can be a gate, should be.
- `project-naming-gate.md` — the GritQL plugin recipe and ratchet
  history.
- `feedback-no-force-push.md` — `git push --force[-with-lease]` is
  unwelcome; deny rules in settings block most variants.

When a memory's content conflicts with code or rules you observe
now, trust what you observe and update the memory.

## PR workflow

- Branch off `main`. Stack with `MERGE-TRAIN` label only when the
  base branch is another open PR.
- Pre-commit hook runs format → suppression check → lint → tsc →
  tests. Don't skip with `--no-verify` unless explicitly directed.
- The CI reviewer (`claude[bot]`) reads `.claude/rules/the-posture.md`
  first and weighs it heavily. Bot reviews classify per
  `.claude/skills/pr-workflow/SKILL.md` — mechanical / judgment /
  disagreement / nit. Every nit must be ack'd before requesting merge.
- See `.claude/skills/pr-workflow/SKILL.md` for the full takedown
  protocol.

## When stuck

Per the-posture rule 7: surface surprises immediately; do not
rationalize them into the plan. Per `agent-discipline.md`'s STUCK
criteria: stop after the same failure occurs twice with different
approaches, or when a blocker is identified that requires external
input. Stopping is not failure — it's the discipline that prevents
cascade errors.
