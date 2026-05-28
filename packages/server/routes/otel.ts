import type { Database } from 'bun:sqlite'
import { createLogger } from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { readLogDebugEnabled } from '../lib/logging-config'
import {
  type InsertBatchResult,
  insertLogBatch,
  insertMetricBatch,
  recordLastOtlpIngest,
} from '../lib/otlp'
import { appendOtlpDebugDump } from '../lib/otlp_debug'

/** Module logger for OTLP ingest diagnostics (raw-payload debug dumps). */
const logger = createLogger('otel-route')

/**
 * Request-body schema for both OTLP endpoints. OTLP payloads are deeply
 * nested and version-dependent, so we accept any JSON object here and let
 * `lib/otlp.ts` do the real parsing — validating the full OTLP shape at the
 * route boundary would reject batches the downstream parser can still salvage.
 */
const OtlpBody = z.record(z.string(), z.unknown())

/** Response body shared by both OTLP endpoints — a bare `{ ok: true }` ack. */
const OtlpResponse = z.object({ ok: z.boolean() })

/**
 * POST /logs — OTLP log-record ingest endpoint that Claude Code's exporter
 * POSTs to. Always returns 200 even when individual rows are dropped; per-row
 * drop reasons are persisted to `system_state.last_otlp_ingest` rather than
 * surfaced as an error status, so the exporter never sees a failure response.
 */
const postLogs = createRoute({
  method: 'post',
  path: '/logs',
  tags: ['OTEL'],
  summary: 'Ingest OTLP log records (always 200)',
  request: {
    body: {
      content: { 'application/json': { schema: OtlpBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OtlpResponse } },
      description:
        'Always OK — per-row drop reasons are persisted to system_state.last_otlp_ingest',
    },
  },
})

/**
 * POST /metrics — OTLP metric-data-point ingest endpoint that Claude Code's
 * exporter POSTs to. Always returns 200; drops are recorded out-of-band so a
 * malformed batch never makes the exporter retry or back off.
 */
const postMetrics = createRoute({
  method: 'post',
  path: '/metrics',
  tags: ['OTEL'],
  summary: 'Ingest OTLP metric data points (always 200)',
  request: {
    body: {
      content: { 'application/json': { schema: OtlpBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OtlpResponse } },
      description: 'Always OK',
    },
  },
})

/**
 * Records the outcome of an OTLP batch insert (count inserted, drop reasons)
 * to `system_state.last_otlp_ingest` so the dashboard can surface ingest
 * health and per-row drop reasons even though the endpoints always return 200.
 */
function persistIngest(opts: {
  db: Database
  kind: 'logs' | 'metrics'
  result: InsertBatchResult
}): void {
  const { db, kind, result } = opts
  recordLastOtlpIngest(db, {
    at: new Date().toISOString(),
    kind,
    inserted: result.inserted,
    dropped_count: result.dropped.length,
    drop_reasons: result.dropped,
  })
}

/**
 * OTLP ingest router mounted under `/v1/*` (outside the `/api` namespace
 * because Claude Code's exporter POSTs there directly). Persists log + metric
 * batches into the database via `lib/otlp.ts`.
 */
export function otelRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(postLogs, (context) => {
    const body = context.req.valid('json')
    // The Debug-mode toggle (system_state.log_debug_enabled, surfaced in
    // /config) governs two operator-visible behaviours: (1) pino logs the
    // raw payload at debug level, (2) the parsed body is appended to a
    // daily JSONL under data/otlp-debug/. The file capture happens BEFORE
    // validation so malformed payloads are visible to operators too.
    appendOtlpDebugDump({ db, kind: 'logs', body })
    if (readLogDebugEnabled(db)) {
      logger.debug({ payload: body }, 'OTLP raw payload received')
    }
    const result = insertLogBatch(db, body)
    persistIngest({ db, kind: 'logs', result })
    return context.json({ ok: true as const }, 200)
  })

  app.openapi(postMetrics, (context) => {
    const body = context.req.valid('json')
    appendOtlpDebugDump({ db, kind: 'metrics', body })
    if (readLogDebugEnabled(db)) {
      logger.debug({ payload: body }, 'OTLP raw payload received')
    }
    const result = insertMetricBatch(db, body)
    persistIngest({ db, kind: 'metrics', result })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
