# Spec Compliance Gaps — Build-Your-Own Claude Code Dashboard

## Context

A full audit was run against `docs/build-your-own-dashboard-prompt.md` comparing the spec to the current implementation (Phases 1–4 complete, on `main`). The implementation is in good shape overall — all 33 UI panels exist, all observability endpoints exist, OTEL ingest/sync/Telegram/doctor are all present. The gaps below are real spec requirements that are partially or fully missing.

---

## Confirmed Gaps

### 1. ops_tasks schema — missing columns

`src/schema.ts` defines `ops_tasks` with a minimal schema. The spec requires:

| Missing column | Type | Purpose |
|---|---|---|
| `priority` | TEXT | high/medium/low |
| `quadrant` | TEXT | do/schedule/delegate/archive |
| `requires_approval` | INTEGER | 0/1 — gates to awaiting_approval |
| `risk_level` | TEXT | low/medium/high |
| `dry_run` | INTEGER | 0/1 |
| `execution_mode` | TEXT | stream/classic |
| `assigned_skill` | TEXT | skill name |
| `approved_at` | TEXT | timestamp when approved |
| `duration_ms` | INTEGER | derived from started→ended |
| `output_summary` | TEXT | rename from `result_summary` |

Add via `_migrate_add_column` pattern. `result_summary` → `output_summary` rename needs a migration.

**File:** `src/schema.ts`, `src/db.ts` (add migration calls)

---

### 2. Missing API endpoints

#### Tasks
- `POST /api/tasks/:id/approve` — flip `awaiting_approval → pending`, stamp `approved_at`. Return `{approved: true}`.
- `POST /api/tasks/:id/rerun` — only if `status='failed'` (400 otherwise). Reset to pending, clear `ended_at/started_at/result_summary/session_id`. Preserve `consecutive_failures`. Return `{rerun: true, task_id}`.

**File:** `src/routes/tasks.ts`

#### System
- `POST /api/system/emergency-resume` — clear `emergency_stop` flag in `system_state`. Return `{resumed: true}`.

**File:** `src/routes/health.ts` (or `src/index.ts` alongside emergency-stop)

#### Dispatcher
- `POST /api/dispatcher/trigger` — spawn one-shot dispatcher run for the given task. Calls `enqueue(db, taskId)`. Return `{triggered: true}`.

**File:** `src/index.ts` or new `src/routes/dispatcher.ts`

#### Schedules
- `GET /api/schedules/:id/runs?limit=10` — last N tasks materialized from this schedule. Query `ops_tasks WHERE schedule_id = ?` ordered by `created_at DESC LIMIT ?`.

**File:** `src/routes/schedules.ts`

#### Decisions (internal creation)
- `POST /api/decisions` — body `{session_id, prompt}`. `INSERT OR IGNORE` (idempotent). Returns `{id, created: bool}`. Used by dispatcher when parsing `DECISION:` markers.

**File:** `src/routes/decisions.ts`

#### Inbox (internal creation + reply)
- `POST /api/inbox` — body `{session_id, body, direction}`. Insert message. Used by dispatcher for `INBOX:` markers.
- `POST /api/inbox/:id/reply` — body `{text}`. Writes to task's queue file so dispatcher injects into stdin. Returns `{replied: true}`.

**File:** `src/routes/inbox.ts`

#### Sessions live message
- `POST /api/sessions/live/:sid/message` — **already exists** (confirmed in audit). No action needed.

#### Schedules parse-nl
- `POST /api/schedules/parse-nl` — body `{text}`. Call Claude Haiku to convert natural language to cron. Return `{cron, description}`. Gracefully degrade with 503 if `ANTHROPIC_API_KEY` not set.

**File:** `src/routes/schedules.ts`

---

### 3. UI — TaskComposer/TaskBoard gaps

