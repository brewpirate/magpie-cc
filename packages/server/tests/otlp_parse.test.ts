import type { Database } from 'bun:sqlite'
import { beforeEach, describe, expect, test } from 'bun:test'
import { newMemoryDb } from '../db'
import {
  extractBodyText,
  flattenAttributes,
  insertLogBatch,
  insertMetricBatch,
  type OtlpAttribute,
  parseMcpToolName,
} from '../lib/otlp'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

const stringAttr = (key: string, value: string): OtlpAttribute => ({
  key,
  value: { stringValue: value },
})
const intAttr = (key: string, value: number): OtlpAttribute => ({
  key,
  value: { intValue: value },
})
const boolAttr = (key: string, value: boolean): OtlpAttribute => ({
  key,
  value: { boolValue: value },
})
const doubleAttr = (key: string, value: number): OtlpAttribute => ({
  key,
  value: { doubleValue: value },
})

const makeAttr = (key: string, value: string | number | boolean) => ({
  key,
  value:
    typeof value === 'string'
      ? { stringValue: value }
      : typeof value === 'boolean'
        ? { boolValue: value }
        : { intValue: value },
})

const makeLogPayload = (attrs: Array<{ key: string; value: unknown }>) => ({
  resourceLogs: [
    {
      scopeLogs: [
        {
          logRecords: [
            {
              timeUnixNano: '1700000000000000000',
              attributes: attrs,
            },
          ],
        },
      ],
    },
  ],
})

// Ingest a log payload, assert exactly one row was inserted, and read back the
// resulting otel_events row's mcp_server_name / mcp_tool_name columns. Replaces
// the `insertLogBatch + expect(inserted).toBe(1) + SELECT mcp_* row` block the
// MCP-name extraction tests repeat.
function insertAndReadMcpRow(
  db: Database,
  payload: unknown,
): Record<string, string> {
  const result = insertLogBatch(db, payload)
  expect(result.inserted).toBe(1)
  return db
    .prepare('SELECT mcp_server_name, mcp_tool_name FROM otel_events')
    .get() as Record<string, string>
}

describe('flattenAttributes', () => {
  test('extracts stringValue', () => {
    const flat = flattenAttributes([stringAttr('event.name', 'tool_result')])
    expect(flat['event.name']).toBe('tool_result')
  })

  test('extracts intValue (number form)', () => {
    const flat = flattenAttributes([intAttr('input_tokens', 42)])
    expect(flat.input_tokens).toBe(42)
  })

  test('extracts intValue (string form)', () => {
    const flat = flattenAttributes([
      { key: 'input_tokens', value: { intValue: '42' } },
    ])
    expect(flat.input_tokens).toBe(42)
  })

  test('extracts boolValue', () => {
    const flat = flattenAttributes([boolAttr('tool.success', true)])
    expect(flat['tool.success']).toBe(true)
  })

  test('extracts doubleValue', () => {
    const flat = flattenAttributes([doubleAttr('cost_usd', 0.0125)])
    expect(flat.cost_usd).toBe(0.0125)
  })

  test('returns empty object for empty input', () => {
    expect(flattenAttributes([])).toEqual({})
  })

  test('preserves stringValue priority over other present keys', () => {
    // OTLP AnyValue is a discriminated union — multiple keys is malformed
    // but defensive code should still pick the most specific (string).
    const flat = flattenAttributes([
      { key: 'mixed', value: { stringValue: 'win', intValue: 99 } },
    ])
    expect(flat.mixed).toBe('win')
  })
})

