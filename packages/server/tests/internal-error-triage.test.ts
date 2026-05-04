import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'

import { newMemoryDb } from '../db'
import {
  formatTriageReportMarkdown,
  normalizeErrorStem,
  triageInternalErrors,
} from '../lib/internal-error-triage'

const MS_PER_DAY = 86_400_000

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

interface SeedOpts {
  eventName?: string
  sessionId?: string | null
  errorMessage?: string | null
  toolName?: string | null
  mcpServerName?: string | null
  mcpToolName?: string | null
  timestamp?: string
}

function seed(target: Database, opts: SeedOpts): void {
  target
    .prepare(
      `INSERT INTO otel_events
       (event_name, session_id, error_message, tool_name, mcp_server_name, mcp_tool_name, timestamp, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      opts.eventName ?? 'internal_error',
      opts.sessionId ?? null,
      opts.errorMessage ?? null,
      opts.toolName ?? null,
      opts.mcpServerName ?? null,
      opts.mcpToolName ?? null,
      opts.timestamp ?? '2026-05-01T12:00:00.000Z',
      '2026-05-01T12:00:00.000Z',
    )
}

describe('normalizeErrorStem', () => {
  test('strips UUIDs', () => {
    expect(
      normalizeErrorStem('tool 8f14e45f-ceea-467a-a4d3-3a4f9e2c1234 failed'),
    ).toBe('tool <UUID> failed')
  })

  test('strips hex addresses', () => {
    expect(normalizeErrorStem('seg fault at 0xdeadbeef')).toBe(
      'seg fault at <HEX>',
    )
  })

  test('strips ISO timestamps', () => {
    expect(normalizeErrorStem('expired at 2026-05-01T12:00:00.123Z')).toBe(
      'expired at <TS>',
    )
  })

  test('strips file paths', () => {
    expect(
      normalizeErrorStem('cannot open /home/user/foo/bar.ts: not found'),
    ).toBe('cannot open <PATH>: not found')
  })

  test('strips :line:col refs', () => {
    expect(normalizeErrorStem('error at file:42:7 in handler')).toBe(
      'error at file in handler',
    )
  })

  test('strips long digit runs but preserves short numbers', () => {
    expect(normalizeErrorStem('rate limit reset 1714567890 — 429')).toBe(
      'rate limit reset <N> — 429',
    )
  })

  test('two messages differing only by UUID collapse to the same stem', () => {
    const first = normalizeErrorStem(
      'job 8f14e45f-ceea-467a-a4d3-3a4f9e2c1234 timed out',
    )
    const second = normalizeErrorStem(
      'job 11111111-2222-3333-4444-555555555555 timed out',
    )
    expect(first).toBe(second)
  })

  test('genuinely different errors produce different stems', () => {
    expect(normalizeErrorStem('connection refused')).not.toBe(
      normalizeErrorStem('permission denied'),
    )
  })

  test('empty input returns empty string', () => {
    expect(normalizeErrorStem('')).toBe('')
  })

  test('truncates very long stems', () => {
    const long = 'x'.repeat(500)
    const stem = normalizeErrorStem(long)
    expect(stem.length).toBeLessThan(long.length)
    expect(stem.endsWith('…')).toBe(true)
  })
})

describe('triageInternalErrors', () => {
  test('returns empty report when no internal_error rows exist', () => {
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.totalErrors).toBe(0)
    expect(report.distinctStems).toBe(0)
    expect(report.stems).toHaveLength(0)
  })

  test('ignores non-internal_error events', () => {
    seed(db, { eventName: 'tool_result', errorMessage: 'should be ignored' })
    seed(db, { errorMessage: 'real error' })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.totalErrors).toBe(1)
    expect(report.stems[0]?.sampleMessage).toBe('real error')
  })

  test('ignores rows with NULL error_message', () => {
    seed(db, { errorMessage: null })
    seed(db, { errorMessage: 'visible' })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.totalErrors).toBe(1)
  })

  test('groups by stem and ranks by count', () => {
    for (let i = 0; i < 5; i++) {
      seed(db, {
        sessionId: `sess-${i}`,
        errorMessage: `tool ${crypto.randomUUID()} timed out`,
        toolName: 'Bash',
      })
    }
    for (let i = 0; i < 2; i++) {
      seed(db, {
        sessionId: `other-${i}`,
        errorMessage: 'permission denied',
        toolName: 'Read',
      })
    }
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.totalErrors).toBe(7)
    expect(report.distinctStems).toBe(2)
    expect(report.stems[0]?.stem).toBe('tool <UUID> timed out')
    expect(report.stems[0]?.count).toBe(5)
    expect(report.stems[0]?.uniqueSessions).toBe(5)
    expect(report.stems[0]?.topTools[0]).toEqual({ name: 'Bash', count: 5 })
    expect(report.stems[1]?.stem).toBe('permission denied')
    expect(report.stems[1]?.count).toBe(2)
  })

  test('caps results to topStems', () => {
    for (let i = 0; i < 4; i++) {
      seed(db, { errorMessage: `unique error ${String.fromCharCode(65 + i)}` })
    }
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 2 })
    expect(report.distinctStems).toBe(4)
    expect(report.stems).toHaveLength(2)
  })

  test('respects daysWindow cutoff', () => {
    const oldTimestamp = new Date(Date.now() - 60 * MS_PER_DAY).toISOString()
    const recentTimestamp = new Date(Date.now() - MS_PER_DAY).toISOString()
    seed(db, { errorMessage: 'old error', timestamp: oldTimestamp })
    seed(db, { errorMessage: 'recent error', timestamp: recentTimestamp })
    const report = triageInternalErrors({ db, daysWindow: 7, topStems: 5 })
    expect(report.totalErrors).toBe(1)
    expect(report.stems[0]?.sampleMessage).toBe('recent error')
  })

  test('aggregates mcp server distribution per stem', () => {
    seed(db, {
      errorMessage: 'mcp call failed',
      mcpServerName: 'github',
      toolName: 'mcp_tool',
    })
    seed(db, {
      errorMessage: 'mcp call failed',
      mcpServerName: 'github',
      toolName: 'mcp_tool',
    })
    seed(db, {
      errorMessage: 'mcp call failed',
      mcpServerName: 'slack',
      toolName: 'mcp_tool',
    })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.stems[0]?.topMcpServers).toEqual([
      { name: 'github', count: 2 },
      { name: 'slack', count: 1 },
    ])
  })

  test('tracks first and last seen timestamps per stem', () => {
    seed(db, {
      errorMessage: 'flapping',
      timestamp: '2026-04-01T00:00:00.000Z',
    })
    seed(db, {
      errorMessage: 'flapping',
      timestamp: '2026-05-01T00:00:00.000Z',
    })
    seed(db, {
      errorMessage: 'flapping',
      timestamp: '2026-04-15T00:00:00.000Z',
    })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.stems[0]?.firstSeen).toBe('2026-04-01T00:00:00.000Z')
    expect(report.stems[0]?.lastSeen).toBe('2026-05-01T00:00:00.000Z')
  })

  test('caps sample session ids at the configured limit', () => {
    for (let i = 0; i < 10; i++) {
      seed(db, { sessionId: `session-${i}`, errorMessage: 'repeated' })
    }
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.stems[0]?.sampleSessionIds.length).toBeLessThanOrEqual(3)
  })

  test('computes pct of total to one decimal place', () => {
    for (let i = 0; i < 3; i++) seed(db, { errorMessage: 'a' })
    for (let i = 0; i < 7; i++) seed(db, { errorMessage: 'b' })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    expect(report.stems[0]?.pctOfTotal).toBe(70)
    expect(report.stems[1]?.pctOfTotal).toBe(30)
  })
})

describe('formatTriageReportMarkdown', () => {
  test('renders an empty-friendly message when no stems', () => {
    seed(db, { eventName: 'tool_result', errorMessage: 'noise' })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    const markdown = formatTriageReportMarkdown(report)
    expect(markdown).toContain('No `internal_error` rows')
  })

  test('renders header counts and per-stem sections', () => {
    seed(db, { errorMessage: 'first error', toolName: 'Bash' })
    seed(db, { errorMessage: 'first error', toolName: 'Bash' })
    seed(db, { errorMessage: 'second error', toolName: 'Read' })
    const report = triageInternalErrors({ db, daysWindow: 0, topStems: 5 })
    const markdown = formatTriageReportMarkdown(report)
    expect(markdown).toContain('# internal_error triage — all time')
    expect(markdown).toContain('Total errors: 3')
    expect(markdown).toContain('Distinct stems: 2')
    expect(markdown).toContain('### 1. `first error` — 2 events')
    expect(markdown).toContain('Bash (2)')
  })

  test('uses the days-window label when daysWindow > 0', () => {
    seed(db, { errorMessage: 'recent', timestamp: new Date().toISOString() })
    const report = triageInternalErrors({ db, daysWindow: 30, topStems: 5 })
    const markdown = formatTriageReportMarkdown(report)
    expect(markdown).toContain('# internal_error triage — last 30 days')
  })
})
