import { describe, expect, test } from 'bun:test'
import {
  analyzeToolSequences,
  THRASH_MIN_TOOLS,
} from '../lib/queries/tool-sequences'

function row(
  session_id: string | null,
  tool_name: string | null,
): { session_id: string | null; tool_name: string | null } {
  return { session_id, tool_name }
}

describe('analyzeToolSequences', () => {
  test('counts tool-to-tool transitions within a session', () => {
    const { transitions } = analyzeToolSequences([
      row('s1', 'Read'),
      row('s1', 'Edit'),
      row('s1', 'Read'),
    ])
    expect(transitions).toContainEqual({ from: 'Read', to: 'Edit', count: 1 })
    expect(transitions).toContainEqual({ from: 'Edit', to: 'Read', count: 1 })
  })

  test('aggregates identical transitions across sessions', () => {
    const { transitions } = analyzeToolSequences([
      row('s1', 'Read'),
      row('s1', 'Edit'),
      row('s2', 'Read'),
      row('s2', 'Edit'),
    ])
    expect(transitions).toContainEqual({ from: 'Read', to: 'Edit', count: 2 })
  })

  test('does not count transitions across session boundaries', () => {
    const { transitions } = analyzeToolSequences([
      row('s1', 'Read'),
      row('s2', 'Edit'),
    ])
    expect(transitions).toHaveLength(0)
  })

  test('skips rows with null session_id or tool_name', () => {
    const { transitions } = analyzeToolSequences([
      row('s1', 'Read'),
      row(null, 'Edit'),
      row('s1', null),
      row('s1', 'Bash'),
    ])
    // only Read → Bash survives (the null rows are dropped)
    expect(transitions).toContainEqual({ from: 'Read', to: 'Bash', count: 1 })
    expect(transitions).toHaveLength(1)
  })

  test('flags a session alternating between two tools as thrashing', () => {
    // 8 calls = 4 full A,B cycles, meets THRASH_MIN_TOOLS and THRASH_MIN_CYCLES
    const tools = ['A', 'B', 'A', 'B', 'A', 'B', 'A', 'B']
    const { thrashingSessions } = analyzeToolSequences(
      tools.map((tool) => row('s1', tool)),
    )
    expect(thrashingSessions).toContainEqual({
      session_id: 's1',
      pair: 'A→B',
      cycles: 4,
    })
  })

  test('does not flag short alternating sessions below the tool floor', () => {
    const tools = ['A', 'B', 'A', 'B'] // only 4 calls, < THRASH_MIN_TOOLS
    expect(tools.length).toBeLessThan(THRASH_MIN_TOOLS)
    const { thrashingSessions } = analyzeToolSequences(
      tools.map((tool) => row('s1', tool)),
    )
    expect(thrashingSessions).toHaveLength(0)
  })
})
