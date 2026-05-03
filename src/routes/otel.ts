import type { Database } from 'bun:sqlite'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { insertLogBatch, insertMetricBatch } from '../lib/otlp'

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
      description: 'Always OK — per-row errors are silently counted',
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

export function otelRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(postLogs, (c) => {
    insertLogBatch(db, c.req.valid('json'))
    return c.json({ ok: true as const }, 200)
  })

  app.openapi(postMetrics, (c) => {
    insertMetricBatch(db, c.req.valid('json'))
    return c.json({ ok: true as const }, 200)
  })

  return app
}
