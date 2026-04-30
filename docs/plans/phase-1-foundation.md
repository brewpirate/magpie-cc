# Spec Review: Build-Your-Own Claude Code Dashboard

## Context

The user pasted `docs/build-your-own-dashboard-prompt.md` — a self-contained
~800-line build prompt for a local Claude Code "command centre" (FastAPI +
SQLite + React/Vite, dispatcher daemon, optional Telegram, OTEL ingest,
~33 panels). It was authored to be dropped into a *fresh* Claude Code
session in an empty folder on **macOS**.

User's request: **review the spec, surface gaps and risks, and lay out a
phased plan with an MVP first.** This file is that review + Phase 1 plan.
Later phases will get their own plan files. **No code is being written
yet** — code follows after the user signs off on the spec changes below.

Target environment: Linux (the user's box), so all macOS-specific
mechanisms are remapped.

**Stack swap from spec**: the original prompt mandates Python 3.10+ /
FastAPI / uvicorn / venv on the backend. After review the user asked to
switch to **TypeScript on Bun + Hono + `bun:sqlite`**. This file reflects
that swap — see §2a for rationale.

Working directory state: `/home/daniel/Projects/ai-projects/command-center`
contains only the spec doc — empty repo, clean slate.

---

## 1. Spec issues to resolve before any code

These are real ambiguities or bugs in the prompt as written. Each one
needs an answer (or an explicit "punt to implementation default") before
Phase 1 starts.

### 1a. Undefined terms / fields

- **`sessions.effective_tokens`** is in the schema but never defined.
  Likely `input_tokens + output_tokens + cache_creation` (excludes
  cache reads, which are 90% cheaper). Needs to be pinned — the
  ProjectBreakdown panel surfaces it.
- **`sessions.total_tokens`** vs `effective_tokens` — same gap.
- **`parse_cron_simple()`** is referenced for schedule materialization
  and the heartbeat parser, but its supported grammar is never spec'd.
  ScheduleComposer only emits `M H * * <DOW>` shapes (hour, minute,
  weekday list) — so the parser only needs that subset. Worth stating.
- **DECISION: / INBOX: marker grammar** — dispatcher parses these out of
  assistant text, but the format isn't given. Proposal: single-line
  `DECISION: <prompt text>` and `INBOX: <message>`, fence-aware as the
  spec says. Multi-line blocks are out of scope.
- **`consecutive_failures`** lifecycle — spec stores it but never
  describes increment/reset. Proposal: `+1` on `fail_task`, reset to 0
  on successful `complete_task`; surfaced by the AttentionBar to flag
  flaky tasks (e.g. ≥3 in a row).

### 1b. Cross-platform porting (Linux adaptation, per user direction)

| macOS bit in spec | Linux replacement |
|---|---|
| launchd plists in `templates/launchd/` | systemd `--user` units in `templates/systemd/` (`com.commandcentre.mission-control.service` etc.); installer runs `systemctl --user enable --now`. |
| `~/Library/Application Support/Claude/local-agent-mode-sessions/` (Cowork detection) | No Linux equivalent. `sync_cowork.py` becomes a no-op stub on Linux; installer skips Cowork prompt. |
| Homebrew Python prefix probe | N/A — stack is now Bun. Installer probes `bun --version` (require ≥1.1) and bails with install instructions if missing. |
| `/Users/<name>` strip in ProjectBreakdownCard | Already regex-based in spec. Add `/home/<name>` branch in the same regex. |
| `ps -p {pid} -o command=` argv check | Identical on Linux — keep. |
| `ps eww` env-disclosure rationale (macOS 12+ root-only) | On Linux `/proc/<pid>/environ` is owner-readable, so env-marker scanning *would* work. PID-file approach is still simpler and equally correct — keep PID files; rewrite the rationale comment to "portable + race-free." |
| `~/.local/bin` PATH symlink | Same on Linux — keep. |

### 1c. Operational risks worth flagging up front

1. **SQLite multi-writer contention.** Sync loop, OTEL ingest, dispatcher,
   notifier, schedule materializer, manual `/api/sync` — all write to one
   `.db` file. Spec only mentions `BEGIN IMMEDIATE` for schedule
   materialization. Need a single helper (`db.execute_write(...)`) that
   wraps every write in `BEGIN IMMEDIATE` + `busy_timeout=5000`,
   otherwise `database is locked` will appear under load.
2. **OTEL ingest "always 200" + silent per-row drops.** Debugging
   nightmare. Add a counter: `otel_drops_total` exposed via
   `/api/system/health` and logged to stderr at WARN. Otherwise a
   schema mismatch goes unnoticed for days.
3. **JSONL re-parse on mtime change re-reads the whole file.** O(n²) for
   long-running sessions. Need per-file `synced_offset` (bytes) tracked
   either in `sessions.synced_at`-adjacent column or a tiny
   `jsonl_offsets(path, offset, mtime)` table.
4. **Unbounded growth.** `otel_events` and `tool_calls` are append-only
   with no retention. After a heavy week these are millions of rows.
   Add a nightly retention loop (default: 30 days for `otel_events`,
   90 days for `tool_calls`) — env-overridable, off by default if user
   wants forever.
5. **30s React Query polling × ~30 panels = thundering herd.**
   Stagger via per-panel `staleTime` and a single SSE channel for the
   genuinely live bits (firehose, live sessions). Most observability
   panels can drop to 60s polling without losing utility.
6. **Decision/inbox queue-file injection race.** Dispatcher polls
   `.tmp/mission-control-queue/{sid}.jsonl` and "injects each line once
   to stdin." Need an idempotency mechanism — e.g. dispatcher writes a
   sibling `.injected` offset file rather than tracking offsets in
   memory only, so a dispatcher restart mid-session doesn't replay or
   skip lines.

### 1d. Security touch-ups

- Path-traversal validation on `session_id` is called out for
  `/api/sessions/live/{sid}/message`. Same UUID check is needed for
  every endpoint and PID-file path that interpolates `session_id`.
- Telegram `dash_router` posts to `DASHBOARD_URL` (default
  `127.0.0.1:8765`). On non-default port, the env var must be sourced
  by the systemd unit — flag this in the install wizard.

### 1e. Test coverage gap

Spec requires Playwright e2e but **zero Python tests**. Given the
emphasis on idempotency (migration helper, OTEL upserts, schedule
materialization, decision dedupe), this is the riskiest gap. Phase 1
should add a tiny pytest suite covering: `_migrate_add_column`,
`token_usage` daily rollup, `tool_calls` pairing with the 10-min cap,
schedule cron-next-fire computation, and decision `INSERT OR IGNORE`
semantics.

---

## 2a. Stack: TypeScript + Bun + Hono (replaces spec's Python/FastAPI)

**Runtime**: Bun ≥1.1. One binary, no venv, no `node_modules` for the
server (Bun resolves npm deps directly). Cross-platform parity is
better than Python's — no homebrew dance, no `python3.9 vs 3.12`
fork in the installer.

**HTTP framework**: **Hono** + **`@hono/zod-openapi`**. Reasons:
(1) types-first — route inference flows from request to handler to
client via `hc<AppType>`, killing the `lib/api.ts` drift risk;
(2) `hono/streaming` provides proper SSE for `/api/firehose` +
`/api/sessions/live/*/stream`; (3) `serveStatic` from `hono/bun`
mounts `ui/dist/` natively; (4) `@hono/zod-openapi` defines each
route with a zod schema and auto-generates a live OpenAPI 3.1 doc at
`/api/openapi.json` plus a Swagger/Scalar UI at `/api/docs` — useful
for `cc doctor` smoke checks and for hand-driving endpoints during
dispatcher debugging in Phase 2; (5) ~14KB core. Tradeoff vs plain
Hono: a bit more boilerplate per route (`createRoute({...})` instead
of `app.get(...)`), but the schema *is* the validator *is* the docs
*is* the client type — single source of truth.

OpenAPI usage notes:
- Use `OpenAPIHono` from `@hono/zod-openapi` (not the bare `Hono`).
- Each route defines `request` (params/query/body via zod) and
  `responses` (per-status zod schemas). Bodies fail fast with 400 on
  schema mismatch — except `/v1/logs` and `/v1/metrics`, which must
  always 200 per spec; for those, parse inside the handler with
  `safeParse` and silently increment `otel_drops_total` on failure.
- `app.doc('/api/openapi.json', { ... })` exposes the spec.
- Pull in `@scalar/hono-api-reference` for `/api/docs` (lighter and
  better-looking than swagger-ui).

**DB**: `bun:sqlite` (synchronous, WAL-capable). Raw SQL preserved
per spec's "no ORM" rule. Synchronous calls are fine here — queries
are sub-millisecond on indexed paths; we just avoid blocking the
loop with multi-second analytics queries (none in spec).

**Validation**: `zod` everywhere there's a request body or an OTLP
attribute parse. One schema per OTLP event shape; per-row try/catch
wraps `schema.safeParse` so a malformed event drops one row, not the
batch.

**Process spawn (Phase 2 dispatcher)**: `Bun.spawn({ stdin: 'pipe',
stdout: 'pipe', stderr: 'pipe' })`. Streaming JSON line parsing via
`for await (const line of proc.stdout)` reads cleaner than the
spec's Python reader-thread + queue.

**Tests**: `bun test` (Jest-compatible API). Same coverage targets
as the Python plan in §1e.

**Build**: UI stays Vite + React + Tailwind + TanStack Router (spec
unchanged). Server is run directly by Bun — no transpile step.

**Hooks (`session_state_hook.ts`)**: shebang `#!/usr/bin/env bun`.
Install wizard verifies `bun` is on PATH before offering to enable.

---

## 2. Phased roadmap

User asked for "1 (MVP-first phased plan) + create followup plans."
So this file plans **Phase 1** in detail. Phases 2–4 are enumerated
here as headers; each gets its own plan file when Phase 1 lands.

### Phase 1 — Foundation + read-only dashboard (this plan)

Data layer, ingest, observability API, dashboard shell, and the panels
that need only ingested data (no dispatcher, no HITL, no Telegram).
Shippable: user can install, OTEL streams in, sessions show up, all
observability panels work.

### Phase 2 — Mission Control & HITL (separate plan)

`dispatcher.py`, `heartbeat.py`, `task_tracker`, PID-file emergency
stop, `ops_tasks` / `ops_schedules` / `ops_decisions` / `ops_inbox`
endpoints, TaskBoard, TaskComposer, SchedulesCard, ScheduleComposer,
DecisionsCard, InboxCard, LiveSessionDetail follow-up box.

### Phase 3 — Telegram bridge (separate plan)

`setup_telegram.py`, `notifier.py`, `telegram_handler.py`,
`telegram_bot.py`, `dash_router.py`, `message_db.py`, systemd unit.

### Phase 4 — Polish & verification (separate plan)

Playwright e2e suite, screenshots in README, `cc doctor` final pass,
retention loops, documentation pages (ARCHITECTURE.md, HANDOVER.md).

---

## 3. Phase 1 detailed plan

### Scope

Build everything in spec sections "Data sources", "Database schema",
"Ingest layer", "API surface (System, Sessions, Observability, MCP,
Skills only)", and the **read-only panels** of the Command page +
Activity page + Skills page. Stub out (return 404 / empty) every
endpoint that requires the dispatcher or HITL.

