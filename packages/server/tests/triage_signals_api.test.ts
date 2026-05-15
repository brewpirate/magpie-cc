import { describe, expect, mock, test } from 'bun:test'

/**
 * Coverage for `GET /api/triage/sessions/:id/signals` — the per-fire
 * labeling endpoint. The route joins struggle-engine output against the
 * `signal_labels` table; tests below exercise the join with stubbed
 * `readSession` so no JSONL fixtures are needed.
 *
 * Lives in a separate file from `triage_api.test.ts` because the mock
 * applies module-wide: stubbing `readSession` everywhere would break
 * `triage_api.test.ts`'s "skips sessions whose JSONL is missing" test,
 * which depends on the real implementation returning null.
 */

// Use a distinct uuid from `triage_api.test.ts`'s 11111111-...-555555555555
// to avoid the mock's fake-events response colliding with that test's
// "skips sessions whose JSONL is missing" expectation (it inserts a
// session with no jsonl_offsets row).
const TEST_SESSION_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

// One assistant turn with three identical Bash tool_use blocks — the
// engine should fire one S1 duplicate-tool cluster anchored to the
// turn's uuid.
const FAKE_EVENTS = [
  {
    uuid: 'event-1',
    ts_ms: 1_700_000_000_000,
    type: 'assistant',
    event_index: 0,
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 'tu-1', name: 'Bash', input: { command: 'ls' } },
      ],
    },
  },
  {
    uuid: 'event-2',
    ts_ms: 1_700_000_001_000,
    type: 'assistant',
    event_index: 1,
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 'tu-2', name: 'Bash', input: { command: 'ls' } },
      ],
    },
  },
  {
    uuid: 'event-3',
    ts_ms: 1_700_000_002_000,
    type: 'assistant',
    event_index: 2,
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 'tu-3', name: 'Bash', input: { command: 'ls' } },
      ],
    },
  },
]

mock.module('../lib/session_reader', () => ({
  readSession: (_db: unknown, id: string) => {
    if (id !== TEST_SESSION_ID) return null
    return {
      events: FAKE_EVENTS,
      total: FAKE_EVENTS.length,
      filepath: '/dev/null',
    }
  },
  readSubagent: () => null,
  _resetCache: () => {},
  _cacheStats: () => ({ entries: 0, total_events: 0 }),
}))

const { newMemoryDb } = await import('../db')
const { triageRouter } = await import('../routes/triage')

interface SignalsBody {
  session_id: string
  signals: Array<{
    kind: string
    anchor_uuid: string
    evidence: { kind: string }
    ts_ms: number | null
    judgment: string | null
  }>
}

describe('GET /triage/sessions/:id/signals', () => {
  test('returns 404 when the session has no JSONL', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request('http://localhost/sessions/missing-session/signals'),
    )
    expect(response.status).toBe(404)
  })

  test('emits one fire per engine signal with ts_ms looked up', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    const response = await app.fetch(
      new Request(`http://localhost/sessions/${TEST_SESSION_ID}/signals`),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as SignalsBody
    expect(body.session_id).toBe(TEST_SESSION_ID)
    // Three identical Bash calls fire one duplicate-tool cluster.
    const duplicates = body.signals.filter((s) => s.kind === 'duplicate-tool')
    expect(duplicates).toHaveLength(1)
    const fire = duplicates[0]
    expect(fire?.anchor_uuid).toBe('event-1')
    expect(fire?.ts_ms).toBe(1_700_000_000_000)
    expect(fire?.judgment).toBeNull()
    expect(fire?.evidence.kind).toBe('duplicate-tool')
  })

  test('joins persisted labels onto matching fires', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    // Label the duplicate-tool fire as correct.
    const postResponse = await app.fetch(
      new Request(
        `http://localhost/sessions/${TEST_SESSION_ID}/signals/judge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            signal_kind: 'duplicate-tool',
            anchor_uuid: 'event-1',
            judgment: 'correct',
          }),
        },
      ),
    )
    expect(postResponse.status).toBe(200)

    const response = await app.fetch(
      new Request(`http://localhost/sessions/${TEST_SESSION_ID}/signals`),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as SignalsBody
    const fire = body.signals.find((s) => s.kind === 'duplicate-tool')
    expect(fire?.judgment).toBe('correct')
  })

  test('does not join labels keyed to a different anchor', async () => {
    const db = newMemoryDb()
    const app = triageRouter(db)
    // Label a different anchor — shouldn't attach to the engine's fire.
    await app.fetch(
      new Request(
        `http://localhost/sessions/${TEST_SESSION_ID}/signals/judge`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            signal_kind: 'duplicate-tool',
            anchor_uuid: 'event-99',
            judgment: 'correct',
          }),
        },
      ),
    )
    const response = await app.fetch(
      new Request(`http://localhost/sessions/${TEST_SESSION_ID}/signals`),
    )
    const body = (await response.json()) as SignalsBody
    const fire = body.signals.find(
      (s) => s.kind === 'duplicate-tool' && s.anchor_uuid === 'event-1',
    )
    expect(fire?.judgment).toBeNull()
  })
})
