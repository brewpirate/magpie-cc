# Claude Code Command Centre

A local dashboard for Claude Code — session history, token usage, tool latency, and live task control.

## Requirements

- [Bun](https://bun.sh) ≥ 1.3

## Install

```bash
git clone <repo> && cd command-center
./install.sh
```

`install.sh` installs server and UI dependencies, builds the UI, and symlinks `cc` to `~/.local/bin/cc`. Optionally sets up a systemd service and OTEL.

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
cc build        Rebuild the UI (ui/dist/)
```

## Development

```bash
git config core.hooksPath .githooks

# Terminal 1 — API server with hot reload (port 8765)
bun run dev

# Terminal 2 — UI dev server with live reload (port 5173, proxies /api and /v1 to 8765)
bun run dashboard:dev
```

Open [http://localhost:5173](http://localhost:5173).

First-time dev setup (if you didn't run `install.sh`):

```bash
bun install
cd ui && bun install && cd ..
```

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8765` | HTTP listen port |
| `DB_PATH` | `~/.claude/command-centre.db` | SQLite database path |
| `CC_DIR` | `~/.claude` | Claude config directory |
| `CC_RETENTION_OTEL_DAYS` | `0` (off) | Delete otel_events older than N days |
| `CC_RETENTION_TOOL_CALLS_DAYS` | `0` (off) | Delete tool_calls older than N days |

## Pages

| Route | Description |
|---|---|
| `/` | Command — KPIs, live sessions, attention bar, task board, decisions, inbox |
| `/activity` | Activity — heatmap, charts, OTEL firehose, sessions table |
| `/sessions` | Sessions — session list and per-session detail |
| `/tokens` | Tokens — token usage breakdown by model and project |
| `/skills` | Skills & MCP — MCP server latency, skills registry |
| `/field-notes` | Field Notes — quick-capture notes linked to sessions |
| `/terminal` | Terminal — PTY terminal with session attachment |
| `/settings` | Settings — TOTP, theme, and server configuration |

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md).

## Tests

```bash
bun test                    # 190 tests across 14 files
cd ui && bun run test:e2e   # e2e smoke (requires server running)
```
