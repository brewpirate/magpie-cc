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

const logger = createLogger('otel-route')

// OTLP payloads are complex/untyped — accept any JSON object
const OtlpBody = z.record(z.string(), z.unknown())
const OtlpResponse = z.object({ ok: z.boolean() })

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

export function otelRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(postLogs, (c) => {
    const body = c.req.valid('json')
    // Captures the raw body BEFORE validation/parsing (issue #171) so
    // malformed payloads are visible to operators when debugging.
    appendOtlpDebugDump({ kind: 'logs', body })
    if (readLogDebugEnabled(db)) {
      logger.debug({ payload: body }, 'OTLP raw payload received')
    }
    const result = insertLogBatch(db, body)
    persistIngest({ db, kind: 'logs', result })
    return c.json({ ok: true as const }, 200)
  })

  app.openapi(postMetrics, (c) => {
    const body = c.req.valid('json')
    appendOtlpDebugDump({ kind: 'metrics', body })
    if (readLogDebugEnabled(db)) {
      logger.debug({ payload: body }, 'OTLP raw payload received')
    }
    const result = insertMetricBatch(db, body)
    persistIngest({ db, kind: 'metrics', result })
    return c.json({ ok: true as const }, 200)
  })

  return app
}