### Files to create (relative to repo root)

```
package.json                       # bun-managed; deps: hono, zod, @hono/zod-openapi, @scalar/hono-api-reference
bun.lockb
tsconfig.json                      # shared base; ui/ extends with React JSX
.env.example
install.sh                         # Phase-1 subset: server only, no daemons
cc                                 # launcher shim (start/stop/restart/doctor/sync/logs)
src/                               # server-side TypeScript (run by Bun directly)
  index.ts                         # Hono app entry: registers routes, mounts ui/dist
  db.ts                            # bun:sqlite open + schema + migrations + execWrite()
  schema.ts                        # all CREATE TABLE IF NOT EXISTS + index DDL
  routes/
    health.ts                      # /api/health, /api/system/{health,state}
    sessions.ts                    # /api/sessions, /api/sessions/{id}/details, live/*
    observability.ts               # /api/usage/*, /api/sessions/outcomes, /api/tools/*
    mcp.ts                         # /api/mcp/*
    skills.ts                      # /api/skills/*
    firehose.ts                    # /api/firehose SSE
    otel.ts                        # /v1/logs, /v1/metrics
  lib/
    types.ts                       # AppType export for hc<AppType> client typing
    otlp.ts                        # zod schemas + per-row safeParse loop
    daybucket.ts                   # local-time DATE() helper
    sync_sessions.ts               # JSONL scrape with offset tracking (jsonl_offsets)
    sync_skills.ts                 # skills registry rebuild
    live_sessions.ts               # last-5-min detection
    mcp_analyzer.ts                # per-server / per-tool latency rollups
    retention.ts                   # nightly prune (off by default)
  scripts/                         # CLI entrypoints invoked by `cc` shim
    setup_otel.ts                  # interactive OTEL wizard
    doctor.ts                      # health check, no LLM
templates/systemd/
  com.commandcentre.dashboard.service.template
  # mission-control + telegram units land in Phase 2/3
ui/
  package.json, vite.config.ts, tsconfig.json, tailwind.config.ts, index.html
  src/
    main.tsx, app.css
    routes/{__root,index,activity,skills}.tsx
    components/
      layout/{AppShell,CommandPalette,Nav}.tsx
      ui/{Card,Button,Sheet,Badge,StatePill,Tooltip,CollapsibleSection}.tsx
      panels/<one file per panel listed below>
    hooks/useQueries.ts
    lib/api.ts                     # imports AppType from ../../src/lib/types
  tests/e2e/{routes,palette,theme}.spec.ts   # smoke only in Phase 1
tests/                              # bun test
  migrations.test.ts
  sync_sessions.test.ts
  mcp_analyzer.test.ts
  otlp_parse.test.ts
README.md                           # one page; expand in Phase 4
```

