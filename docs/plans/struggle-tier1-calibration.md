# Tier 1 Calibration — drop S10, retune tone, rate-based triage

Direct follow-up to the pre-eval (`docs/signals/PRE-EVAL-2026-05-15.md`, PR #127). These three changes are directionally backed by the corpus numbers without requiring ground-truth labels — they fix things that are clearly wrong, not things that require operator judgment to decide.

Ground-truth-dependent work (S2/S3 redundancy resolution, S19 threshold retune, weight rebalancing) stays out of this PR. That's Tier 2, gated on operator labeling.

## Three changes

### Change 1 — Drop S10 `cache-read-dropoff`

**Evidence**: 0 fires across 78 signaled sessions over 30 days. The detector either reflects a pattern that doesn't exist in real data or is bugged. Either way, contributing nothing to the score isn't worth the maintenance cost.

**What changes**:

- Remove `cache-read-dropoff` from `StruggleSignalKind` union
- Remove the corresponding `StruggleEvidence` variant
- Remove `STRUGGLE_WEIGHTS['cache-read-dropoff']`
- Remove `CACHE_DROPOFF_MIN_RUN` export
- Remove `detectCacheReadDropoff` function and its call in `computeStruggleScore`
- Remove `byKind` initializer entry
- Remove the S10 tests (positive + negative + boundary)
- Remove `SIGNAL_LABEL` entry, evidence summary branch, and dedup key handling in `StruggleCard.tsx`
- Remove from triage route schema and dashboard `TriageSession` schema
- Remove the `cache N` token from triage breakdown
- Move `docs/signals/S10-cache-read-dropoff.md` to `docs/signals/dropped/S10-cache-read-dropoff.md` with a note explaining when and why
- Update `docs/signals/README.md` catalog

**Reversibility**: easy — restore the file from git history if calibration ever surfaces evidence the pattern exists.

### Change 2 — Retune tone thresholds

**Evidence**: current thresholds (amber=3, red=8) put 83% of signaled sessions in "red". Useless for ranking.

**What changes**:

- `SCORE_AMBER_THRESHOLD = 3` → `SCORE_AMBER_THRESHOLD = 25`  (~p50 of signaled sessions)
- `SCORE_RED_THRESHOLD = 8` → `SCORE_RED_THRESHOLD = 100`  (~p85 of signaled sessions)

Re-check the percentiles against the corpus *after* removing S10's contribution (zero, so it shouldn't shift things). If it does, recalc.

Note in the constant docstrings that these are corpus-derived from the 30-day window in PR #127, with a pointer to the calibration task.

**Reversibility**: trivial — they're constants.

### Change 3 — `/triage` ranks by rate, not raw score

**Evidence**: ranked-by-total leaderboard and ranked-by-rate leaderboard share **zero** of their top 5 sessions. A 167.7h session at 2.0/h ranks #5 by total; a 12-minute session at 91.2/h ranks #1 by rate. The current page answers "which session has the most events"; the operator usually wants "which session is most stuck right now". Rate is the right axis.

**What changes**:

Server (`packages/server/routes/triage.ts`):

- Compute `duration_hours` per session from `started_at` / `ended_at` (use `Date.now()` for live sessions without `ended_at`)
- Add `score_per_hour` to the response shape: `score / max(duration_hours, MIN_HOURS_FOR_RATE)`
- `MIN_HOURS_FOR_RATE` (= 0.1) prevents tiny sessions from producing absurd rates
- Sort by `score_per_hour` descending
- Keep `score` in the response — the UI shows both

Schemas (`packages/server/routes/triage.ts`, `packages/dashboard/src/lib/schemas.ts`):

- Add `score_per_hour: z.number()` to the TriageSession schema

Dashboard (`packages/dashboard/src/routes/triage.tsx`):

- Column rename: "Score" → "Rate / Total"
- Cell shows `${rate.toFixed(1)}/h · ${total}` so both numbers are visible
- Tone applies to the rate, not the total (the rate is what we're ranking by)
- Footer wording adjusts: "sorted by struggle rate"

**Reversibility**: trivial — flip the sort key and the column.

## File map

```
packages/core/src/struggle.ts          edit  drop S10 + retune thresholds
packages/core/src/index.ts             edit  drop CACHE_DROPOFF_MIN_RUN export
packages/dashboard/tests/struggle.test.ts  edit  drop S10 tests, update composite
packages/dashboard/src/lib/schemas.ts  edit  drop S10 from by_kind + add score_per_hour
packages/dashboard/src/components/panels/sessions/StruggleCard.tsx  edit  drop S10 surface
packages/dashboard/src/routes/triage.tsx  edit  rate-based ranking, column rename
packages/server/routes/triage.ts       edit  compute + sort by rate, drop S10 from schema
packages/server/tests/triage_api.test.ts  edit  cover the rate field shape

docs/signals/README.md                 edit  remove S10 row, add note
docs/signals/dropped/S10-cache-read-dropoff.md  move  preserve history
```

## Test plan

- `bun test`: all 534 → ~530 (drop the 3 S10 tests, composite still passes after removing the S10 keys)
- `bun run check`: clean
- `bun run format`: clean
- Visual on `/triage`: confirm rate-based ranking matches the pre-eval's top-5-by-rate list (small drift is OK; the corpus has shifted since the eval ran)
- Visual on `/sessions/$id`: confirm the StruggleCard renders correctly without S10 row even when score is high

## Verification

The pre-eval lists 5 sessions in "Top 5 by rate/hour". After this PR ships:
- Open `/triage`, range `30d`
- Confirm the top 5 by rate roughly matches that list (allowing for new sessions added since the eval)
- Confirm zero "red" sessions for the small/short sessions that *should* be green or amber

If `/triage` still shows everything red, the threshold retune is wrong; recompute against current data and adjust.

## Out of scope

- S2/S3 redundancy resolution (Tier 2 — needs ground truth)
- S19 threshold retune (Tier 2 — needs labeled data to pick the elbow)
- Independent signal weights (S5/S6/S7/S20 — needs labels)
- Per-signal normalization (rate per hour on cumulative signals) — bigger refactor, separate PR
- Project-aware baselines (chirpstack vs command-center have different floors) — needs more sessions per project to be meaningful

## Risks

- **0.15 risk**: the corpus is unique enough to this codebase that the percentile-derived thresholds (25 / 100) don't generalize. Mitigated by the constants being trivially adjustable post-merge.
- **0.10 risk**: live sessions without `ended_at` produce a misleading rate (using `Date.now()` makes the denominator depend on when the page was loaded). Acceptable for v1; live-session ranking is a smaller use case than forensic.
- **0.05 risk**: rate-based ranking surprises users expecting "longest broken session" at the top. Worth one screenshot diff in the PR body so the change is visible.

## Effort estimate

Sub-day. The diff is ~150 lines + test updates. Single coherent PR after #125 and #126 merge.
