# Struggle Signals

Catalog of the signals the engine in `packages/core/src/struggle.ts` extracts from a session's event stream. Each signal earns a weight; weighted counts sum to a composite **struggle score** that drives the per-session card and the `/triage` ranking.

These weights are guesses. See task #30 (calibration) — they will be retuned against real data when we have enough sessions through the engine to do so honestly.

## Catalog

| ID | Kind | Weight | Confidence | Doc |
|----|------|-------:|:----------:|-----|
| S1 | `duplicate-tool` | 3 | strong | [S1](./S1-duplicate-tool.md) |
| S2 | `tool-error` | 1 | strong | [S2](./S2-tool-error.md) |
| S3 | `stderr-retry` | 2 | strong | [S3](./S3-stderr-retry.md) |
| S4 | `thinking-spike` | 1 | medium | [S4](./S4-thinking-spike.md) |
| S5 | `output-collapse` | 2 | medium | [S5](./S5-output-collapse.md) |
| S6 | `plan-mode-no-exit` | 2 | medium | [S6](./S6-plan-mode-no-exit.md) |
| S7 | `task-reminder` | 1 | medium | [S7](./S7-task-reminder.md) |
| S19 | `time-gap` | 2 | medium | [S19](./S19-time-gap.md) |
| S20 | `rare-command` | 2 | medium | [S20](./S20-rare-command.md) |

**Dropped signals** are kept under [`./dropped/`](./dropped/) for history. See PR #128 (Tier 1 calibration) for context on why S10 was removed.

Weights are not strict priority — `tool-error` (S2) at weight 1 will dominate on long sessions because each error fires once, while `duplicate-tool` (S1) at weight 3 fires once per cluster. The composite reflects severity *and* frequency.

## What every doc covers

Each per-signal doc carries the same structure so they're scannable side by side:

1. **Pattern** — the human-readable description of what's being detected
2. **Detection** — exactly what fields and shapes the engine looks at
3. **Window** — windowing/clustering behaviour, if any
4. **Weight + rationale** — why the chosen weight, what it's saying about severity
5. **False positives / negatives** — known ways the signal misfires
6. **Evidence shape** — the discriminated payload the engine emits
7. **References** — issue #18 catalog row, plan doc, test file

## Where they fire

- **Per session**: `StruggleCard` on `/sessions/$id` shows per-signal counts + score
- **Cross-session**: `/triage` ranks recent sessions by total score with per-signal breakdown
- **Tests**: `packages/dashboard/tests/struggle.test.ts` — one describe block per signal, plus a composite test that locks the weights

## Adding a new signal

1. Add the extractor to `packages/core/src/struggle.ts` (one pure function per signal)
2. Extend `StruggleSignalKind`, `StruggleEvidence`, and `STRUGGLE_WEIGHTS`
3. Hook into `computeStruggleScore`'s spread
4. Add positive + negative tests
5. Update `SIGNAL_LABEL` and `summarizeEvidence` in `StruggleCard.tsx`
6. Update the dedup key in `topEvidence` if the new signal carries a tool name
7. Update the triage response schema (`packages/server/routes/triage.ts` and `packages/dashboard/src/lib/schemas.ts`)
8. Update the triage page's `formatBreakdown`
9. Add a doc file under `docs/signals/` matching this catalog's row
