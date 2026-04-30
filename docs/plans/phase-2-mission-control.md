# Phase 2 Plan: Mission Control & HITL

## Context

Phase 1 shipped a read-only dashboard: OTEL ingest, session scraping, all
observability panels, MCP/skills views, live session drawer. Everything that
required only *reading* data works.

Phase 2 adds the **actuation layer**: spawning and managing Claude Code
subprocesses, injecting human input mid-session, tracking tasks and schedules,
capturing decisions and inbox messages from session output, and surfacing an
emergency stop. This is the "Mission Control" half of the spec.

Working directory: `/home/daniel/Projects/ai-projects/command-center`  
Stack: Bun + Hono + bun:sqlite (same as Phase 1)

---

## 1. New database tables

All via idempotent `CREATE TABLE IF NOT EXISTS` added to `src/schema.ts` and
applied by the existing `db.init()` call on startup.

```sql
ops_tasks(
  task_id       TEXT PRIMARY KEY,   -- UUID
  title         TEXT NOT NULL,
  prompt        TEXT NOT NULL,
  cwd           TEXT,
  model         TEXT,
  schedule_id   TEXT,               -- FK → ops_schedules.schedule_id (nullable)
  status        TEXT NOT NULL,      -- pending | running | completed | failed | cancelled
  session_id    TEXT,               -- FK → sessions.session_id once spawned
  consecutive_failures INT DEFAULT 0,
  created_at    TEXT NOT NULL,
  started_at    TEXT,
  ended_at      TEXT,
  result_summary TEXT
)

ops_schedules(
  schedule_id   TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  cron          TEXT NOT NULL,      -- "M H * * <DOW>" subset only
  prompt        TEXT NOT NULL,
  cwd           TEXT,
  model         TEXT,
  enabled       INT  DEFAULT 1,
  next_fire_at  TEXT,
  last_fire_at  TEXT,
  created_at    TEXT NOT NULL
)

ops_decisions(
  decision_id   TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,
  prompt        TEXT NOT NULL,
  status        TEXT NOT NULL,      -- pending | answered | dismissed
  answer        TEXT,
  created_at    TEXT NOT NULL,
  answered_at   TEXT
)

ops_inbox(
  message_id    TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,
  body          TEXT NOT NULL,
  read          INT  DEFAULT 0,
  created_at    TEXT NOT NULL
)
```

---

## 2. New server-side modules

### `src/lib/dispatcher.ts`

Core of Phase 2. Manages a map of `sessionId → ChildProcess`.

**Spawn**: `Bun.spawn(['claude', '--dangerously-skip-permissions', '-p', prompt], { cwd, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })`.  
Write `<pid>` to `.tmp/pids/<sessionId>.pid` immediately after spawn.

**Stdout reader**: `for await (const line of proc.stdout)` — each line is a
JSON event (same JSONL format as `~/.claude/projects/`). Feed to:
- `heartbeat.ts` for DECISION:/INBOX: extraction
- `live_sessions.ts` to keep `live_session_state` current (reuse Phase 1 path)

**Stderr**: log to `.tmp/logs/<sessionId>.stderr.log`.

**Stdin injection** (`injectMessage(sid, text)`): write JSON line to
`.tmp/queue/<sid>.jsonl`, then flush to proc stdin. Track injected offset in
`.tmp/queue/<sid>.injected` (byte offset) so dispatcher restart doesn't replay.

**Lifecycle**:
- `pending → running` on spawn; update `ops_tasks.started_at` + `session_id`
- `running → completed/failed` when proc exits (check exit code); update
  `ops_tasks.ended_at`, `consecutive_failures` (+1 on fail, reset to 0 on ok)
- Max concurrency: env `CC_MAX_CONCURRENT` (default 3); queue excess tasks

**Emergency stop** (`emergencyStop(sid)`): `kill(pid, 'SIGTERM')`, wait 3s,
`kill(pid, 'SIGKILL')` if still alive, remove PID file.

**Global stop** (`emergencyStopAll()`): iterate all running tasks.

### `src/lib/heartbeat.ts`

Parses assistant-turn text lines for structured markers:

```
DECISION: <prompt text>      → INSERT ops_decisions (status=pending)
INBOX: <message body>        → INSERT ops_inbox
```