### Database (Phase 1 subset)

Tables: `sessions`, `token_usage`, `tool_calls`, `otel_events`,
`otel_metrics`, `mcp_stats`, `mcp_schemas`, `skills`, `system_state`,
`activities`, `live_session_state`, plus a small `jsonl_offsets(path
PRIMARY KEY, offset INT, mtime REAL)`. Skip dispatcher tables until
Phase 2 — but write the schema module so they can be added by simple
re-run of `db.init()` (idempotent `CREATE TABLE IF NOT EXISTS` is
already the spec's contract).

### API endpoints in scope for Phase 1

OTEL: `POST /v1/logs`, `POST /v1/metrics`.
System: `GET /api/health`, `GET /api/system/health`,
`GET /api/system/state`, `GET /api/firehose` (SSE, polls
`otel_events`).
Sessions: `GET /api/sessions`, `GET /api/sessions/{id}/details`,
`GET /api/sessions/live`, `GET /api/sessions/live/{sid}/state`,
`GET /api/sessions/live/{sid}/stream` (SSE),
`GET /api/summary`, `POST /api/sync`.
Observability: `GET /api/usage/tokens`, `/api/usage/cache`,
`/api/sessions/outcomes`, `/api/tools/latency`,
`/api/hooks/activity`, `/api/sessions/by-project`,
`/api/tools/agent-fanout`, `/api/tools/edit-decisions`,
`/api/activity/productivity`, `/api/system/pressure`,
`/api/attention` (subset: stuck loops + recent api errors only —
dispatcher staleness lands in Phase 2).
MCP: `GET /api/mcp`, `GET /api/mcp/{server}/tools`,
`POST /api/mcp/sync`, `POST /api/mcp/measure`.
Skills: `GET /api/skills`, `POST /api/skills/sync`,
`PATCH /api/skills/{name}/autonomy`.

Out of scope for Phase 1 (return 404 with explanatory body):
all `/api/tasks/*`, `/api/schedules/*`, `/api/decisions/*`,
`/api/inbox/*`, `/api/dispatcher/*`, `/api/system/emergency-*`,
`POST /api/sessions/live/{sid}/message`.

### Panels in scope for Phase 1

Command page: SystemHealthStrip, KpiRow, AttentionBar (subset),
Token usage, all 9 Observability panels (Cache, SessionOutcomes,
ToolLatency, HookActivity, ProjectBreakdown, AgentFanout,
EditAcceptance, Productivity, Pressure), LiveSessionsCard +
LiveSessionDetail drawer (read-only — follow-up box disabled with
hint text).
Activity page: HeatmapGrid, ChartsStrip, OtelPanel firehose,
TopSkills, UnifiedFailures, SessionsTable.
Skills page: MCPPanel (the centerpiece), SkillCostCard,
ContextHealthCard, SkillsRegistry.

Out of scope: TaskBoard, TaskComposer, SchedulesCard,
ScheduleComposer, DecisionsCard, InboxCard, EmergencyStopBanner.
Their CollapsibleSection wrappers render with an empty-state
"Coming in Phase 2" body so the UI structure exists.

### Critical implementation notes (resolved spec gaps applied)

- **Day bucketing**: every observability query uses
  `DATE(timestamp, 'localtime')`. Centralize in a helper.
- **`effective_tokens` definition**: `input + output + cache_create`.
  Documented in `db.py` and ARCHITECTURE.md (Phase 4).
- **Writes**: `db.execute_write()` wraps every mutation in
  `BEGIN IMMEDIATE` with `PRAGMA busy_timeout=5000`.
- **OTEL drops**: counter exposed in `/api/system/health` payload as
  `otel_drops_total` plus stderr WARN.
- **JSONL incremental parse**: `jsonl_offsets` table tracks
  `(path, offset, mtime)`. Sync loop seeks to last offset, reads to
  EOF, persists new offset.
- **Per-row try/except** on every OTEL row and every JSONL line.
- **MCP server identification priority** (per spec):
  OTEL `mcp_server_name` attribute → JSONL `mcp__<server>__<tool>`
  parsing fallback → legacy generic rows.

### Verification checklist

1. `./install.sh --no-launchd --no-telegram` runs clean on the
   empty repo and ends with the server reachable at
   `http://127.0.0.1:8765/api/health`.
2. `bun test` passes (migrations, jsonl-offset sync, mcp rollups,
   OTLP zod parsing).
3. `bun x playwright test --grep '@phase1'` passes (smoke specs).
4. `curl http://127.0.0.1:8765/api/openapi.json | jq '.paths | keys | length'`
   returns the expected route count for Phase 1; `/api/docs` renders.
5. With OTEL enabled in `~/.claude/settings.json` and Claude Code
   restarted: a fresh prompt produces rows in `otel_events` within
   30 s, visible on the dashboard.
6. `bun run src/lib/sync_sessions.ts --once` ingests at least one
   real JSONL session from `~/.claude/projects/`; dashboard renders
   it on `/activity`.
7. Manual check: open `/skills`, click an MCP server row → per-tool
   table animates in.
8. `cc doctor` exits 0 (Phase-1 subset: Bun version, settings keys,
   port reachable, OTEL-events recency, sessions count).

### Critical files to read before coding

- `docs/build-your-own-dashboard-prompt.md` — full spec; re-read the
  Database schema, API surface, and Panels sections before each
  module.
- A representative JSONL: pick the largest file under
  `~/.claude/projects/-home-daniel-Projects-ai-projects/` and
  manually `head -200` to confirm event shapes match the spec
  (`tool_use`, `tool_result`, `result`, `message.usage`).
- `~/.claude/settings.json` — current state, before `setup_otel.py`
  edits it.

---

## 4. Open questions for the user

These need a decision before Phase 1 implementation begins. They are
*not* blocking the plan itself — only the build.

1. Are the proposed defaults for the resolved-gap items (Section 1a)
   acceptable, or do you want to revise any of `effective_tokens`,
   the DECISION:/INBOX: grammar, or `consecutive_failures` semantics?
2. Retention policy default — keep forever (current spec, unbounded
   growth) or apply the 30/90-day defaults proposed in Section 1c #4?
3. Phase 1 Playwright scope — smoke only (3 specs: routes load,
   palette opens, theme persists), or do you want the schedule-
   composer spec from the original spec already wired (it'd be a
   no-op skipped test until Phase 2)?
