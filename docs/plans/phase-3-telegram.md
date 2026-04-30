# Phase 3 Plan: Telegram Bridge

## Context

Phase 1 delivered a read-only observability dashboard.
Phase 2 added the actuation layer: dispatcher, tasks, schedules, decisions, inbox.

Phase 3 adds the **Telegram bridge** — a bot that lets you interact with the
dashboard from your phone. You can receive notifications when tasks complete or
decisions need answering, and reply directly in Telegram to inject answers or
create new tasks without opening a browser.

Working directory: `/home/daniel/Projects/ai-projects/command-center`  
Stack: Bun + Hono + bun:sqlite (same as Phase 1/2)

---

## 1. Architecture overview

```
Claude Code session
      │ stdout (DECISION:/INBOX:)
      ▼
  dispatcher.ts  ──→  ops_decisions / ops_inbox
                                │
                           notifier.ts  (polls every 10s)
                                │
                        telegram_bot.ts  (sends messages)
                                │
                        Telegram Bot API
                                │
                        telegram_handler.ts  (receives updates via webhook or long-poll)
                                │
                           dash_router.ts  (translates Telegram commands → API calls)
                                │
                    /api/tasks, /api/decisions, etc.
```

Two processes beyond the main server:
- **`notifier.ts`** — long-running daemon that polls for unsent notifications and dispatches to Telegram
- **`telegram_handler.ts`** — either a webhook receiver (mounted on `/telegram/webhook`) or a long-poll loop

Both can run inside `src/index.ts` as background tasks (same process), or as
standalone Bun scripts launched by systemd. Phase 3 uses same-process for
simplicity; Phase 4 can split if needed.

---

## 2. New database tables

```sql
notification_log(
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  type          TEXT NOT NULL,         -- 'decision' | 'inbox' | 'task_done' | 'task_failed'
  ref_id        TEXT NOT NULL,         -- decision_id / message_id / task_id
  chat_id       TEXT NOT NULL,
  telegram_msg_id INTEGER,             -- returned by Telegram after send
  sent_at       TEXT NOT NULL
)

telegram_state(
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
)
-- used to store: bot_token, chat_id, webhook_secret, last_update_id (long-poll offset)
```

---

## 3. New server-side modules

### `src/lib/telegram_bot.ts`

Thin wrapper around the Telegram Bot API (`https://api.telegram.org/bot<TOKEN>/`).

```ts
sendMessage(chatId, text, opts?)   // supports parse_mode: "Markdown"
editMessage(chatId, msgId, text)
answerCallbackQuery(callbackQueryId, text?)
setWebhook(url, secret)
deleteWebhook()
getUpdates(offset?)                // for long-poll fallback
```

No third-party Telegram SDK — raw `fetch` calls only, keeping deps minimal.
All methods throw on non-2xx with the Telegram error description included.

### `src/lib/notifier.ts`

Polls every 10s. For each unsent event, sends a Telegram message and records
it in `notification_log`.

**Triggers and message formats:**

| Event | Trigger condition | Message |
|---|---|---|
| Decision pending | New row in `ops_decisions` with `status='pending'` not in `notification_log` | "❓ *Decision needed*\n\n{prompt}\n\n_Session: {title}_\n\nReply /answer {id} {text} or /dismiss {id}" |
| Inbox message | New row in `ops_inbox` with `read=0` not in `notification_log` | "📬 *Inbox*\n\n{body}\n\n_Session: {title}_" |
| Task completed | `ops_tasks.status` flips to `completed` | "✅ *Done:* {title}" |
| Task failed | `ops_tasks.status` flips to `failed` | "❌ *Failed:* {title} (×{consecutive_failures})" |

Deduplication: `INSERT OR IGNORE INTO notification_log(type, ref_id, chat_id, ...)` — `(type, ref_id, chat_id)` unique constraint prevents double-sends.

Rate limit: send at most 1 message per 100ms (Telegram limit: 30/s per bot).

### `src/lib/telegram_handler.ts`

Receives Telegram `Update` objects (via webhook POST or long-poll loop) and
dispatches to `dash_router.ts`.

**Webhook path**: `POST /telegram/webhook` with `X-Telegram-Bot-Api-Secret-Token`
header validation.

**Long-poll fallback**: if no webhook URL is configured, a background loop calls
`getUpdates(offset)` every 3s. Persists `last_update_id` to `telegram_state`.

### `src/lib/dash_router.ts`

Translates Telegram commands into internal API calls. All commands reply with
a confirmation message.

| Command | Action |
|---|---|
| `/start` | Save chat_id to `telegram_state`, reply with feature summary |
| `/status` | Reply with running task count, pending decisions, unread inbox |
| `/tasks` | List last 5 tasks with status badges |
| `/answer {decision_id_prefix} {text…}` | `POST /api/decisions/:id/answer` |
| `/dismiss {decision_id_prefix}` | `POST /api/decisions/:id/dismiss` |
| `/run {prompt…}` | `POST /api/tasks` with text as prompt |
| `/stop {task_id_prefix}` | `PATCH /api/tasks/:id/cancel` |
| `/stopall` | `POST /api/system/emergency-stop` |
| `/inbox` | List last 5 unread inbox messages |

