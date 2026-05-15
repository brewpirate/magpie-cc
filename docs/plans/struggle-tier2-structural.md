# Tier 2 Structural — drop S2, add ground-truth labeling

Tier 2 has two halves. This PR ships the **structural** half: changes that are receipt-backed without needing operator labels. The **calibration** half (threshold retunes, weight rebalancing, tool-aware S19) waits until we have labels.

References:
- Pre-eval (PR #127, `docs/signals/PRE-EVAL-2026-05-15.md`)
- Tier 1 (PR #129)
- Triage redesign (PR #135) — this PR builds on its UI shape

## Scope

### Drop S2 `tool-error`

Pre-eval correlation: `r(S2, S3) = 0.99`. They measure the same underlying property. S3 (stderr-retry) carries the diagnostic information ("did the agent retry?"); S2 is the count proxy.

- Remove from `StruggleSignalKind` union, `StruggleEvidence`, `STRUGGLE_WEIGHTS`, `byKind` initializer
- Remove `detectToolErrors` extractor and its compose-spread entry
- Remove `SIGNAL_LABEL['tool-error']` from `StruggleCard.tsx`
- Remove `summarizeEvidence` branch
- Remove `SIGNAL_TONE['tool-error']` from triage page color map
- Remove from triage server route schema, dashboard `TriageSession` schema
- Drop S2 tests; update composite test's expected `byKind`
- Move `docs/signals/S2-tool-error.md` → `docs/signals/dropped/S2-tool-error.md` with a status header explaining the collinearity-driven drop

### Add ground-truth labeling

Captures operator judgments so Tier 2.5 calibration has data to fit against.

**Storage**: new SQLite table `struggle_labels`
- `session_id TEXT PRIMARY KEY`
- `judgment TEXT NOT NULL CHECK(judgment IN ('struggle', 'not-struggle', 'unclear'))`
- `judged_at TEXT NOT NULL` (ISO 8601)
- `notes TEXT NULLABLE`

One label per session. Re-judging replaces the prior label (upsert). No history table for v1; if calibration needs the history later we add it then.

**Server routes**:
- `POST /api/triage/sessions/:id/judge` body `{judgment, notes?}` → upserts label, returns the saved row
- `DELETE /api/triage/sessions/:id/judge` → clears the label (operator reconsidered)
- Triage list response (`GET /api/triage/sessions`) gains a `judgment` field per session, populated by left-join — null when not yet labeled

**Dashboard**:
- New "Judge" column at the end of the triage table
- Three small buttons in each row: ✓ struggle · ✗ not · ? unclear
- The current judgment is highlighted (filled background); others are outlined
- Click the active button to clear the label; click another to switch
- Toast confirms each mutation

No new route — labeling stays inline on `/triage` per the agreed UX.

## File map

```
packages/core/src/db/tables/struggle-labels.ts          new
packages/core/src/index.ts                              edit  export the table
packages/core/src/struggle.ts                           edit  drop S2
packages/dashboard/src/components/panels/sessions/StruggleCard.tsx  edit  drop S2 label/evidence
packages/dashboard/src/lib/api.ts                       edit  add labeling endpoints
packages/dashboard/src/lib/schemas.ts                   edit  drop S2 + add judgment field
packages/dashboard/src/hooks/useQueries.ts              edit  add useJudgeSession mutation
packages/dashboard/src/routes/triage.tsx                edit  drop S2 from SIGNAL_TONE; add Judge column
packages/dashboard/tests/struggle.test.ts               edit  drop S2 tests, update composite
packages/server/db.ts                                   edit  register new table in DDL
packages/server/routes/triage.ts                        edit  judgment join + POST/DELETE endpoints
packages/server/tests/triage_api.test.ts                edit  cover judgment endpoints
docs/signals/README.md                                  edit  remove S2 row
docs/signals/S2-tool-error.md                           move  to dropped/
```

## Test plan

- `bun test` — drop the 3 S2 tests (~534 → ~531); add ~4 judgment-route tests
- Engine composite test updated for the new byKind shape
- New tests for the labeling endpoints: upsert, idempotent re-judgment, delete, invalid judgment value
- Visual on `/triage`:
  - Three buttons per row appear, no judgment shown initially
  - Click `struggle` → button fills, raw score / rate unchanged
  - Reload → label persists
  - Click `struggle` again on same row → label clears
  - Click `not-struggle` after `struggle` → label switches

## Verification

After this PR ships, label ~10 sessions yourself (top 5 by rate, plus 5 random green-tone). That's the input Tier 2.5 needs.

## Out of scope (Tier 2.5 — gated on labels)

- S19 threshold retune
- Per-signal weight rebalancing
- Per-tool S19 thresholds
- Score normalization at the engine layer (already done at the route layer in Tier 1)

## Risks

- **0.1 risk**: per-row buttons crowd the new row layout. Mitigated by using small icon buttons; if it feels wrong, switch to a single button that opens a small popover.
- **0.05 risk**: rebuilding `by_kind` removes a key that another surface depends on. Mitigated by TS strict mode catching all references via the `Record<StruggleSignalKind, number>` type contract.

## Effort estimate

Sub-day, single coherent PR.
