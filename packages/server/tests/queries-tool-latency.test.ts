import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import { execWrite } from 'zqlite'
import { newMemoryDb } from '../db'
import { getToolLatency } from '../lib/queries/tool-latency'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

interface SeedToolCall {
  toolName: string
  durationMs: number | null
  error?: string | null
  ts?: string
}

function seedToolCalls(rows: readonly SeedToolCall[]): void {
  const now = new Date().toISOString()
  execWrite(db, () => {
    rows.forEach((row, index) => {
      db.prepare(
        `INSERT INTO tool_calls (session_id, tool_use_id, tool_name, timestamp, duration_ms, error)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        'session-1',
        `tool-use-${index}`,
        row.toolName,
        row.ts ?? now,
        row.durationMs,
        row.error ?? null,
      )
    })
  })
}

describe('getToolLatency', () => {
  test('returns empty list when no tool calls in range', () => {
    const result = getToolLatency(db, 'today')
    expect(result.tools).toEqual([])
  })

  test('p50 == p95 == max when there is a single call', () => {
    seedToolCalls([{ toolName: 'Read', durationMs: 250 }])
    const result = getToolLatency(db, 'today')
    expect(result.tools).toHaveLength(1)
    const tool = result.tools[0]
    expect(tool?.tool_name).toBe('Read')
    expect(tool?.call_count).toBe(1)
    expect(tool?.p50_ms).toBe(250)
    expect(tool?.p95_ms).toBe(250)
    expect(tool?.max_ms).toBe(250)
    expect(tool?.error_rate).toBe(0)
  })

  test('error_rate counts non-null error rows', () => {
    seedToolCalls([
      { toolName: 'Bash', durationMs: 100 },
      { toolName: 'Bash', durationMs: 200 },
      { toolName: 'Bash', durationMs: 300, error: 'boom' },
      { toolName: 'Bash', durationMs: 400, error: 'kaboom' },
    ])
    const result = getToolLatency(db, 'today')
    const bash = result.tools.find((t) => t.tool_name === 'Bash')
    expect(bash?.call_count).toBe(4)
    expect(bash?.error_rate).toBeCloseTo(0.5, 5)
  })

  test('skips tool calls with null duration_ms', () => {
    seedToolCalls([
      { toolName: 'Edit', durationMs: null },
      { toolName: 'Edit', durationMs: 500 },
    ])
    const result = getToolLatency(db, 'today')
    const edit = result.tools.find((t) => t.tool_name === 'Edit')
    expect(edit?.call_count).toBe(1)
    expect(edit?.max_ms).toBe(500)
  })

  test('sorts results descending by p95', () => {
    seedToolCalls([
      { toolName: 'Fast', durationMs: 50 },
      { toolName: 'Fast', durationMs: 60 },
      { toolName: 'Slow', durationMs: 5000 },
      { toolName: 'Slow', durationMs: 6000 },
    ])
    const result = getToolLatency(db, 'today')
    expect(result.tools[0]?.tool_name).toBe('Slow')
    expect(result.tools[1]?.tool_name).toBe('Fast')
  })
})