ID prefix matching: commands accept the first 8 chars of a UUID and resolve to
the full ID via `LIKE '{prefix}%'` query — avoids forcing users to type full UUIDs.

### `src/scripts/setup_telegram.ts`

Interactive wizard (run via `cc setup-telegram`):
1. Prompt for bot token (validate by calling `getMe`).
2. Prompt for chat ID (offer to auto-detect via `/start` — wizard starts
   a short-lived long-poll listener and tells user to send `/start` to the bot).
3. Prompt for webhook vs long-poll preference.
4. If webhook: prompt for public URL, call `setWebhook`, generate a random
   secret and store in `telegram_state`.
5. Write `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` to `.env` (not to
   `~/.claude/settings.json` — Telegram creds shouldn't end up in OTEL env).
6. Print test: sends "✅ Telegram bridge configured" to the chat.

---

## 4. API surface additions

### Mount in `src/index.ts`

```
POST /telegram/webhook       — telegram_handler webhook receiver
GET  /api/telegram/status    — { enabled, chat_id_masked, webhook_url, last_seen }
POST /api/telegram/test      — send a test message
POST /api/telegram/disable   — delete webhook + clear telegram_state
```

### Update `/api/system/health`

Add `telegram_enabled: boolean` and `telegram_last_seen: string | null` to the
existing health response so the SystemHealthStrip can show a Telegram pill.

---

## 5. UI additions

### SystemHealthStrip update

Add a **Telegram pill** alongside the existing OTEL/sync pills:
- Green "tg connected" when `telegram_enabled && last_seen < 5min ago`
- Amber "tg idle" when enabled but no recent activity
- Hidden when not configured

### Settings drawer (new)

A `SettingsDrawer.tsx` accessible from the nav (gear icon). Phase 3 scope:
- Telegram section: status, chat ID (masked), "Send test message" button, "Disable" button
- Links to `cc setup-telegram` for initial configuration

The drawer is a `Sheet` component — same pattern as LiveSessionDetail.

---

## 6. New systemd unit

`templates/systemd/com.commandcentre.telegram.service.template`

Runs the same `src/index.ts` entry (Telegram notifier + handler run inside it).
In practice this means the dashboard server itself handles Telegram — no
separate process. The systemd unit is identical to the dashboard unit; the
template exists for users who want a dedicated Telegram-only process (e.g.
on a different port with UI disabled via `CC_NO_UI=1`).

`install.sh` gets a new `--with-telegram` flag that:
1. Runs `setup_telegram.ts`
2. Restarts the dashboard systemd unit so it picks up the new env vars

---

## 7. Tests

| File | Coverage |
|------|----------|
| `tests/telegram_bot.test.ts` | `sendMessage` constructs correct URL + body; throws on non-2xx with Telegram error; `answerCallbackQuery` no-ops on empty text |
| `tests/notifier.test.ts` | Decision triggers notification; `(type, ref_id, chat_id)` unique constraint prevents double-send; task completion triggers notification; rate-limit spacing |
| `tests/dash_router.test.ts` | `/answer` resolves prefix to full ID; `/run` creates task; `/stop` cancels; unknown command replies gracefully; ID not found replies gracefully |
| `tests/telegram_handler.test.ts` | Webhook rejects missing/wrong secret; valid update dispatched to dash_router; long-poll offset advances after processing |

All Telegram API calls are mocked via `mock.module` — no real HTTP in tests.

---

## 8. Resolved design decisions

- **Webhook vs long-poll**: wizard lets user choose. Webhook is preferred (lower
  latency); long-poll is the fallback for local dev where no public URL exists.
- **Credential storage**: `TELEGRAM_BOT_TOKEN` in `.env` loaded via
  `src/index.ts` with `Bun.env`. Not in `~/.claude/settings.json`.
- **Chat ID scope**: single chat ID (personal or group). Multi-user is out of
  scope.
- **Message format**: plain Markdown (`parse_mode: "Markdown"`). No inline
  keyboards in Phase 3 — keeps the bot API surface minimal.
- **Notification opt-out**: set `CC_TELEGRAM_NOTIFY=decisions,inbox,tasks` env
  to control which event types trigger notifications. Default: all three.

---

## 9. Verification checklist

1. `bun test ./tests/*.test.ts` passes (all Phase 1/2/3 tests).
2. `cc setup-telegram` completes without error; test message arrives in Telegram.
3. Create a task via `POST /api/tasks`; when it completes, a Telegram message
   arrives within 15s.
4. Insert a decision row manually; Telegram notification arrives within 15s;
   reply `/answer {prefix} yes` in Telegram; decision status flips to `answered`
   in the dashboard.
5. `GET /api/telegram/status` returns `enabled: true` with masked chat ID.
6. SystemHealthStrip shows the Telegram pill as green.
7. `POST /api/telegram/disable` clears state; pill disappears from dashboard.
8. Webhook: confirm `X-Telegram-Bot-Api-Secret-Token` mismatch returns 403.

---

## 10. Out of scope (Phase 4)

Playwright e2e for Telegram UI, screenshots in README, `cc doctor` Telegram
check, ARCHITECTURE.md, HANDOVER.md, OpenAPI spec generation, bundle splitting.
