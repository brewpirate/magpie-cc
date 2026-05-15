# Triage Page (Forensic Struggle Surface)

## Scope

Ranked list of recent sessions by struggle score. Click → existing `/sessions/$id` which already shows the per-session card. No detail panel, no signal breakdown view, no AttentionBar wiring.

Reference: GitHub issue #18, struggle-detection-v1.md, PR #122.

## Why this and not S3/S4/S6

Adding more signals on top of an unvalidated engine compounds noise. The triage page is the first surface that lets us see whether the score *ranks sessions usefully* across a corpus. Until we know that, the score is a private toy on one session page.

## Plan

### 1. Move the engine to `@helios/core`

`packages/dashboard/src/lib/struggle.ts` → `packages/core/src/struggle.ts`. Adjust the input type to a minimal structural interface (`uuid?: string; message?: { role?: string; content?: unknown; usage?: { output_tokens?: number } }`) so both `SessionEvent` (dashboard) and `ParsedEvent` (server) satisfy it without coupling.

Export from the core barrel. Update dashboard import. Tests stay in dashboard for now (move later if useful).

Drift risk if we leave the engine in dashboard and duplicate it server-side is real and worth a one-time refactor.

### 2. Server endpoint

`GET /v1/triage/sessions?range=7d&limit=50` → `{ sessions: [{ session_id, cwd, started_at, ended_at, score, byKind }] }`. Sorted by score desc.

- Pull session list with existing `listSessions` (or `findSessionsByRange`).
- For each, call `readSession(db, id)` — already cached.
- Run `computeStruggleScore(events)`.
- Drop sessions with `score < 1` from the response (de-noise the list — empty rows aren't useful).
- Hard cap at 50 sessions per request.

Cold cost on first hit: ~50 file reads worst case. Bun should handle this in <5s. Cache warms on subsequent hits.

### 3. Dashboard route `/triage`

`packages/dashboard/src/routes/triage.tsx` — table view:

```
┌─ Triage ──────────────────────────────────────────────┐
│ [range: 7d ▼]                                         │
│                                                         │
│  Score  Session       Project          Started   Open │
│  ──────────────────────────────────────────────────── │
│  ⚠ 51  94eee56a…  ai-projects/cc   4h ago     →     │
│  ⚠ 18  a3f2c811…  command-center  2d ago     →     │
│   ● 6  b2d09e44…  ai-projects     today      →     │
│   ◯ 1  d4e88122…  …                                  │
│                                                         │
│  47 sessions in last 7d                                │
└──────────────────────────────────────────────────────┘
```

Tone badge mirrors `StruggleCard`. Click row → `/sessions/$id`. Linked nav entry in `AppShell`.

### 4. Test plan

- Server: `triage_api.test.ts` — synthetic sessions, verify ranking + filtering + range param.
- Dashboard: no new tests; route is thin presentation.
- Visual: open `/triage`, confirm row counts roughly match what the per-session card showed when visited individually.

### 5. Out of scope

- Detail panel with per-signal breakdown
- Search / project filter
- Dismiss button
- AttentionBar integration
- Real-time loop
- Signal-event correlation endpoint

All gated on whether the ranked list actually surfaces problem sessions.

## Effort estimate

- Engine move + tests still passing: 30 min
- Server endpoint + test: 1 h
- Dashboard route + nav: 1 h
- Visual + polish: 30 min

One PR.
