import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import type { OpenAPIHono } from '@hono/zod-openapi'
import { execWrite } from 'zqlite'
import { newMemoryDb } from '../db'
import type { Dispatcher } from '../lib/dispatcher'
import { observabilityRouter } from '../routes/observability'
import { sessionsRouter } from '../routes/sessions'

const noopDispatcher: Dispatcher = {
  enqueue: () => {},
  emergencyStop: () => {},
  emergencyStopAll: () => {},
  injectMessage: () => true,
  runningCount: () => 0,
  queueDepth: () => 0,
  runningTaskIds: () => [],
}

let db: Database
let observabilityApp: OpenAPIHono
let sessionsApp: OpenAPIHono

beforeEach(() => {
  db = newMemoryDb()
  observabilityApp = observabilityRouter(db)
  sessionsApp = sessionsRouter(db, noopDispatcher)
})

function seedTokenUsage(date: string, cacheRead: number, input: number): void {
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO token_usage (date, model, source, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens)
       VALUES (?, 'claude-opus-4-7', 'ide', ?, 0, ?, 0)`,
    ).run(date, input, cacheRead)
  })
}

function seedToolCall(toolName: string, durationMs: number): void {
  const now = new Date().toISOString()
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
       VALUES ('session-1', ?, ?, ?, ?, NULL)`,
    ).run(`tool-${toolName}-${durationMs}`, toolName, now, durationMs)
  })
}

function seedSession(sessionId: string, errorCount = 0): void {
  const now = new Date().toISOString()
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO sessions (
         session_id, source, cwd, git_branch, model, started_at, ended_at,
         input_tokens, output_tokens, cache_read_tokens, cache_create_tokens,
         total_tokens, effective_tokens, cost_usd, duration_ms, error_count,
         rate_limit_hit, stop_reason, title, synced_at
       ) VALUES (?, 'ide', '/repo/test', NULL, 'claude-opus-4-7', ?, ?, 0, 0, 0, 0, 0, 1234, NULL, NULL, ?, 0, NULL, NULL, ?)`,
    ).run(sessionId, now, now, errorCount, now)
  })
}

describe('GET /usage/cache', () => {
  test('returns cache metrics with hit_rate, low_sample, billable_tokens, daily', async () => {
    const today = (db.prepare("SELECT DATE('now','localtime') AS d").get() as { d: string }).d
    seedTokenUsage(today, 9000, 1000)
    const res = await observabilityApp.fetch(
      new Request('http://localhost/usage/cache?range=today'),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      hit_rate: number
      low_sample: boolean
      billable_tokens: number
      daily: unknown[]
    }
    expect(body.billable_tokens).toBe(10_000)
    expect(body.hit_rate).toBeCloseTo(0.9, 5)
    expect(body.low_sample).toBe(false)
    expect(Array.isArray(body.daily)).toBe(true)
  })
})

describe('GET /usage/tokens', () => {
  test('returns totals + daily breakdown', async () => {
    const today = (db.prepare("SELECT DATE('now','localtime') AS d").get() as { d: string }).d
    seedTokenUsage(today, 30, 100)
    const res = await observabilityApp.fetch(
      new Request('http://localhost/usage/tokens?range=today'),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      totals: Record<string, number | null>
      daily: Array<{ input_tokens: number }>
    }
    expect(body.totals.input_tokens).toBe(100)
    expect(body.totals.cache_read_tokens).toBe(30)
    expect(body.daily).toHaveLength(1)
  })
})

describe('GET /tools/latency', () => {
  test('returns sorted tools list with percentile fields', async () => {
    seedToolCall('Read', 100)
    seedToolCall('Read', 200)
    const res = await observabilityApp.fetch(
      new Request('http://localhost/tools/latency?range=today'),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      tools: Array<{
        tool_name: string
        call_count: number
        p50_ms: number | null
        p95_ms: number | null
        max_ms: number | null
        error_rate: number
      }>
    }
    expect(body.tools).toHaveLength(1)
    expect(body.tools[0]?.tool_name).toBe('Read')
    expect(body.tools[0]?.call_count).toBe(2)
    expect(body.tools[0]?.max_ms).toBe(200)
  })
})

describe('GET /outcomes', () => {
  test('returns daily outcome buckets', async () => {
    seedSession('s1')
    seedSession('s2', 1)
    const res = await sessionsApp.fetch(
      new Request('http://localhost/outcomes?range=today'),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      daily: Array<{ ok: number; errored: number; total: number }>
    }
    expect(body.daily).toHaveLength(1)
    expect(body.daily[0]?.errored).toBe(1)
    expect(body.daily[0]?.ok).toBe(1)
    expect(body.daily[0]?.total).toBe(2)
  })
})
