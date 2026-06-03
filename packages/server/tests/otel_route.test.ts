import type { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, test } from 'bun:test'
import type { OpenAPIHono } from '@hono/zod-openapi'
import { newMemoryDb } from '../db'
import {
  type LastOtlpIngest,
  LastOtlpIngestSchema,
  readLastOtlpIngest,
} from '../lib/otlp'
import { healthRouter } from '../routes/health'
import { otelRouter } from '../routes/otel'

let db: Database
let otelApp: OpenAPIHono
let healthApp: OpenAPIHono

beforeEach(() => {
  db = newMemoryDb()
  otelApp = otelRouter(db)
  healthApp = healthRouter(db)
})

const validLogPayload = {
  resourceLogs: [
    {
      scopeLogs: [
        {
          logRecords: [
            {
              timeUnixNano: '1700000000000000000',
              attributes: [
                { key: 'event.name', value: { stringValue: 'tool_result' } },
                { key: 'tool.name', value: { stringValue: 'Read' } },
              ],
            },
          ],
        },
      ],
    },
  ],
}

async function postLogs(payload: unknown): Promise<Response> {
  return otelApp.fetch(
    new Request('http://localhost/logs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  )
}

// GET /system/sync-status off the current healthApp, assert the 200, and return
// the parsed { sync, otlp } body. Replaces the fetch + status + cast block the
// sync-status tests repeat.
async function fetchSyncStatus(): Promise<{
  sync: unknown
  otlp: LastOtlpIngest | null
}> {
  const response = await healthApp.fetch(
    new Request('http://localhost/system/sync-status', { method: 'GET' }),
  )
  expect(response.status).toBe(200)
  return (await response.json()) as { sync: unknown; otlp: LastOtlpIngest | null }
}

// GET /system/health off the current healthApp, assert the 200, and return the
// parsed { otel_drops_total } body. Replaces the fetch + status + cast block
// the health-drops tests repeat.
async function fetchHealth(): Promise<{ otel_drops_total: number }> {
  const response = await healthApp.fetch(
    new Request('http://localhost/system/health', { method: 'GET' }),
  )
  expect(response.status).toBe(200)
  return (await response.json()) as { otel_drops_total: number }
}

describe('POST /logs persistence', () => {
  test('valid batch inserts row and persists last_otlp_ingest', async () => {
    const response = await postLogs(validLogPayload)
    expect(response.status).toBe(200)

    const eventCount = db
      .prepare('SELECT COUNT(*) AS count FROM otel_events')
      .get() as { count: number }
    expect(eventCount.count).toBe(1)

    const ingest = readLastOtlpIngest(db)
    expect(ingest).not.toBeNull()
    expect(ingest?.kind).toBe('logs')
    expect(ingest?.inserted).toBe(1)
    expect(ingest?.dropped_count).toBe(0)
    expect(ingest?.drop_reasons).toEqual([])
  })

  test('schema-mismatched batch persists drop_reason in last_otlp_ingest', async () => {
    // Hono body validation accepts any object via z.record(); inner OTLP
    // shape mismatch (resourceLogs not an array) is what triggers the drop.
    const response = await postLogs({ resourceLogs: 'not-an-array' })
    expect(response.status).toBe(200)

    const ingest = readLastOtlpIngest(db)
    expect(ingest).not.toBeNull()
    expect(ingest?.inserted).toBe(0)
    expect(ingest?.dropped_count).toBe(1)
    expect(ingest?.drop_reasons[0]?.kind).toBe('schema_mismatch')
    if (ingest?.drop_reasons[0]?.kind === 'schema_mismatch') {
      expect(typeof ingest.drop_reasons[0].error).toBe('string')
    }
  })

  test('persisted blob round-trips through LastOtlpIngestSchema', async () => {
    await postLogs(validLogPayload)
    const row = db
      .prepare(`SELECT value FROM system_state WHERE key='last_otlp_ingest'`)
      .get() as { value: string }
    expect(LastOtlpIngestSchema.safeParse(JSON.parse(row.value)).success).toBe(
      true,
    )
  })
})

describe('GET /system/sync-status surfaces OTLP ingest', () => {
  test('returns combined { sync, otlp } with otlp populated after ingest', async () => {
    await postLogs(validLogPayload)

    const body = await fetchSyncStatus()
    expect(body.sync).toBeNull()
    expect(body.otlp).not.toBeNull()
    expect(body.otlp?.inserted).toBe(1)
    expect(body.otlp?.dropped_count).toBe(0)
  })

  test('returns null otlp when no ingest has happened', async () => {
    const body = await fetchSyncStatus()
    expect(body.sync).toBeNull()
    expect(body.otlp).toBeNull()
  })
})

describe('GET /system/health surfaces last-batch drops', () => {
  test('otel_drops_total reflects most recent batch dropped_count', async () => {
    await postLogs({ resourceLogs: 'not-an-array' })
    const body = await fetchHealth()
    expect(body.otel_drops_total).toBe(1)
  })

  test('otel_drops_total is 0 when no ingest has happened', async () => {
    const body = await fetchHealth()
    expect(body.otel_drops_total).toBe(0)
  })
})