describe('extractBodyText', () => {
  test('null body returns null', () => {
    expect(extractBodyText(null)).toBeNull()
    expect(extractBodyText(undefined)).toBeNull()
  })

  test('plain string body returns the string', () => {
    expect(extractBodyText('hello')).toBe('hello')
  })

  test('empty string body returns null', () => {
    expect(extractBodyText('')).toBeNull()
  })

  test('{stringValue} body returns the string', () => {
    expect(extractBodyText({ stringValue: 'message' })).toBe('message')
  })

  test('{stringValue: ""} body returns null', () => {
    expect(extractBodyText({ stringValue: '' })).toBeNull()
  })

  test('{kvlistValue} body returns JSON-stringified value', () => {
    const body = { kvlistValue: { values: [{ key: 'a', value: { stringValue: 'b' } }] } }
    const out = extractBodyText(body)
    expect(out).toBe(JSON.stringify(body.kvlistValue))
  })

  test('{arrayValue} body returns JSON-stringified value', () => {
    const body = { arrayValue: { values: [{ stringValue: 'a' }] } }
    expect(extractBodyText(body)).toBe(JSON.stringify(body.arrayValue))
  })

  test('object with neither stringValue nor kvlist/array returns null', () => {
    expect(extractBodyText({ unknownKey: 'foo' })).toBeNull()
  })

  test('non-object non-string returns null', () => {
    expect(extractBodyText(42)).toBeNull()
    expect(extractBodyText(true)).toBeNull()
  })
})

describe('parseMcpToolName', () => {
  test('source 1: tool_parameters JSON when tool.name = mcp_tool', () => {
    const params = JSON.stringify({
      mcp_server_name: 'notion',
      mcp_tool_name: 'search',
    })
    const result = parseMcpToolName({
      'tool.name': 'mcp_tool',
      tool_parameters: params,
    })
    expect(result).toEqual({ server: 'notion', tool: 'search' })
  })

  test('source 2: direct mcp_server_name / mcp_tool_name attributes', () => {
    const result = parseMcpToolName({
      'tool.name': 'mcp_tool',
      mcp_server_name: 'github',
      mcp_tool_name: 'list_repos',
    })
    expect(result).toEqual({ server: 'github', tool: 'list_repos' })
  })

  test('source 3: parses mcp__server__tool from tool_name', () => {
    const result = parseMcpToolName({ tool_name: 'mcp__github__list_repos' })
    expect(result).toEqual({ server: 'github', tool: 'list_repos' })
  })

  test('source 3 handles multi-segment tool names', () => {
    const result = parseMcpToolName({
      tool_name: 'mcp__server__tool__with__underscores',
    })
    expect(result).toEqual({
      server: 'server',
      tool: 'tool__with__underscores',
    })
  })

  test('returns null when all sources fail', () => {
    expect(parseMcpToolName({ tool_name: 'Read' })).toBeNull()
    expect(parseMcpToolName({})).toBeNull()
  })

  test('returns null when tool_name is mcp_tool but no params or attrs present', () => {
    // toolName === 'mcp_tool' enters source 1 but produces empty server,
    // does not start with 'mcp__' so source 3 is skipped.
    expect(parseMcpToolName({ 'tool.name': 'mcp_tool' })).toBeNull()
  })

  test('falls back to source 3 when source 1 JSON is malformed', () => {
    const result = parseMcpToolName({
      'tool.name': 'mcp__github__list_repos',
      tool_parameters: '{not valid json',
    })
    expect(result).toEqual({ server: 'github', tool: 'list_repos' })
  })
})