Rules:
- Single-line only; no multi-line block support.
- Dedupe: `INSERT OR IGNORE` on `(session_id, prompt)` hash for decisions,
  `(session_id, body)` hash for inbox — so a restart doesn't duplicate.
- Called per-line from dispatcher's stdout reader.

### `src/lib/scheduler.ts`

**Cron grammar supported**: `M H * * <DOW>` where `M` is 0–59, `H` is 0–23,
`DOW` is `0-6` or a comma-separated list (e.g. `0,1,2,3,4`).

`nextFireAt(cron: string, from: Date): Date` — pure function, no deps.

**Materializer loop** (`materializeSchedules(db)`): runs every 60s.
For each enabled schedule where `next_fire_at <= now`:
1. Insert a new `ops_tasks` row (status=pending) with the schedule's prompt/cwd/model.
2. Update `ops_schedules.last_fire_at = now`, compute and store new `next_fire_at`.
Uses `execWrite` (BEGIN IMMEDIATE) for the pair of writes.

Integrate into the main 60s loop in `src/index.ts` alongside the existing sync loop.

---

## 3. New API routes

All mounted in `src/index.ts`; Phase 1 stubs (returning 404) get replaced.

### Tasks — `src/routes/tasks.ts`

```
GET  /api/tasks                   list (filter: status, limit, offset)
POST /api/tasks                   create (title, prompt, cwd, model)
GET  /api/tasks/:id               detail + recent tool timeline
PATCH /api/tasks/:id/cancel       cancel pending/running task
DELETE /api/tasks/:id             delete completed/failed/cancelled task
```

`POST /api/tasks` validates `task_id` = UUID v4 (generated server-side),
inserts with `status=pending`, then immediately calls `dispatcher.enqueue(task)`.

### Schedules — `src/routes/schedules.ts`

```
GET  /api/schedules               list all
POST /api/schedules               create (title, cron, prompt, cwd, model)
PATCH /api/schedules/:id          update (enabled, cron, title, prompt)
DELETE /api/schedules/:id         delete + cancel any pending spawned tasks
```

Validate cron with `nextFireAt` before insert — return 400 if unparseable.

### Decisions — `src/routes/decisions.ts`

```
GET  /api/decisions               list (filter: status=pending)
POST /api/decisions/:id/answer    { answer: string } → status=answered, inject to session stdin
POST /api/decisions/:id/dismiss   status=dismissed
```

### Inbox — `src/routes/inbox.ts`

```
GET  /api/inbox                   list (filter: read=false)
POST /api/inbox/:id/read          mark read
DELETE /api/inbox/:id             delete
```

### Sessions (extend existing) — `src/routes/sessions.ts`

```
POST /api/sessions/live/:sid/message   { text: string } → dispatcher.injectMessage
```

Replace the Phase 1 404 stub.

### System — extend `src/routes/health.ts`

```
POST /api/system/emergency-stop        { session_id? } → stop one or all
GET  /api/system/emergency-stop/status → { running: number; stopped: [] }
```

---

## 4. UI panels

### TaskBoard (`src/components/panels/TaskBoard.tsx`)

Four swimlane columns: Pending / Running / Completed / Failed.  
Each card shows: title, cwd (truncated), elapsed time (running), stop-reason
badge (completed/failed), consecutive_failures badge if > 0.  
Click card → TaskDetailDrawer (Sheet): full prompt, tool timeline (reuse
SessionDrawer pattern from LiveSessionsCard), cancel/delete actions.  
"New Task" button opens TaskComposer.

### TaskComposer (`src/components/panels/TaskComposer.tsx`)

Sheet/modal with fields: Title, Prompt (textarea), CWD (defaulting to current
`system_state.cwd`), Model (select, default from system_state). Submit →
`POST /api/tasks`. Validate non-empty prompt before submit.

### SchedulesCard (`src/components/panels/SchedulesCard.tsx`)

Table of schedules: title, cron, next_fire_at, enabled toggle (PATCH inline).
"New Schedule" button opens ScheduleComposer.

### ScheduleComposer (`src/components/panels/ScheduleComposer.tsx`)

Fields: Title, Cron expression (text + inline preview of next 3 fire times
computed client-side from the same cron grammar), Prompt, CWD, Model.
Cron preview updates on change; shows error if unparseable.

### DecisionsCard (`src/components/panels/DecisionsCard.tsx`)

