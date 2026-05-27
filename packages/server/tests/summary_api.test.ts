import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { SummarySchema } from '@helios/core'
import type { OpenAPIHono } from '@hono/zod-openapi'
import { execWrite } from 'zqlite'
import { newMemoryDb } from '../db'
import { summaryRouter } from '../routes/summary'

let db: Database
let app: OpenAPIHono

beforeEach(() => {
  // Point the JSONL source at an empty temp dir so POST /sync's synchronous
  // syncSessions(db) scans nothing and returns instantly instead of crawling
  // the operator's real ~/.claude/projects.
  process.env.CC_CLAUDE_PROJECTS = mkdtempSync(join(tmpdir(), 'summary-test-'))
  db = newMemoryDb()
  app = summaryRouter(db)
})

function get(path: string): Promise<Response> {
  return Promise.resolve(app.fetch(new Request(`http://localhost${path}`)))
}

describe('GET /summary', () => {
  test('returns 200 and parses SummarySchema (empty db → all zeros)', async () => {
    const res = await get('/summary')
    expect(res.status).toBe(200)
    const body = SummarySchema.parse(await res.json())
    expect(body.today_sessions).toBe(0)
    expect(body.week_tokens).toBe(0)
  })

  test('counts a session seeded for today', async () => {
    const now = new Date().toISOString()
    execWrite(db, () => {
      db.prepare(
        `INSERT INTO sessions (session_id, source, started_at, total_tokens, error_count, synced_at)
         VALUES ('s1', 'ide', ?, 1000, 0, ?)`,
      ).run(now, now)
    })
    const res = await get('/summary')
    const body = SummarySchema.parse(await res.json())
    expect(body.today_sessions).toBe(1)
    expect(body.today_tokens).toBe(1000)
  })
})

describe('POST /sync', () => {
  test('returns 200 with {started: true}', async () => {
    const res = await app.fetch(
      new Request('http://localhost/sync', { method: 'POST' }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { started: boolean }
    expect(body.started).toBe(true)
  })
})
