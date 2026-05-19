import type { Database } from 'bun:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { newMemoryDb } from '../db'
import { LOG_DEBUG_ENABLED_KEY } from '../lib/logging-config'
import { appendOtlpDebugDump } from '../lib/otlp_debug'
import { writeSystemStateValue } from '../lib/system-state'

/**
 * Issue #171 — operator-toggled raw OTLP capture. The toggle is the same
 * `system_state.log_debug_enabled` row that controls the pino raw-payload
 * logger (surfaced in /config as "Debug mode"). Tests use the optional
 * `dataDir` override + a temp directory so the production data/ path is
 * never touched.
 */

let dataDir: string
let db: Database

function setDebugEnabled(value: boolean): void {
  writeSystemStateValue(db, LOG_DEBUG_ENABLED_KEY, value ? 'true' : 'false')
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'otlp-debug-test-'))
  db = newMemoryDb()
})

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true })
})

describe('appendOtlpDebugDump (issue #171)', () => {
  test('writes one JSONL line per call when Debug mode is enabled', () => {
    setDebugEnabled(true)
    const body = { resourceLogs: [{ scopeLogs: [{ logRecords: [] }] }] }
    appendOtlpDebugDump({
      db,
      kind: 'logs',
      body,
      dataDir,
      now: new Date('2026-05-18T10:00:00.000Z'),
    })

    const debugDir = join(dataDir, 'otlp-debug')
    const files = readdirSync(debugDir)
    expect(files).toEqual(['logs-2026-05-18.jsonl'])

    const content = readFileSync(join(debugDir, files[0] ?? ''), 'utf-8')
    const lines = content.trim().split('\n')
    expect(lines).toHaveLength(1)
    const parsed = JSON.parse(lines[0] ?? '') as {
      ts: string
      body: typeof body
    }
    expect(parsed.ts).toBe('2026-05-18T10:00:00.000Z')
    expect(parsed.body).toEqual(body)
  })

  test('writes nothing when Debug mode is off (default)', () => {
    // No setDebugEnabled call — flag defaults to absent (treated as false).
    appendOtlpDebugDump({
      db,
      kind: 'logs',
      body: { anything: 'goes' },
      dataDir,
    })
    expect(() => readdirSync(join(dataDir, 'otlp-debug'))).toThrow()
  })

  test('writes nothing when Debug mode was set then disabled (UI off → no file)', () => {
    setDebugEnabled(true)
    setDebugEnabled(false)
    appendOtlpDebugDump({
      db,
      kind: 'logs',
      body: { anything: 'goes' },
      dataDir,
    })
    expect(() => readdirSync(join(dataDir, 'otlp-debug'))).toThrow()
  })

  test('takes effect immediately mid-session (toggle on then off then on)', () => {
    // Mirrors the UI's "takes effect immediately — no restart required"
    // contract. Reads the flag per-call so any of the three POSTs below
    // can land in either state.
    const now = new Date('2026-05-18T10:00:00.000Z')
    setDebugEnabled(true)
    appendOtlpDebugDump({ db, kind: 'logs', body: { call: 1 }, dataDir, now })
    setDebugEnabled(false)
    appendOtlpDebugDump({ db, kind: 'logs', body: { call: 2 }, dataDir, now })
    setDebugEnabled(true)
    appendOtlpDebugDump({ db, kind: 'logs', body: { call: 3 }, dataDir, now })

    const lines = readFileSync(
      join(dataDir, 'otlp-debug', 'logs-2026-05-18.jsonl'),
      'utf-8',
    )
      .trim()
      .split('\n')
    const callIds = lines.map(
      (l) => (JSON.parse(l) as { body: { call: number } }).body.call,
    )
    expect(callIds).toEqual([1, 3])
  })

  test('appends multiple batches to the same daily file', () => {
    setDebugEnabled(true)
    const now = new Date('2026-05-18T10:00:00.000Z')
    appendOtlpDebugDump({ db, kind: 'logs', body: { batch: 1 }, dataDir, now })
    appendOtlpDebugDump({ db, kind: 'logs', body: { batch: 2 }, dataDir, now })
    appendOtlpDebugDump({ db, kind: 'logs', body: { batch: 3 }, dataDir, now })

    const content = readFileSync(
      join(dataDir, 'otlp-debug', 'logs-2026-05-18.jsonl'),
      'utf-8',
    )
    const batches = content
      .trim()
      .split('\n')
      .map(
        (line) =>
          (JSON.parse(line) as { body: { batch: number } }).body.batch,
      )
    expect(batches).toEqual([1, 2, 3])
  })

  test('separates logs and metrics into different filenames', () => {
    setDebugEnabled(true)
    const now = new Date('2026-05-18T10:00:00.000Z')
    appendOtlpDebugDump({ db, kind: 'logs', body: { l: 1 }, dataDir, now })
    appendOtlpDebugDump({ db, kind: 'metrics', body: { m: 1 }, dataDir, now })

    const files = readdirSync(join(dataDir, 'otlp-debug')).sort()
    expect(files).toEqual([
      'logs-2026-05-18.jsonl',
      'metrics-2026-05-18.jsonl',
    ])
  })

  test('rotates by day — different `now` dates land in different files', () => {
    setDebugEnabled(true)
    appendOtlpDebugDump({
      db,
      kind: 'logs',
      body: { day: 1 },
      dataDir,
      now: new Date('2026-05-18T23:59:59.000Z'),
    })
    appendOtlpDebugDump({
      db,
      kind: 'logs',
      body: { day: 2 },
      dataDir,
      now: new Date('2026-05-19T00:00:01.000Z'),
    })

    const files = readdirSync(join(dataDir, 'otlp-debug')).sort()
    expect(files).toEqual([
      'logs-2026-05-18.jsonl',
      'logs-2026-05-19.jsonl',
    ])
  })

  test('captures malformed bodies untouched (operator can inspect what arrived)', () => {
    setDebugEnabled(true)
    const malformed = 'not even an object — a raw string'
    appendOtlpDebugDump({
      db,
      kind: 'logs',
      body: malformed,
      dataDir,
      now: new Date('2026-05-18T10:00:00.000Z'),
    })

    const content = readFileSync(
      join(dataDir, 'otlp-debug', 'logs-2026-05-18.jsonl'),
      'utf-8',
    )
    const parsed = JSON.parse(content.trim()) as { body: unknown }
    expect(parsed.body).toBe(malformed)
  })
})