List of pending decisions. Each row: truncated prompt, session title, age.
Expand → inline answer textarea + "Answer" / "Dismiss" buttons.  
Answered/dismissed decisions fade and shift to a collapsed "Resolved" section.

### InboxCard (`src/components/panels/InboxCard.tsx`)

Unread-first list. Each row: message body (truncated), session title, age,
"Mark read" button. Unread count badge on the CollapsibleSection title.

### EmergencyStopBanner (`src/components/panels/EmergencyStopBanner.tsx`)

Appears when `GET /api/system/emergency-stop/status` returns `running > 0`.
Red banner at the top of CommandPage (above AttentionBar): "X sessions running
— Emergency stop all" button. Per-session stop available in TaskBoard card.

### Update `CommandPage.tsx`

- Add `EmergencyStopBanner` above `AttentionBar`.
- Replace "Coming in Phase 2" stub with the real Mission Control section:
  `TaskBoard`, `SchedulesCard`, `DecisionsCard`, `InboxCard` in
  CollapsibleSection wrappers.
- Add unread badge count to InboxCard's CollapsibleSection title.

### New hooks in `useQueries.ts`

```ts
useTasks(params?)          // GET /api/tasks, 5s refetch
useTask(id)                // GET /api/tasks/:id
useSchedules()             // GET /api/schedules, 30s refetch
useDecisions(status?)      // GET /api/decisions, 10s refetch
useInbox(unreadOnly?)      // GET /api/inbox, 10s refetch
useEmergencyStatus()       // GET /api/system/emergency-stop/status, 5s refetch
```

---

## 5. Tests

Add to `tests/`:

| File | Coverage |
|------|----------|
| `scheduler.test.ts` | `nextFireAt` for several cron expressions; materializer creates task and advances `next_fire_at`; duplicate-fire guard |
| `dispatcher.test.ts` | Enqueue/dequeue; max-concurrency cap; PID file written on spawn; `consecutive_failures` increment/reset |
| `heartbeat.test.ts` | DECISION: and INBOX: parsing; `INSERT OR IGNORE` deduplication; multi-line line ignored |
| `tasks_api.test.ts` | Create task → pending; cancel → cancelled; cannot cancel completed |

---

## 6. Resolved spec gaps (applied here)

- **`consecutive_failures` semantics**: +1 on `fail_task`, reset to 0 on
  successful `complete_task`. AttentionBar surfaces tasks with ≥ 3 consecutive
  failures as an issue.
- **DECISION:/INBOX: grammar**: single-line `DECISION: <text>` / `INBOX: <text>`,
  fence-aware (skip lines inside ` ``` ` blocks).
- **Queue idempotency**: `<sid>.injected` byte-offset file alongside
  `<sid>.jsonl`, so dispatcher restart replays nothing.
- **Cron grammar**: `M H * * <DOW>` only — no ranges, no `*/N` step syntax.
  ScheduleComposer UI enforces this via a structured picker rather than free text.
- **`CC_MAX_CONCURRENT`**: default 3; queue depth unbounded (FIFO).

---

## 7. Verification checklist

1. `bun test ./tests/` passes (all Phase 1 + new Phase 2 tests).
2. `POST /api/tasks` with a real prompt spawns a process; `GET /api/tasks/:id`
   transitions through `pending → running → completed`.
3. A `DECISION:` line in session output appears in `GET /api/decisions`; answering
   it via `POST /api/decisions/:id/answer` injects to session stdin within 2s.
4. Create a schedule with `cron: "* * * * *"` (every minute); wait 70s; verify a
   new task row exists in `ops_tasks` with the schedule's prompt.
5. `POST /api/system/emergency-stop` with a running session terminates the process
   and updates task status to `cancelled`; PID file removed.
6. TaskBoard renders all four swimlanes; new task created via TaskComposer appears
   in Pending immediately.
7. DecisionsCard: pending decision visible; answer submitted via UI injects to
   session; card row moves to Resolved.
8. `cc doctor` exits 0 with Phase 2 dispatcher check added (process count,
   queue depth).

---

## 8. Out of scope (Phase 3)

Telegram bridge (`notifier.ts`, `telegram_handler.ts`, `telegram_bot.ts`,
`dash_router.ts`, `message_db.ts`, systemd telegram unit). Phase 3 plan TBD.
