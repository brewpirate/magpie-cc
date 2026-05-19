import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { appendOtlpDebugDump } from '../lib/otlp_debug'

/**
 * Issue #171 — operator-toggled raw OTLP capture. Tests use the optional
 * `dataDir` override + a temp directory so the production data/ path is
 * never touched.
 */

let dataDir: string

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'otlp-debug-test-'))
  delete process.env.DEBUG_OTEL
})

afterEach(() => {
  delete process.env.DEBUG_OTEL
  rmSync(dataDir, { recursive: true, force: true })
})

describe('appendOtlpDebugDump (issue #171)', () => {
  test('writes one JSONL line per call when DEBUG_OTEL is set', () => {
    process.env.DEBUG_OTEL = '1'
    const body = { resourceLogs: [{ scopeLogs: [{ logRecords: [] }] }] }
    appendOtlpDebugDump({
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

  test('writes nothing when DEBUG_OTEL is unset', () => {
    appendOtlpDebugDump({
      kind: 'logs',
      body: { anything: 'goes' },
      dataDir,
    })
    expect(() => readdirSync(join(dataDir, 'otlp-debug'))).toThrow()
  })

  test('writes nothing for explicitly falsy DEBUG_OTEL values', () => {
    for (const value of ['0', 'false', 'FALSE']) {
      process.env.DEBUG_OTEL = value
      appendOtlpDebugDump({ kind: 'logs', body: { v: value }, dataDir })
    }
    expect(() => readdirSync(join(dataDir, 'otlp-debug'))).toThrow()
  })

  test('accepts truthy DEBUG_OTEL variants (1, true, yes)', () => {
    let calls = 0
    for (const value of ['1', 'true', 'yes', 'TRUE']) {
      process.env.DEBUG_OTEL = value
      appendOtlpDebugDump({
        kind: 'logs',
        body: { v: value },
        dataDir,
        now: new Date('2026-05-18T10:00:00.000Z'),
      })
      calls++
    }
    const lines = readFileSync(
      join(dataDir, 'otlp-debug', 'logs-2026-05-18.jsonl'),
      'utf-8',
    )
      .trim()
      .split('\n')
    expect(lines).toHaveLength(calls)
  })

  test('appends multiple batches to the same daily file', () => {
    process.env.DEBUG_OTEL = '1'
    const now = new Date('2026-05-18T10:00:00.000Z')
    appendOtlpDebugDump({ kind: 'logs', body: { batch: 1 }, dataDir, now })
    appendOtlpDebugDump({ kind: 'logs', body: { batch: 2 }, dataDir, now })
    appendOtlpDebugDump({ kind: 'logs', body: { batch: 3 }, dataDir, now })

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
    process.env.DEBUG_OTEL = '1'
    const now = new Date('2026-05-18T10:00:00.000Z')
    appendOtlpDebugDump({ kind: 'logs', body: { l: 1 }, dataDir, now })
    appendOtlpDebugDump({ kind: 'metrics', body: { m: 1 }, dataDir, now })

    const files = readdirSync(join(dataDir, 'otlp-debug')).sort()
    expect(files).toEqual([
      'logs-2026-05-18.jsonl',
      'metrics-2026-05-18.jsonl',
    ])
  })

  test('rotates by day — different `now` dates land in different files', () => {
    process.env.DEBUG_OTEL = '1'
    appendOtlpDebugDump({
      kind: 'logs',
      body: { day: 1 },
      dataDir,
      now: new Date('2026-05-18T23:59:59.000Z'),
    })
    appendOtlpDebugDump({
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
    process.env.DEBUG_OTEL = '1'
    const malformed = 'not even an object — a raw string'
    appendOtlpDebugDump({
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
