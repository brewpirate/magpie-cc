# Command Centre — Handover Guide

Runtime reference for operating, debugging, and extending the dashboard.

---

## Quick Start

```bash
# Install deps + build UI
bun install
bun run ui:build

# Start server (default: http://127.0.0.1:8765)
bun run start

# Or with hot-reload during development
bun run dev
```

Environment variables (all optional — sane defaults shown):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8765` | HTTP listen port |
| `HOST` | `127.0.0.1` | HTTP listen host |
| `CC_DB_PATH` | `./data/command-centre.db` | SQLite database path |
| `CC_SYNC_INTERVAL` | `120` | JSONL sync interval in seconds |
| `ANTHROPIC_API_KEY` | — | Required for task dispatch + `/api/schedules/parse-nl` |
| `TELEGRAM_BOT_TOKEN` | — | Enable Telegram bridge |
| `TELEGRAM_WEBHOOK_SECRET` | — | Optional webhook security token |
| `CC_TELEGRAM_NOTIFY` | `decisions,inbox,tasks` | Comma-separated notification types |
| `CC_RETENTION_OTEL_DAYS` | `0` (off) | OTEL events older than N days are deleted |
| `CC_RETENTION_TOOL_CALLS_DAYS` | `0` (off) | tool_calls older than N days are deleted |

---

## Architecture Overview

```
Claude Code (IDE / CLI)
  │  OTEL traces  → POST /v1/traces
  │  JSONL logs   → ~/.claude/projects/**/*.jsonl
  ▼
Command Centre (Bun + Hono)
  ├── src/index.ts          — app entry, background loops
  ├── src/routes/           — all API routes (OpenAPIHono + createRoute)
  ├── src/lib/
  │   ├── sync_sessions.ts  — JSONL → sessions + tool_calls
  │   ├── dispatcher.ts     — Claude Code subprocess runner
  │   ├── scheduler.ts      — cron materialiser
  │   ├── notifier.ts       — Telegram push notifications
  │   ├── telegram_handler.ts — inbound message + callback_query router
  │   └── dash_router.ts    — /command text handler
  └── src/schema.ts         — CREATE TABLE IF NOT EXISTS DDL + migrations
```

API spec (auto-generated): `GET /api/openapi.json`  
Scalar UI: `GET /api/docs`

---

## Database

SQLite WAL at `CC_DB_PATH`. Key tables:

| Table | Purpose |
|---|---|
| `sessions` | One row per Claude Code session |
| `tool_calls` | Every tool invocation with latency |
| `otel_events` | OTLP spans/logs from the IDE hook |
| `ops_tasks` | Mission Control tasks |
| `ops_schedules` | Recurring schedules (cron) |
| `ops_decisions` | Decision checkpoints awaiting answer |
| `ops_inbox` | Inbound messages from running tasks |
| `notification_log` | Tracks what's been sent to Telegram (dedup + snooze) |
| `telegram_state` | Key-value store for Telegram config (chat_id, webhook_url, …) |

**Migrations** are additive `ALTER TABLE ADD COLUMN` calls in `initSchema()` (`src/db.ts`). Safe to re-run — `migrateAddColumn` is a no-op if the column already exists.

**Inspecting live data:**
```bash
sqlite3 ./data/command-centre.db
.tables
SELECT * FROM ops_tasks ORDER BY created_at DESC LIMIT 10;
```

---

## Task Dispatcher

`src/lib/dispatcher.ts` — spawns `claude` subprocesses.

- **Status flow:** `pending` → `running` → `completed` | `failed` | `cancelled`
- **Approval gate:** if `requires_approval=1`, task enters `awaiting_approval` and is NOT enqueued until `POST /api/tasks/:id/approve`
- **Emergency stop:** `POST /api/system/emergency-stop` kills all running subprocesses and sets a flag; `POST /api/system/emergency-resume` clears it
- **Re-run:** `POST /api/tasks/:id/rerun` resets a `failed` task to `pending` and re-enqueues

Subprocess stdin is a named pipe at `/tmp/cc-task-{id}.pipe`. `POST /api/sessions/live/:sid/message` writes to it for stream-mode injection.

---

## Telegram Bridge

**Setup:**
1. Create a bot via @BotFather → copy token to `TELEGRAM_BOT_TOKEN`
2. Start server, open your bot in Telegram, send `/start` — this registers the `chat_id`
3. Optionally set a webhook: `POST /api/telegram/webhook` (see OpenAPI docs)

**Without a webhook**, the server long-polls Telegram every 3 seconds automatically.

**Inline button actions** (sent automatically with notifications):

| Button | callback_data | Effect |
|---|---|---|
| ✓ Approve | `approve:{id8}` | Flips `awaiting_approval` → `pending`, enqueues |
| ↻ Re-run | `rerun:{id8}` | Resets failed task, enqueues |
| ✓ Answer yes | `answer:{id8}:yes` | Answers pending decision |
| ✗ Dismiss | `dismiss:{id8}` | Marks decision dismissed |
| Snooze 30m | `snooze:{id8}:30` | Re-fires notification after 30 min |
| ✗ Dismiss (task) | `dismiss_task:{id8}` | Suppresses task notification |

**Text commands:** `/start`, `/status`, `/tasks`, `/inbox`, `/run {prompt}`, `/answer {id} {text}`, `/dismiss {id}`, `/stop {id}`, `/stopall`

---

## Common Debug Scenarios

**Server won't start:**
- Check port conflict: `lsof -i :8765`
- Check `CC_DB_PATH` directory is writable

**JSONL sync not picking up sessions:**
- Verify Claude Code has OTEL hook configured: `cat ~/.claude/settings.json | grep otel`
- Manual sync: `POST /api/sync` or `bun run sync`
- Check offset table: `SELECT * FROM jsonl_offsets;` — delete a row to force re-read

**Task stuck in `running`:**
- Check subprocess: `ps aux | grep claude`
- Emergency stop: `POST /api/system/emergency-stop`
- Inspect logs: `SELECT * FROM tool_calls WHERE session_id='{session_id}' ORDER BY ts DESC LIMIT 20`

**Telegram not sending:**
- `GET /api/telegram/status` — confirms `enabled: true` and shows masked chat_id
- `POST /api/telegram/test` — sends a test message; check response for error
- Verify `TELEGRAM_BOT_TOKEN` is set: `echo $TELEGRAM_BOT_TOKEN`

**OpenAPI spec is empty:**
- All routes must use `app.openapi(createRoute(...), handler)` — plain `app.get()` routes won't appear

---

## Running Tests

```bash
# Backend (bun test, excludes Playwright)
bun test tests/

# UI type check
cd ui && bun x tsc -b --noEmit

# UI build
bun run ui:build
```

The 11 failing tests in `dash_router` and `playwright` suites are pre-existing and unrelated to the core API.

---

## Systemd Service

A template unit is provided at `install/command-centre.service`. Install with:

```bash
cp install/command-centre.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now command-centre
journalctl --user -u command-centre -f
```
