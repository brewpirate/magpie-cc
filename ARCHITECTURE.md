# Architecture

## System shape

```
Claude Code (claude CLI)
  │
  ├─ JSONL session files  (~/.claude/projects/**/*.jsonl)
  │      └── sync_sessions.ts  (incremental, offset-tracked)
  │
  ├─ OTEL exporter  (OTLP/HTTP)
  │      └── POST /v1/logs, /v1/metrics  → otel_events, otel_metrics
  │
  └─ Hook scripts  (session_state_hook.ts)
         └── live_session_state table

Bun HTTP server  (Hono + @hono/zod-openapi)
  ├─ /api/*          REST endpoints
  ├─ /api/firehose   SSE stream (otel_events tail)
  ├─ /telegram       Webhook endpoint (Telegram Bot API)
  └─ /               Serves ui/dist/

Dispatcher (src/lib/dispatcher.ts)
  ├─ Bun.spawn  → claude CLI subprocesses
  ├─ Reads ops_tasks, ops_schedules
  └─ Writes DECISION:/INBOX: markers → ops_decisions, ops_inbox

Notifier (src/lib/notifier.ts)
  └─ Polls every 10s → sends Telegram messages for unsent decisions/inbox/tasks

Long-poll / Webhook (src/lib/telegram_handler.ts)
  └─ Receives Telegram updates → dash_router.ts commands
```

## Database tables

All tables live in a single SQLite file (WAL mode).

### Session data

| Table | Key columns | Notes |
|---|---|---|
| `sessions` | `session_id`, `cwd`, `model`, `started_at`, `total_tokens`, `effective_tokens` | One row per JSONL file |
| `token_usage` | `date`, `model`, `source`, `input_tokens`, `output_tokens`, `cache_*` | Daily rollup |
| `tool_calls` | `session_id`, `tool_name`, `ts`, `duration_ms`, `error` | One row per tool use/result pair |
| `jsonl_offsets` | `path`, `offset`, `mtime` | Tracks incremental JSONL parse position |

### Observability

| Table | Notes |
|---|---|
| `otel_events` | Raw OTLP log records; `received_at` indexed |
| `otel_metrics` | OTLP metric data points |
| `mcp_stats` | Per-server/tool latency rollups (rebuilt by mcp_analyzer) |
| `mcp_schemas` | Tool input schemas from OTEL attributes |
| `activities` | Hook activity log |
| `live_session_state` | Last-known state per session (tool, status) |

### System

| Table | Notes |
|---|---|
| `system_state` | Key/value: `last_sync_at`, `otel_drops_total` |
| `skills` | Skills registry rebuilt from `~/.claude/` |

### Mission control (Phase 2)

| Table | Notes |
|---|---|
| `ops_tasks` | Tasks dispatched to claude CLI |
| `ops_schedules` | Cron-based recurring tasks |
| `ops_decisions` | DECISION: markers awaiting human answer |
| `ops_inbox` | INBOX: messages from running tasks |

### Telegram (Phase 3)

| Table | Notes |
|---|---|
| `telegram_state` | Key/value: `chat_id`, `webhook_url`, `last_seen`, `last_update_id` |
| `notification_log` | Dedup log; UNIQUE(type, ref_id, chat_id) prevents double-sends |

## Token accounting

- `effective_tokens` = `input_tokens + output_tokens + cache_creation_tokens`
  (excludes cache_read_tokens, which are ~10× cheaper)
- `total_tokens` = all four fields summed (for raw volume tracking)
- Cost estimates use Anthropic published rates per model

## Concurrency model

All writes go through `execWrite(db, fn)` which wraps the callback in `BEGIN IMMEDIATE` with `PRAGMA busy_timeout = 5000`. This serializes concurrent writers (sync loop, OTEL ingest, dispatcher, notifier, scheduler) and prevents `SQLITE_BUSY` under load.

Reads run outside transactions — SQLite WAL mode allows concurrent readers alongside a single writer.

## OTEL drop tracking

Every row in a batch that fails `safeParse` increments `otel_drops_total` in `system_state` and logs a WARN to stderr. The counter is exposed at `GET /api/system/health` and visible in the SystemHealthStrip UI component.

## Key design decisions

- **No ORM** — raw SQL throughout; schema defined in `src/schema.ts` as idempotent `CREATE TABLE IF NOT EXISTS`.
- **Bun-native** — `bun:sqlite` (synchronous), `Bun.spawn` for subprocesses, `bun test` for tests.
- **Always-200 OTEL endpoints** — `/v1/logs` and `/v1/metrics` return 200 regardless of parse errors, per OTLP collector contract.
- **Telegram credentials in `.env`** — not in `~/.claude/settings.json` to prevent creds leaking into OTEL telemetry.
