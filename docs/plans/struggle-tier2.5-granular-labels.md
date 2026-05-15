# Granular Signal-Fire Labeling

## Context

We shipped session-level labeling in PR #136 — three buttons per `/triage` row capturing "was this whole session a struggle?" The user's reading after using it: **the question is too coarse.** A 6-hour session can have 30 minutes of agent flailing inside otherwise-productive work; labeling the session as either "struggle" or "not struggle" loses the location and the proportion. Worse, **it's the wrong substrate for Tier 2.5 calibration** — weights are per-signal, so calibration needs per-signal-fire ground truth: "when S1 fired here, was it actually catching struggle?"

The redesign replaces session-level labels with **per-fire labels**, accessible from the existing session detail page (`/sessions/$id`) where the operator can see the surrounding evidence before judging.

Per the user's pick: replace, not layer. Session-level labels are deleted, not kept alongside.

## Files to remove or rename (6)

| File | What happens |
|------|---|
| `packages/core/src/db/tables/struggle-labels.ts` | Delete. Replace with `packages/core/src/db/tables/signal-labels.ts` (new file, new shape). |
| `packages/server/migrations/003_struggle_labels.ts` | Leave alone (already applied on the user's DB; rewriting won't re-run). Add migration 004 that drops the old table and creates the new one. |
| `packages/server/routes/triage.ts` | Replace `postSessionJudgment` / `deleteSessionJudgment` + per-session join with per-fire equivalents; drop the `judgment` field from `TriageSession` |
| `packages/dashboard/src/lib/schemas.ts` | `TriageSession.judgment` removed; new `SignalLabel*` schemas |
| `packages/dashboard/src/hooks/useQueries.ts` | `useJudgeSession` / `useUnjudgeSession` → `useJudgeSignalFire` / `useUnjudgeSignalFire` (or keep names, repurpose) |
| `packages/dashboard/src/routes/triage.tsx` | Remove the entire `JudgeCell` and the "Judge" column; drop one `<col>` and revert `colSpan={7}` → `6` |

## New shape

### Table `signal_labels`

```sql
CREATE TABLE signal_labels (
  session_id  TEXT NOT NULL,
  signal_kind TEXT NOT NULL,
  -- '' for session-aggregate signals (plan-mode-no-exit, task-reminder,
  -- rare-command) — they fire once per session so there's no anchor event
  -- to point at. Empty string keeps the PK uniform.
  anchor_uuid TEXT NOT NULL DEFAULT '',
  judgment    TEXT NOT NULL CHECK (judgment IN ('correct','false-positive','unclear')),
  judged_at   TEXT NOT NULL,
  notes       TEXT,
  PRIMARY KEY (session_id, signal_kind, anchor_uuid)
);
CREATE INDEX idx_signal_labels_session  ON signal_labels(session_id);
CREATE INDEX idx_signal_labels_kind     ON signal_labels(signal_kind);
CREATE INDEX idx_signal_labels_judgment ON signal_labels(judgment);
```

Semantics: `correct` = the engine was right to fire here. `false-positive` = the engine fired but this wasn't actually struggle. `unclear` = operator can't tell from the evidence.

### Routes

```
POST   /api/triage/sessions/:id/signals/judge
       body { signal_kind, anchor_uuid: "" | uuid, judgment, notes? }
       → upsert, returns saved row

DELETE /api/triage/sessions/:id/signals/judge
       body { signal_kind, anchor_uuid: "" | uuid }
       → 204 (or query-string equivalent — pick one)

GET    /api/triage/sessions/:id/signals
       → { signals: SignalFireWithLabel[] }
       Returns per-fire entries with anchor_uuid, kind, evidence, judgment.
       Computed server-side via the engine (reuses `computeStruggleScore`).
```

The dashboard already has `score.events` client-side and could compute fires without a server roundtrip. But labeling needs server-side joins anyway (per-fire labels live in SQLite), so making the server the source of truth keeps the contract simple.

### UI surface

New component `SignalEvidence` rendered below the existing `StruggleCard` row on `/sessions/$id`:

```
┌─ Signals fired                                                    ┐
│                                                                    │
│ ▾ duplicate-tool (S1) · 3 fires           [info →] [show docs]    │
│    [12:34]  Bash "npm test" × 4           [✓ correct][✕ FP][? ]   │
│    [13:01]  Read "/tmp/x" × 2             [✓ correct][✕ FP][? ]   │
│    [14:22]  Write "/foo.ts" × 3           [✓ correct][✕ FP][? ]   │
│                                                                    │
│ ▾ stderr-retry (S3) · 14 fires            [info →] [show docs]    │
│    [12:34]  Bash error → retry            [✓ correct][✕ FP][? ]   │
│    ...                                                             │
│                                                                    │
│ ▾ time-gap (S19) · 73 fires               [info →] [show docs]    │
│    [Show 10 / Show all]                                            │
│                                                                    │
│ ▾ plan-mode-no-exit (S6) · 1 fire         [info →] [show docs]    │
│    [session-level]  net 1 unresolved      [✓ correct][✕ FP][? ]   │
└────────────────────────────────────────────────────────────────────┘
```

**Per-fire row content:**
- Timestamp (looked up from anchor_uuid → event.ts_ms) or `[session-level]` for aggregate signals
- Existing evidence summary (reuses `summarizeEvidence` from StruggleCard)
- Three judge buttons (active state highlighted, click-active-to-clear)
- "Jump to event" link → `/sessions/$id/events?focus={anchor_uuid}` (anchor_uuid case only)

