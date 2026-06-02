# Logging

## Format

All log output is **NDJSON** (newline-delimited JSON) written to stdout. Each line is a pino log record:

```json
{"level":30,"time":1746000000000,"module":"sync-sessions","sessions":12,"tokens":4,"toolCalls":7,"errors":0,"msg":"sync-sessions complete"}
```

| Field | Description |
|-------|-------------|
| `level` | Numeric pino level: 10=trace, 20=debug, 30=info, 40=warn, 50=error |
| `time` | Unix timestamp in milliseconds |
| `module` | Source module (see table below) |
| `msg` | Human-readable message |
| _other_ | Structured context fields specific to the event |

## Log Level

Set the `LOG_LEVEL` environment variable before starting the server:

```sh
LOG_LEVEL=debug bun run packages/server/index.ts
```

Default is `info`. Valid values: `trace`, `debug`, `info`, `warn`, `error`.

## Module Names

Filter log lines by `module` to narrow to a subsystem:

| Module | Source |
|--------|--------|
| `sync-sessions` | `lib/sync_sessions.ts` — session JSONL ingestion |
| `sync-subagents` | `lib/sync_subagents.ts` — subagent JSONL ingestion |
| `dispatcher` | `lib/dispatcher.ts` — task spawn / exit / emergency stop |
| `scheduler` | `lib/scheduler.ts` — cron schedule materialisation |
| `terminal` | `lib/terminal_ws.ts` — terminal PTY lifecycle |
| `otlp` | `lib/otlp.ts` — OTLP batch insert stats |
| `otel-route` | `routes/otel.ts` — raw OTLP payload debug capture (debug mode only) |
| `heartbeat` | `lib/heartbeat.ts` — decision and inbox message creation |
| `sessions` | `routes/sessions.ts` — live SSE stream connect/disconnect |
| `server` | `index.ts` — unhandled route errors, sync loop errors, retention counts |

## Debug Mode

Debug mode is controlled from the **Config → Logging** section of the dashboard.

When enabled:
- Log level is effectively `debug` for OTLP ingest handlers — every incoming `POST /v1/logs` and `POST /v1/metrics` payload is logged at `debug` level before insertion.
- Takes effect immediately — no restart required.
- Useful for diagnosing why OTLP records are being dropped.

Example debug line:
```json
{"level":20,"time":1746000000000,"module":"otel-route","payload":{...},"msg":"OTLP raw payload received"}
```

## Log File Path

A log file path can be configured in **Config → Logging**. When set, pino writes to that file on the next server restart. Stdout output continues regardless.

```sh
# Equivalent manual approach (no file path set):
bun run packages/server/index.ts 2>&1 | tee /var/log/magpie/server.log
```

## Filtering with jq

```sh
# All warn+ from dispatcher
bun run packages/server/index.ts | jq 'select(.module=="dispatcher" and .level>=40)'

# All OTLP drop warnings
bun run packages/server/index.ts | jq 'select(.module=="otlp" and .level>=40)'

# Sync completion summary
bun run packages/server/index.ts | jq 'select(.msg=="sync-sessions complete")'
```
