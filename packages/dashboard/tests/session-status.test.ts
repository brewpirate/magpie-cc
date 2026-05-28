import { describe, expect, test } from 'bun:test'
import type { Session } from '@helios/core'
import {
  deriveSessionStatus,
  lastActiveAt,
} from '@/components/panels/sessions/SessionListCard'
import { deriveTerminalSessionStatus } from '@/lib/session-status'

/**
 * Build a Session row with all required fields, overridable by partial.
 * Keeps test inputs focused on the fields under test.
 */
function makeSession(partial: Partial<Session> = {}): Session {
  return {
    session_id: 's1',
    source: 'ide',
    cwd: '/tmp/x',
    git_branch: null,
    model: null,
    started_at: '2026-05-18T10:00:00.000Z',
    ended_at: null,
    last_event_ts: null,
    total_tokens: 0,
    effective_tokens: 0,
    cost_usd: null,
    error_count: 0,
    stop_reason: null,
    title: null,
    user_title: null,
    tags: [],
    forked_from_session_id: null,
    forked_from_message_uuid: null,
    has_branches: false,
    resume_count: 0,
    compact_count: 0,
    clear_count: 0,
    account_id: null,
    ...partial,
  }
}

describe('deriveTerminalSessionStatus', () => {
  test('starting when session is null (pre-load, 404, or parse failure)', () => {
    expect(deriveTerminalSessionStatus(null)).toBe('starting')
  })

  test('provisioned when row exists with no events yet', () => {
    const session = makeSession({ ended_at: null, last_event_ts: null })
    expect(deriveTerminalSessionStatus(session)).toBe('provisioned')
  })

  test('running when last_event_ts is set and ended_at is null', () => {
    const session = makeSession({
      ended_at: null,
      last_event_ts: '2026-05-18T10:05:00.000Z',
    })
    expect(deriveTerminalSessionStatus(session)).toBe('running')
  })

  test('ended when ended_at is set, regardless of last_event_ts', () => {
    const withEvents = makeSession({
      ended_at: '2026-05-18T10:05:00.000Z',
      last_event_ts: '2026-05-18T10:05:00.000Z',
    })
    expect(deriveTerminalSessionStatus(withEvents)).toBe('ended')

    // Edge case: ended_at set, last_event_ts somehow null. Still ended —
    // the true-end signal wins.
    const noEvents = makeSession({
      ended_at: '2026-05-18T10:05:00.000Z',
      last_event_ts: null,
    })
    expect(deriveTerminalSessionStatus(noEvents)).toBe('ended')
  })
})

describe('deriveSessionStatus (SessionListCard)', () => {
  const liveIds = (ids: string[]): ReadonlySet<string> => new Set(ids)

  test('ended_at trumps liveIds (stale heartbeat does not override true end)', () => {
    // P3 reorder: a session with a real `result` event is definitively
    // Completed even if heartbeat hasn't released live status yet.
    const session = makeSession({
      session_id: 's-ended',
      ended_at: '2026-05-18T10:05:00.000Z',
    })
    const status = deriveSessionStatus({
      session,
      liveIds: liveIds(['s-ended']),
    })
    expect(status).toBe('completed')
  })

  test('ended_at + error_count → errored (not completed)', () => {
    const session = makeSession({
      ended_at: '2026-05-18T10:05:00.000Z',
      error_count: 3,
    })
    expect(deriveSessionStatus({ session, liveIds: liveIds([]) })).toBe(
      'errored',
    )
  })

  test('liveIds wins for interactive sessions with ended_at null', () => {
    const session = makeSession({ session_id: 's-live', ended_at: null })
    expect(
      deriveSessionStatus({ session, liveIds: liveIds(['s-live']) }),
    ).toBe('active')
  })

  test('completed when interactive session is not in liveIds and has no errors', () => {
    const session = makeSession({ session_id: 's-stale', ended_at: null })
    expect(deriveSessionStatus({ session, liveIds: liveIds([]) })).toBe(
      'completed',
    )
  })

  test('unknown when started_at is null, not in liveIds, no ended_at', () => {
    // Closes the only deriveSessionStatus branch the original suite missed.
    // A row that has never been started AND never produced events AND isn't
    // heartbeat-live is genuinely unknown — neither active nor completed.
    const session = makeSession({
      session_id: 's-unstarted',
      started_at: null,
      ended_at: null,
    })
    expect(deriveSessionStatus({ session, liveIds: liveIds([]) })).toBe(
      'unknown',
    )
  })
})

describe('lastActiveAt (SessionListCard)', () => {
  const liveIds = (ids: string[]): ReadonlySet<string> => new Set(ids)

  test('live session clamps to Date.now()', () => {
    const session = makeSession({ session_id: 's-live' })
    const before = Date.now()
    const result = lastActiveAt({ session, liveIds: liveIds(['s-live']) })
    const after = Date.now()
    expect(result).toBeGreaterThanOrEqual(before)
    expect(result).toBeLessThanOrEqual(after)
  })

  test('falls back to last_event_ts when not in liveIds', () => {
    const session = makeSession({
      session_id: 's-x',
      last_event_ts: '2026-05-18T10:05:00.000Z',
      ended_at: '2026-05-18T10:10:00.000Z', // intentionally later — should be ignored
      started_at: '2026-05-18T10:00:00.000Z',
    })
    const result = lastActiveAt({ session, liveIds: liveIds([]) })
    expect(result).toBe(new Date('2026-05-18T10:05:00.000Z').getTime())
  })

  test('falls back to ended_at when last_event_ts is null', () => {
    const session = makeSession({
      last_event_ts: null,
      ended_at: '2026-05-18T10:10:00.000Z',
      started_at: '2026-05-18T10:00:00.000Z',
    })
    expect(lastActiveAt({ session, liveIds: liveIds([]) })).toBe(
      new Date('2026-05-18T10:10:00.000Z').getTime(),
    )
  })

  test('falls back to started_at when ended_at and last_event_ts are null', () => {
    const session = makeSession({
      last_event_ts: null,
      ended_at: null,
      started_at: '2026-05-18T10:00:00.000Z',
    })
    expect(lastActiveAt({ session, liveIds: liveIds([]) })).toBe(
      new Date('2026-05-18T10:00:00.000Z').getTime(),
    )
  })
})