**Help text:**
- Inline blurb per signal kind, sourced from `docs/signals/SX-*.md`
- Just the "Pattern" paragraph — the docs already exist
- Either build-time copy into the bundle (small JSON map) or static strings
- Recommend: static `SIGNAL_HELP_TEXT: Record<StruggleSignalKind, string>` colocated with `SIGNAL_LABEL` in StruggleCard.tsx, hand-authored from the doc patterns. Avoids tooling complexity.

**Collapsible behavior:**
- Each signal-kind section starts collapsed if no fires are unlabeled (operator's done with it)
- Starts expanded if there are unlabeled fires (calls attention)
- `time-gap` and similar high-cardinality signals get "Show 10 / Show all" pagination — labeling all 73 is fine but starting with the first 10 unblocks calibration faster

## Critical files referenced (existing utilities to reuse)

- `packages/core/src/struggle.ts` — `StruggleSignalEvent`, `StruggleEvidence`, `computeStruggleScore` (no changes needed; just expose the events)
- `packages/dashboard/src/components/panels/sessions/StruggleCard.tsx` — `SIGNAL_LABEL`, `summarizeEvidence` (export both, reuse in `SignalEvidence`)
- `packages/server/lib/session_reader.ts` — `readSession` (engine input; already used by triage route)
- `docs/signals/SX-*.md` — source for help text

## File map

```
packages/core/src/db/tables/struggle-labels.ts        DELETE
packages/core/src/db/tables/signal-labels.ts          NEW
packages/core/src/index.ts                            update barrel exports (drop StruggleLabel*, add SignalLabel*)
packages/server/migrations/003_struggle_labels.ts     UNCHANGED (already applied; not re-run)
packages/server/migrations/004_signal_labels.ts       NEW — DROP TABLE struggle_labels + CREATE TABLE signal_labels
packages/server/routes/triage.ts                      replace judgment endpoints
packages/server/tests/triage_api.test.ts              swap judgment tests for signal-label tests
packages/dashboard/src/lib/schemas.ts                 replace label schemas + drop judgment from TriageSession
packages/dashboard/src/lib/api.ts                     replace api.judgeSession / api.unjudgeSession with per-fire variants + add api.sessionSignals
packages/dashboard/src/hooks/useQueries.ts            replace mutation hooks + add useSessionSignals
packages/dashboard/src/components/panels/sessions/StruggleCard.tsx  export SIGNAL_LABEL, summarizeEvidence (or move to shared file)
packages/dashboard/src/components/panels/sessions/SignalEvidence.tsx  NEW — the per-fire labeling list
packages/dashboard/src/routes/sessions/$id.tsx        slot SignalEvidence into the page
packages/dashboard/src/routes/triage.tsx              remove JudgeCell + Judge column

docs/plans/struggle-tier2.5-granular-labels.md        copy of this plan
```

(The plan file itself lives at `/home/daniel/.claude/plans/...` per harness instruction. A copy under `docs/plans/` is the project's normal location.)

## Verification

1. **Migration migrates cleanly on existing dev DBs**
   - Migration 003 stays unchanged (already applied; `zqlite.migrate` won't re-run it).
   - Migration 004 drops `struggle_labels` (any captured rows are discarded — user confirmed OK) and creates `signal_labels` with the new shape. `migrations.test.ts` updated to expect MAX(version) = 4 and COUNT = 4.

2. **Engine output reaches the API**
   - `curl /api/triage/sessions/{id}/signals` returns an array with one entry per fire, each carrying `kind`, `anchor_uuid`, `evidence`, and `judgment: null` initially.

3. **Labels round-trip**
   - POST a label → GET returns it on the matching fire
   - POST same key with different judgment → overwrites
   - DELETE clears it
   - DB has exactly one row per (session, kind, anchor_uuid) regardless of click count

4. **UI smoke**
   - `/sessions/$id` shows the SignalEvidence section below StruggleCard
   - Each signal kind is collapsible; high-cardinality kinds show pagination
   - Click a judge button → highlight changes, refetch lands the new state
   - Click "jump to event" → events page scrolls to anchor uuid
   - `/triage` no longer has the Judge column; row layout collapses cleanly

5. **Test counts**
   - Old triage_api judgment tests removed (4)
   - New signal_labels tests added (~6: upsert by composite key, idempotent re-judge, delete-and-noop, list returns expected shape, anchor='' for aggregate signals, invalid judgment 400)
   - Net: ~+2 tests

## Out of scope (Tier 2.5 still — gated on granular labels)

- Threshold retunes
- Per-signal weight rebalancing
- Calibration analysis script that consumes `signal_labels` and outputs recommendations

The point of this PR is to get the labeling substrate right. Calibration ships after.

## Risks

- **0.2 risk**: per-fire labeling on high-cardinality signals (S19 with 73+ fires) is so tedious the operator gives up. Mitigated by "Show 10 first" pagination + targeting kind-level coverage (10 of 73 still calibrates the weight). Worth checking with the user that this matches their tolerance.
- **0.1 risk**: anchor_uuid can be null in the engine output but the PK requires NOT NULL. The default `''` handles it, but verify every emitter is auditied — survey above confirms all 9 detectors set `uuid: event.uuid ?? null`, and `event.uuid` is always populated when the JSONL has it. Edge case is malformed JSONL.
- **0.1 risk**: rename of routes / hooks breaks the just-merged code in ways the type system catches but the user has open PRs assuming the old names. Mitigated by checking branches at PR time.