describe('insertLogBatch', () => {
  test('returns inserted count and empty dropped on success', () => {
    const payload = makeLogPayload([
      makeAttr('event.name', 'tool_result'),
      makeAttr('session_id', 'abc-123'),
      makeAttr('tool.name', 'Read'),
      makeAttr('tool.duration_ms', 250),
      makeAttr('tool.success', true),
    ])
    const result = insertLogBatch(db, payload)
    expect(result.inserted).toBe(1)
    expect(result.dropped).toEqual([])
    const rows = db.prepare('SELECT * FROM otel_events').all() as Array<
      Record<string, unknown>
    >
    expect(rows).toHaveLength(1)
    expect(rows[0]?.event_name).toBe('tool_result')
    expect(rows[0]?.tool_name).toBe('Read')
  })

  test('extracts mcp_server_name and mcp_tool_name from tool_parameters JSON', () => {
    const params = JSON.stringify({
      mcp_server_name: 'notion',
      mcp_tool_name: 'search',
    })
    const payload = makeLogPayload([
      makeAttr('event.name', 'tool_result'),
      makeAttr('tool.name', 'mcp_tool'),
      makeAttr('tool_parameters', params),
    ])
    const row = insertAndReadMcpRow(db, payload)
    expect(row.mcp_server_name).toBe('notion')
    expect(row.mcp_tool_name).toBe('search')
  })

  test('parses mcp__server__tool from tool_name when no tool_parameters', () => {
    const payload = makeLogPayload([
      makeAttr('event.name', 'tool_result'),
      makeAttr('tool.name', 'mcp__github__list_repos'),
    ])
    const row = insertAndReadMcpRow(db, payload)
    expect(row.mcp_server_name).toBe('github')
    expect(row.mcp_tool_name).toBe('list_repos')
  })

  test('schema_mismatch payload returns single drop reason and inserts nothing', () => {
    const result = insertLogBatch(db, null)
    expect(result.inserted).toBe(0)
    expect(result.dropped).toHaveLength(1)
    expect(result.dropped[0]?.kind).toBe('schema_mismatch')
    const rows = db.prepare('SELECT COUNT(*) AS count FROM otel_events').get() as {
      count: number
    }
    expect(rows.count).toBe(0)
  })

  test('handles completely invalid payloads without throwing', () => {
    expect(() => insertLogBatch(db, 'garbage')).not.toThrow()
    expect(() =>
      insertLogBatch(db, { resourceLogs: [{ scopeLogs: 'not-array' }] }),
    ).not.toThrow()
  })

  test('processes valid rows alongside malformed siblings', () => {
    const payload = {
      resourceLogs: [
        {
          scopeLogs: [
            {
              logRecords: [
                {
                  timeUnixNano: 'bad-not-a-number',
                  attributes: [makeAttr('event.name', 'tool_result')],
                },
                {
                  timeUnixNano: '1700000000000000000',
                  attributes: [makeAttr('event.name', 'api_request')],
                },
              ],
            },
          ],
        },
      ],
    }
    const result = insertLogBatch(db, payload)
    // Bad nano timestamp surfaces as parse_error during nanoToIso (BigInt throws).
    expect(result.dropped).toHaveLength(1)
    expect(result.dropped[0]?.kind).toBe('parse_error')
    expect(result.inserted).toBe(1)
    const rows = db
      .prepare('SELECT event_name FROM otel_events')
      .all() as Array<{ event_name: string }>
    expect(rows.map((row) => row.event_name)).toEqual(['api_request'])
  })

  // Issue #170 — Claude Code v2.1.x emits flat attribute names on tool_result
  // events (`success`, `duration_ms`, `decision_type`) instead of the dotted
  // forms older OTLP producers used. Without these fallbacks the corresponding
  // columns silently stayed NULL for every event from a modern Claude.
  describe('Claude v2.1 flat-key fallbacks (#170)', () => {
    test('flat `success` string "true" populates tool_success=1', () => {
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_result'),
        makeAttr('tool_name', 'Bash'),
        makeAttr('success', 'true'),
      ])
      const result = insertLogBatch(db, payload)
      expect(result.inserted).toBe(1)
      const row = db
        .prepare('SELECT tool_success FROM otel_events')
        .get() as { tool_success: number | null }
      expect(row.tool_success).toBe(1)
    })

    test('flat `success` string "false" populates tool_success=0 (not 1 from truthy string)', () => {
      // Regression guard: pre-fix the parser did `Number(Boolean("false"))`
      // which is `1` because any non-empty string is truthy. The literal-string
      // comparison in coerceOtlpBool is the fix.
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_result'),
        makeAttr('tool_name', 'Bash'),
        makeAttr('success', 'false'),
      ])
      insertLogBatch(db, payload)
      const row = db
        .prepare('SELECT tool_success FROM otel_events')
        .get() as { tool_success: number | null }
      expect(row.tool_success).toBe(0)
    })

    test('dotted `tool.success` boolean still works (back-compat)', () => {
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_result'),
        makeAttr('tool.name', 'Read'),
        boolAttr('tool.success', true),
      ])
      insertLogBatch(db, payload)
      const row = db
        .prepare('SELECT tool_success FROM otel_events')
        .get() as { tool_success: number | null }
      expect(row.tool_success).toBe(1)
    })

    test('flat `duration_ms` populates tool_duration_ms', () => {
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_result'),
        makeAttr('tool_name', 'Bash'),
        makeAttr('duration_ms', 6047),
      ])
      insertLogBatch(db, payload)
      const row = db
        .prepare('SELECT tool_duration_ms FROM otel_events')
        .get() as { tool_duration_ms: number | null }
      expect(row.tool_duration_ms).toBe(6047)
    })

    test('dotted `tool.duration_ms` still works (back-compat)', () => {
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_result'),
        makeAttr('tool.name', 'Read'),
        makeAttr('tool.duration_ms', 250),
      ])
      insertLogBatch(db, payload)
      const row = db
        .prepare('SELECT tool_duration_ms FROM otel_events')
        .get() as { tool_duration_ms: number | null }
      expect(row.tool_duration_ms).toBe(250)
    })

    test('flat `decision_type` populates decision column', () => {
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_decision'),
        makeAttr('tool_name', 'Bash'),
        makeAttr('decision_type', 'accept'),
      ])
      insertLogBatch(db, payload)
      const row = db
        .prepare('SELECT decision FROM otel_events')
        .get() as { decision: string | null }
      expect(row.decision).toBe('accept')
    })

    test('dotted `decision` still works (back-compat)', () => {
      const payload = makeLogPayload([
        makeAttr('event.name', 'tool_decision'),
        makeAttr('decision', 'reject'),
      ])
      insertLogBatch(db, payload)
      const row = db
        .prepare('SELECT decision FROM otel_events')
        .get() as { decision: string | null }
      expect(row.decision).toBe('reject')
    })
  })

  test('extractBodyText output populates error_message when no error attr present', () => {
    const payload = {
      resourceLogs: [
        {
          scopeLogs: [
            {
              logRecords: [
                {
                  timeUnixNano: '1700000000000000000',
                  attributes: [makeAttr('event.name', 'internal_error')],
                  body: { stringValue: 'something failed' },
                },
              ],
            },
          ],
        },
      ],
    }
    const result = insertLogBatch(db, payload)
    expect(result.inserted).toBe(1)
    const row = db
      .prepare('SELECT error_message FROM otel_events')
      .get() as { error_message: string }
    expect(row.error_message).toBe('something failed')
  })
})

describe('insertMetricBatch', () => {
  test('inserts a counter metric and returns inserted=1', () => {
    const payload = {
      resourceMetrics: [
        {
          scopeMetrics: [
            {
              metrics: [
                {
                  name: 'claude_code.commit.count',
                  sum: {
                    dataPoints: [
                      {
                        timeUnixNano: '1700000000000000000',
                        asInt: 3,
                        attributes: [],
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    }
    const result = insertMetricBatch(db, payload)
    expect(result.inserted).toBe(1)
    expect(result.dropped).toEqual([])
    const row = db
      .prepare('SELECT metric_name, value FROM otel_metrics')
      .get() as Record<string, unknown>
    expect(row.metric_name).toBe('claude_code.commit.count')
    expect(row.value).toBe(3)
  })

  test('schema_mismatch metric payload returns drop reason', () => {
    const result = insertMetricBatch(db, null)
    expect(result.inserted).toBe(0)
    expect(result.dropped[0]?.kind).toBe('schema_mismatch')
  })
})
