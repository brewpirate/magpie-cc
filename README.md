# Claude Code Command Centre

A local dashboard for Claude Code — session history, token usage, tool latency, and live task control.

## Requirements

- [Bun](https://bun.sh) ≥ 1.1
- Node/npx (for Playwright, optional)

## Install

```bash
git clone <repo> && cd command-center
bun install
./install.sh          # interactive wizard
./cc start
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765).

## Usage

```
./cc start            # start server (foreground)
./cc stop             # stop server
./cc restart          # restart
./cc sync             # re-scan JSONL session files
./cc doctor           # health check
./cc setup-otel       # configure OTEL in ~/.claude/settings.json
./cc logs             # tail server log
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

- **Command** — KPIs, live sessions, attention bar, task board, decisions, inbox, all observability panels
- **Activity** — heatmap, charts, OTEL firehose, sessions table
- **Skills & MCP** — MCP server latency, skills registry

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md).

## Tests

```bash
bun test                         # unit + integration (75 tests)
cd ui && npx playwright test     # e2e smoke (requires server running)
```
