<!--
Draft body for a tracking issue to be filed at brewpirate/magpie.
Template: .github/ISSUE_TEMPLATE/tracking.md
Status: pre-filing draft; awaiting sign-off.
-->

## Problem

SessionStatsBar on the terminal page shows two wrong states depending on what
the user does after picking a project:

- **Stuck on "starting…" forever** if the user picks a project but never sends
  claude a first message. The dashboard polls `/api/sessions/<uuid>` every 5s
  and gets 404 indefinitely because the JSONL file is not created until claude
  processes its first input.
- **Says "ended" while claude is still running** the moment a first message is
  sent. The DB row appears, but `ended_at` is populated immediately because
  sync sets it from MAX(event timestamp) on every event — so any session with
  any events looks ended to the frontend.

Both states are wrong. They split between launch-time UX and sync semantics,
so a single small patch won't cover both cleanly.

## Receipts so far

- `packages/server/lib/sync_sessions.ts:155-158` — `acc.endedAt = MAX(ts)` runs
  for every event. The `type:'result'` override (line 258) only fires for
  `claude -p` non-interactive mode.
- `packages/dashboard/src/components/terminal/SessionStatsBar.tsx:136` —
  status uses `session.ended_at !== null` as the "ended" signal.
- `packages/dashboard/src/hooks/useQueries.ts:56-63` — polls every 5s,
  `retry: false`, gated on `sessionId !== null && sessionId.length > 0`.
  No retry storm.
- **CLI honors `--session-id`.** `claude --session-id 8e662ae6-... -p "hi"`
  produced exactly `8e662ae6-....jsonl`. Filename = supplied UUID, byte-exact.
- **JSONL is written on first message, not on launch.** Picked a project in
  the dashboard at 08:55 (UUID `63656521-...`); no JSONL existed at 08:56
  though the Claude Code v2.1.143 banner was rendered in xterm. Sent
  keystrokes `hi<Enter>` at 09:00; JSONL appeared at 09:00:09.112 via `stat`.
- **API reports "ended" for a live session.** With claude still at the prompt,
  `GET /api/sessions/63656521-...` returned `ended_at: 2026-05-18T14:00:09.004Z`
  — exactly the timestamp of the last event, not a real session end.

## Hypotheses / open questions

- **H1** — The right fix for "ended while running" is frontend-only:
  reinterpret `ended_at` as `last_event_ts`, compute status from idle gap
  (`now() - ended_at > IDLE_THRESHOLD`). Backend stays as-is.
  *Confidence: 0.65.*
  *Falsified by:* the backend has other consumers of `ended_at` that depend on
  it meaning "session over" (e.g. cost rollups, retention queries) and would
  break under the reinterpretation; OR a clean column rename is cheaper than
  expected.

- **H2** — The right fix for "stuck on starting…" is to POST a placeholder row
  at claude launch so the GET 404 disappears and the strip can show
  "no events yet" instead of "starting…".
  *Confidence: 0.6.*
  *Falsified by:* a UX-only fix (clearer copy, treat 404 as "awaiting first
  message" for first N minutes) covers the same ground; OR placeholder rows
  pollute downstream queries (Sessions page, token rollups) in ways that
  outweigh the UX benefit.

- **H3** — The two bugs share a root: the schema models "session" as one
  thing, but it actually has three distinct phases (provisioned-but-no-events
  / live-with-events / truly-ended) and conflates them. The proper fix
  introduces an explicit state column or derives state at query time.
  *Confidence: 0.4.*
  *Falsified by:* spike findings show the two bugs are mechanically
  independent and the cheap targeted fixes don't share infrastructure.

## Research spikes

| #  | Axis     | Question                                                                 | Time-box | Status  |
|----|----------|--------------------------------------------------------------------------|----------|---------|
| S1 | Frontend | What does SessionStatsBar (and any other live-session UI) need from the API/DB to correctly distinguish provisioned / live / ended? What changes are required, and what else reads `session.ended_at`? | 30 min   | pending |
| S2 | Backend  | Can `ended_at` semantics be fixed without a schema migration? Catalogue: every read of `ended_at`, every write that sets it, downstream queries (cost rollups, retention, daybucket, diary links). What's the cheapest sync change that produces a correct three-state representation? | 30 min   | pending |

### Spike findings

#### S1 — (pending)

#### S2 — (pending)

## Phases

<!-- Filled in after both spikes report. Each phase will become its own
sub-issue linked from this table. -->

## Out of scope

- Generic session sync issues unrelated to `ended_at` (e.g. `duration_ms` is
  NULL for every row — separate known bug, see memory note
  `project_session_duration_ms_unpopulated`).
- Token / cost calculation accuracy.
- Console-noise suppression. The 5s poll logging 404s in the browser console
  is a symptom of H2, not its own concern.
- Reworking the terminal-tab data model itself (PTY session id vs claude
  session id linkage). Those work as designed.

## Decision log

- _2026-05-18_ — Filed instead of cascading fixes. Investigation surfaced
  Bug 2 (ended_at semantics) on top of original Bug 1 (404 storm), and then
  surfaced a backend-vs-frontend design choice on top of that. Per
  `feedback_scope_creep_through_discovery`: stop and use the tracking-issue
  / spike workflow before formulating phases.
- _2026-05-18_ — Branch A from earlier plan (`claude --session-id` not
  honored) falsified by empirical CLI test; removed from hypothesis list.