`MissionControlPanels.tsx` has `TaskComposerSheet` internally but the form only exposes `title`, `prompt`, `cwd`, `model`. The spec requires:
- Mode picker: Interactive (default) / One-shot
- Priority selector
- Quadrant picker
- Risk level
- `requires_approval` checkbox
- `dry_run` checkbox with tooltip

`TaskBoard` is missing:
- **Approve button** on `awaiting_approval` tasks (calls `POST /api/tasks/:id/approve`)
- **Rerun button** on `failed` tasks only (spec: "gate on `t.status === 'failed'` only, not done")
- Current `Rerun` label might be shown on `done` tasks incorrectly

**File:** `ui/src/components/panels/MissionControlPanels.tsx`

---

### 4. Telegram — missing notification types + spec deviations

**Missing notification types in `notifier.ts`:**
- `awaiting_approval` tasks: "🟡 Approval needed"
- Overdue schedules: "⏰ Schedule overdue" (when `next_run_at < now - 5min`)

**Snooze:** spec requires `snoozed_until` column on `notification_log`. Currently missing — schema has `(type, ref_id, chat_id)` unique index only. Need to add column + `_already_notified()` that re-fires when snooze elapses.

**Inline buttons:** spec says inline buttons for Telegram messages (✓ Approve, Snooze 30m, ↻ Re-run, Dismiss). Current implementation uses plain text commands. This would require `answerCallbackQuery` + inline keyboard in `sendMessage`. **However** the spec also says "Plain text only — no parse_mode='markdown'" — the inline buttons are separate from parse_mode. They're passed as `reply_markup.inline_keyboard`. This is a significant addition.

**File:** `src/lib/notifier.ts`, `src/schema.ts` (add `snoozed_until` to notification_log), `src/lib/telegram_bot.ts` (add `inline_keyboard` support to `sendMessage`)

---

### 5. Missing documentation

- **HANDOVER.md** — spec requires a runtime/debugging guide. Not created.

**File:** `HANDOVER.md` (create at repo root)

---

### 6. Doctor — minor gaps

- Missing: `claude CLI on PATH` check (spec requires this)
- Missing: systemd service status check (`systemctl --user is-active com.commandcentre.dashboard`)

**File:** `src/scripts/doctor.ts`

---

## Priority and Recommended Execution Order

### P1 — Schema + core API (unblocks stop conditions)
1. `src/schema.ts` — add missing `ops_tasks` columns via `_migrate_add_column`
2. `src/routes/tasks.ts` — add approve + rerun endpoints
3. `src/routes/health.ts` — add emergency-resume
4. `src/routes/schedules.ts` — add runs + parse-nl endpoints
5. `src/routes/decisions.ts` — add create endpoint
6. `src/routes/inbox.ts` — add create + reply endpoints
7. `src/index.ts` — add dispatcher trigger route

### P2 — UI completeness
8. `ui/src/components/panels/MissionControlPanels.tsx` — TaskComposerSheet fields + TaskBoard approve/rerun buttons

### P3 — Telegram enhancements
9. `src/schema.ts` — add `snoozed_until` to `notification_log`
10. `src/lib/notifier.ts` — add awaiting_approval + overdue schedule notification types + snooze logic
11. `src/lib/telegram_bot.ts` — add `inline_keyboard` param to `sendMessage`

### P4 — Docs + doctor polish
12. `HANDOVER.md` — create
13. `src/scripts/doctor.ts` — add claude CLI + systemd checks

---

## Verification

After implementing:
1. `bun test` — all tests still pass
2. Create a task with `requires_approval: true` → confirm it lands in `awaiting_approval` status
3. Call `POST /api/tasks/:id/approve` → confirm it flips to `pending` and dispatcher picks it up
4. Let task fail → call `POST /api/tasks/:id/rerun` → confirm it resets and re-runs
5. `POST /api/system/emergency-stop` then `POST /api/system/emergency-resume` → confirm flag clears
6. Create schedule → wait past next_run_at → `GET /api/schedules/:id/runs` returns the materialized task
7. `bun run dashboard:build` — no type errors
