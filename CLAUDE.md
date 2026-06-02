# CLAUDE.md

## Recalibrate first

This is an **agent-built codebase**. Read `.claude/rules/the-posture.md`
before suggesting any change. Defaults from typical projects
("shorter is better," "this comment is redundant," "DRY this") are
deliberately wrong here. Verbose + plain + boring + heavily-commented
code is the target, after Jeff Atwood: *write code a junior developer
can read; do not write code to impress senior developers.*

If you'd suggest brevity, comment removal, or an "idiomatic shortcut" —
that's the signal it's wrong here.

## We ship experiments

Rules, gates, and conventions in this repo are **hypotheses**, not
truths. Ship to learn; recalibrate when something doesn't work;
don't defend frameworks you find that have stopped serving. Surface
issues with rules the way you'd surface issues with code — quickly,
with receipts, without ceremony. See `the-posture.md`'s "We ship
experiments" section for the full principle.

## Where things live

Bun monorepo with three packages:

| Package | Role |
|---|---|
| `packages/core/` (`@magpie/core`) | Zod schemas, logger, runtime facade (`@magpie/core/fs` for filesystem + subprocess), cron utilities |
| `packages/server/` | Hono API, SQLite (`bun:sqlite`), OTEL ingest, dispatcher |
| `packages/dashboard/` | React 19, TanStack Router/Query, Tailwind v4, Recharts |

Filesystem + subprocess access flows through `@magpie/core/fs`
(gate-enforced). See `.claude/rules/bun-native-apis.md`.

## Commands

| Task | Command |
|---|---|
| Type-check (5 tsconfigs) | `bun run check` |
| Lint (Biome + GritQL) | `bun run lint` |
| Format check / apply | `bun run format` / `bun run format:fix` |
| Tests | `bun test` |
| Pre-commit gate | `.githooks/pre-commit` |

`bun run check` passing is *necessary, not sufficient* — per
the-posture rule 10, behaviour verification is required for
changes to execution paths.

## Rules

Authoritative rules live in `.claude/rules/`. **`the-posture.md`
wins over all other rules.** For task→rule mapping, invoke the
`rule-map` skill (`.claude/skills/rule-map/SKILL.md`) — it's the
canonical catalogue and updates faster than this file.

## Gates

Rules become gates wherever expressible:

- **Biome built-ins** (`biome.json`) — auto-fixable structural rules.
- **GritQL plugins** (`.biome-plugins/*.grit`) — AST patterns scoped
  per-package via `biome.json` `overrides[].plugins`. Severity tiers:
  `error` (fails CI) / `warn` (surfaces, doesn't fail) / `info`
  (advisory; surfaces only as nits in PR reviews).
- **Scanner scripts** (`scripts/detect-*.ts`) — cross-file patterns.

Roadmap for new gates: `docs/plans/grit-plugin-roadmap.md` +
tracking issues #282 / #283 / #284.

## Skills

Invoke proactively, don't wait to be asked:

- **`the-craft`** — operating manual; companion to `the-posture`
  rule. Invoke at the start of any substantial task.
- **`rule-map`** — quick reference for which rules govern the
  current work.
- **`pr-workflow`** — review-takedown protocol
  (mechanical/judgment/disagreement/nit classification + reply
  convention).
- **`the-craft-check`** — self-eval when drift triggers fire
  (same-class repeated mistakes, recall-substituting-for-receipts,
  end of long working stretch).

## Memory

`~/.claude/projects/-home-daniel-Projects-ai-projects-command-center/memory/`.
Read `MEMORY.md` (index of durable entries from prior sessions).
Memory is load-bearing — update it when you learn something durable.
When a memory's content conflicts with what you observe now, trust
what you observe and update the memory.

## When stuck

Surface the surprise immediately — per the-posture rule 7, don't
rationalize unexpected results into the plan. STUCK criteria in
`.claude/rules/agent-discipline.md`. Stopping is not failure;
cascading on bad assumptions is.

## PR workflow

Branch off `main`. Stack with `MERGE-TRAIN` label only when the
base is another open PR. Pre-commit runs format → suppression
check → lint → tsc → tests; don't `--no-verify`. The CI reviewer
(`claude[bot]`) reads `the-posture.md` first and weighs it
heavily. See `.claude/skills/pr-workflow/SKILL.md` for the full
review-takedown protocol.
