# Magpie

A local command center for Claude Code — session history, token and cost
accounting, tool and MCP latency, live task dispatch, triage, field notes,
and a built-in terminal.

Magpie watches your `~/.claude` directory (JSONL session files, OTEL exporter
output, and hook activity), ingests it into a local SQLite database, and serves
a React dashboard over a Bun HTTP server.

## Requirements

- [Bun](https://bun.sh) ≥ 1.3

## Install

```bash
git clone https://github.com/brewpirate/magpie-cc.git && cd magpie-cc
./install.sh
```

`install.sh` installs workspace dependencies, builds the dashboard, and
symlinks `cc` to `~/.local/bin/cc`. It optionally sets up a systemd user
service and configures OTEL in `~/.claude/settings.json`.

```bash
cc start
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765).

## Usage

```
cc start        Start the dashboard server in the background
cc stop         Stop the server
cc restart      Restart the server
cc status       Show running status and PID
cc logs         Tail the server log
cc sync         Trigger a manual session sync
cc doctor       Run health checks
cc setup-otel   Interactive OTEL configuration wizard
cc build        Rebuild the dashboard (packages/dashboard/dist/)
```

## Development

This is a Bun monorepo with four packages: `@magpie/core` (shared Zod schemas,
logger, runtime facade), `packages/server/` (Hono API + SQLite),
`packages/dashboard/` (React 19 + TanStack Router/Query + Tailwind v4), and
`packages/zqlite/` (schema-first SQLite layer).

```bash
git config core.hooksPath .githooks

# API server with hot reload (port 8765) and dashboard dev server with live
# reload (port 5173, proxies /api and /v1 to 8765), both in one terminal
bun run dev

# Or only the dashboard dev server (needs an API server already on 8765)
bun run dashboard:dev
```

Open [http://localhost:5173](http://localhost:5173).

First-time dev setup (if you didn't run `install.sh`) — Bun workspaces install
every package in one pass from the repo root:

```bash
bun install
```

## Environment variables

The server reads its configuration through `packages/server/config.ts`. The
most commonly set variables:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8765` | HTTP listen port |
| `HOST` | `127.0.0.1` | HTTP bind host |
| `CC_DB_PATH` | `./data/command-centre.db` | SQLite database path |
| `CC_DIR` | `~/.claude` | Claude Code config directory |
| `CC_SYNC_INTERVAL` | `120` | Session sync interval, in seconds |
| `CC_MAX_CONCURRENT` | `3` | Dispatcher concurrency cap |
| `CC_RETENTION_OTEL_DAYS` | `0` (off) | Delete `otel_events` older than N days |
| `CC_RETENTION_TOOL_CALLS_DAYS` | `0` (off) | Delete `tool_calls` older than N days |

See `packages/server/config.ts` for the full list (account-switching paths,
field-notes directory, terminal shell, API key, etc.).

## Pages

| Route | Description |
|---|---|
| `/` | Main — KPIs, live sessions, attention bar, task board, decisions, inbox |
| `/tasks` | Tasks — dispatch and monitor Claude CLI tasks and schedules |
| `/tokens` | Tokens — token and cost breakdown by model and project |
| `/activity` | Activity — heatmap, charts, OTEL firehose, sessions table |
| `/sessions` | Sessions — session list and per-session detail |
| `/triage` | Triage — incoming issues moved through a triage state machine |
| `/field-notes` | Field Notes — quick-capture notes linked to sessions |
| `/projects` | Projects — per-project rollups and detail |
| `/skills` | Skills & MCP — MCP server latency and the skills registry |
| `/terminal` | Terminal — PTY terminal with session attachment |
| `/cc-settings` | Claude Settings — view and edit Claude Code settings |
| `/config` | Config — server configuration and TOTP |
| `/pages` | Pages — user-defined dashboard pages |
| `/tags` | Tags — session tags and tag-filtered views |

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md).

## Tests

```bash
bun test            # unit + integration suite across all packages
bun run test:e2e    # Playwright e2e (requires a running server)
```
