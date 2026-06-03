import { describe, expect, test } from 'bun:test'
import {
  computeStruggleScore,
  DUPLICATE_TOOL_WINDOW_EVENTS,
  RARE_COMMAND_MIN_MATCHES,
  STDERR_RETRY_WINDOW_EVENTS,
  STRUGGLE_WEIGHTS,
  type StruggleEvidence,
  type StruggleScore,
  type StruggleSignalKind,
  type StruggleSourceEvent,
  TASK_REMINDER_MIN_FIRES,
  THINKING_SPIKE_LOOKAHEAD_EVENTS,
  TIME_GAP_THRESHOLD_SECONDS,
} from '@magpie/core'

type SessionEvent = StruggleSourceEvent & {
  type: string
  event_index: number
  byte_offset: number
}

/**
 * Asserts that exactly one signal of the given kind fired, then returns
 * that signal's evidence narrowed to the kind's branch of the
 * {@link StruggleEvidence} discriminated union. Throws when no signal of
 * that kind is present — which the `byKind === 1` assertion already rules
 * out, so reaching the throw means a genuine detector regression rather
 * than an expected-empty case.
 *
 * This collapses the three-line "fire" idiom every positive case in this
 * file repeats — `expect(score.byKind[kind]).toBe(1)` → `find` the signal
 * → `if (!signal || signal.evidence.kind !== K) throw` → read
 * `signal.evidence`. Folding the count assertion in keeps the
 * "one signal of this kind fired, here is its evidence" knowledge in one
 * place, and the union narrowing is type-checked at a single call.
 *
 * @param options.score - The computed struggle score to search.
 * @param options.kind - The signal kind the case expects to have fired once.
 * @returns The matching signal's evidence, narrowed to `kind`'s branch.
 */
function expectSingleSignalEvidence<SignalKind extends StruggleSignalKind>(options: {
  score: StruggleScore
  kind: SignalKind
}): Extract<StruggleEvidence, { kind: SignalKind }> {
  const { score, kind } = options
  expect(score.byKind[kind]).toBe(1)
  const signal = score.events.find((event) => event.kind === kind)
  if (!signal || signal.evidence.kind !== kind) {
    throw new Error(`expected ${kind} signal`)
  }
  // The discriminant check above guarantees the narrowing; TypeScript
  // can't follow the dynamic `kind` comparison, so assert the branch.
  return signal.evidence as Extract<StruggleEvidence, { kind: SignalKind }>
}

/**
 * Synthetic event helpers — keep the test inputs small and obvious. Real
 * sessions carry many more fields, but the engine only reads the four
 * (uuid, message.role, message.content, message.usage.output_tokens).
 */

let nextEventIndex = 0
function nextIndex(): number {
  return nextEventIndex++
}

function toolUseEvent(opts: {
  toolName: string
  input: unknown
  uuid?: string
  id?: string
}): SessionEvent {
  return {
    type: 'assistant',
    uuid: opts.uuid ?? `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: opts.id ?? `tu-${nextIndex()}`,
          name: opts.toolName,
          input: opts.input,
        },
      ],
    },
  }
}

function toolResultEvent(opts: {
  isError: boolean
  snippet?: string
  toolUseId?: string
}): SessionEvent {
  return {
    type: 'user',
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: opts.toolUseId ?? 'tu-x',
          is_error: opts.isError,
          content: opts.snippet ?? '',
        },
      ],
    },
  }
}

function fillerEvent(): SessionEvent {
  return {
    type: 'user',
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    message: { role: 'user', content: 'filler' },
  }
}

function assistantTurnEvent(outputTokens: number): SessionEvent {
  return {
    type: 'assistant',
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: '...' }],
      usage: {
        output_tokens: outputTokens,
      },
    },
  }
}

describe('computeStruggleScore — S1 duplicate-tool', () => {
  test('fires once for a tool called 3× with identical input', () => {
    const events = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['duplicate-tool']).toBe(1)
    expect(score.events).toHaveLength(1)
    const signal = score.events[0]
    if (signal.evidence.kind !== 'duplicate-tool') throw new Error('wrong kind')
    expect(signal.evidence.toolName).toBe('Bash')
    expect(signal.evidence.calls).toBe(3)
    expect(score.total).toBe(STRUGGLE_WEIGHTS['duplicate-tool'])
  })

  test('does not fire when inputs differ', () => {
    const events = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'pwd' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'whoami' } }),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['duplicate-tool']).toBe(0)
    expect(score.total).toBe(0)
  })

  test('fires per distinct (tool, input) group in a tight cluster', () => {
    const events = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolUseEvent({ toolName: 'Read', input: { path: '/tmp/a' } }),
      toolUseEvent({ toolName: 'Read', input: { path: '/tmp/a' } }),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['duplicate-tool']).toBe(2)
    expect(score.total).toBe(2 * STRUGGLE_WEIGHTS['duplicate-tool'])
  })

  test('does not fire when identical calls are separated by > window', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
    ]
    for (let i = 0; i < DUPLICATE_TOOL_WINDOW_EVENTS + 1; i++) {
      events.push(fillerEvent())
    }
    events.push(toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }))
    const score = computeStruggleScore(events)
    expect(score.byKind['duplicate-tool']).toBe(0)
  })

  test('fires twice when two separate retry bursts occur for the same key', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }),
    ]
    for (let i = 0; i < DUPLICATE_TOOL_WINDOW_EVENTS + 1; i++) {
      events.push(fillerEvent())
    }
    events.push(toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }))
    events.push(toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }))
    const score = computeStruggleScore(events)
    expect(score.byKind['duplicate-tool']).toBe(2)
  })

  test('extends a single cluster across many tight repeats', () => {
    const events = Array.from({ length: 5 }, () =>
      toolUseEvent({ toolName: 'Bash', input: { command: 'flaky' } }),
    )
    const score = computeStruggleScore(events)
    expect(score.byKind['duplicate-tool']).toBe(1)
    const signal = score.events[0]
    if (signal.evidence.kind !== 'duplicate-tool') throw new Error('wrong kind')
    expect(signal.evidence.calls).toBe(5)
  })
})

describe('computeStruggleScore — S5 output-collapse', () => {
  test('fires once on a 3-turn run of low-output assistant turns', () => {
    const events = [
      assistantTurnEvent(400),
      assistantTurnEvent(30),
      assistantTurnEvent(30),
      assistantTurnEvent(30),
      assistantTurnEvent(400),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'output-collapse',
    })
    expect(evidence.consecutiveTurns).toBe(3)
    expect(evidence.lastOutputTokens).toBe(30)
  })

  test('does not fire when a low run is shorter than 3', () => {
    const events = [
      assistantTurnEvent(400),
      assistantTurnEvent(30),
      assistantTurnEvent(400),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['output-collapse']).toBe(0)
  })

  test('fires for a low run that ends at the session boundary', () => {
    const events = [
      assistantTurnEvent(400),
      assistantTurnEvent(10),
      assistantTurnEvent(10),
      assistantTurnEvent(10),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['output-collapse']).toBe(1)
  })
})

describe('computeStruggleScore — composite', () => {
  test('hand-computed score on a mixed session', () => {
    const events = [
      // Two distinct duplicate groups (S1 × 2 → +6)
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' } }),
      toolUseEvent({ toolName: 'Read', input: { path: '/x' } }),
      toolUseEvent({ toolName: 'Read', input: { path: '/x' } }),
      // One output-collapse run of 3 (S5 × 1 → +2)
      assistantTurnEvent(400),
      assistantTurnEvent(10),
      assistantTurnEvent(10),
      assistantTurnEvent(10),
      assistantTurnEvent(400),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind).toEqual({
      'duplicate-tool': 2,
      'output-collapse': 1,
      'stderr-retry': 0,
      'thinking-spike': 0,
      'time-gap': 0,
      'plan-mode-no-exit': 0,
      'task-reminder': 0,
      'rare-command': 0,
    })
    expect(score.total).toBe(
      2 * STRUGGLE_WEIGHTS['duplicate-tool'] +
        1 * STRUGGLE_WEIGHTS['output-collapse'],
    )
    expect(score.total).toBe(8)
  })

  test('returns 0 on an empty session', () => {
    const score = computeStruggleScore([])
    expect(score.total).toBe(0)
    expect(score.events).toHaveLength(0)
  })

  test('is deterministic given identical input', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' } }),
      toolResultEvent({ isError: true }),
    ]
    const first = computeStruggleScore(events)
    const second = computeStruggleScore(events)
    expect(first).toEqual(second)
  })
})

describe('computeStruggleScore — S3 stderr-retry', () => {
  test('fires when an error is followed by a same-tool retry within window', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test' }, id: 'tu-A' }),
      toolResultEvent({ isError: true, toolUseId: 'tu-A', snippet: 'fail' }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'npm test --watch' } }),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'stderr-retry',
    })
    expect(evidence.toolName).toBe('Bash')
    expect(evidence.retriesWithinWindow).toBe(1)
  })

  test('does not fire when the retry tool name differs', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' }, id: 'tu-A' }),
      toolResultEvent({ isError: true, toolUseId: 'tu-A' }),
      toolUseEvent({ toolName: 'Read', input: { path: '/etc/hosts' } }),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['stderr-retry']).toBe(0)
  })

  test('does not fire when the retry is outside the window', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'ls' }, id: 'tu-A' }),
      toolResultEvent({ isError: true, toolUseId: 'tu-A' }),
    ]
    for (let i = 0; i < STDERR_RETRY_WINDOW_EVENTS + 1; i++) {
      events.push(fillerEvent())
    }
    events.push(toolUseEvent({ toolName: 'Bash', input: { command: 'pwd' } }))
    const score = computeStruggleScore(events)
    expect(score.byKind['stderr-retry']).toBe(0)
  })

  test('counts multiple retries within the same window', () => {
    const events: SessionEvent[] = [
      toolUseEvent({ toolName: 'Bash', input: { command: 'a' }, id: 'tu-A' }),
      toolResultEvent({ isError: true, toolUseId: 'tu-A' }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'b' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'c' } }),
      toolUseEvent({ toolName: 'Bash', input: { command: 'd' } }),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'stderr-retry',
    })
    expect(evidence.retriesWithinWindow).toBe(3)
  })
})

function thinkingEvent(signatureBytes: number): SessionEvent {
  return {
    type: 'assistant',
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [
        {
          type: 'thinking',
          thinking: 'reasoning',
          signature: 'x'.repeat(signatureBytes),
        },
      ],
    },
  }
}

describe('computeStruggleScore — S4 thinking-spike', () => {
  test('fires when a post-error thinking turn carries > 2× the baseline', () => {
    const events: SessionEvent[] = [
      // Baseline thinking turns at ~50 bytes each.
      thinkingEvent(50),
      thinkingEvent(60),
      thinkingEvent(40),
      // Error → big thinking spike.
      toolResultEvent({ isError: true }),
      thinkingEvent(500),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'thinking-spike',
    })
    expect(evidence.spikeBytes).toBe(500)
  })

  test('does not fire when post-error thinking is similar to the baseline', () => {
    const events: SessionEvent[] = [
      thinkingEvent(400),
      thinkingEvent(450),
      thinkingEvent(380),
      toolResultEvent({ isError: true }),
      thinkingEvent(420),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['thinking-spike']).toBe(0)
  })

  test('does not fire when no thinking block appears in the lookahead window', () => {
    const events: SessionEvent[] = [
      thinkingEvent(50),
      toolResultEvent({ isError: true }),
    ]
    for (let i = 0; i < THINKING_SPIKE_LOOKAHEAD_EVENTS + 1; i++) {
      events.push(fillerEvent())
    }
    events.push(thinkingEvent(500))
    const score = computeStruggleScore(events)
    expect(score.byKind['thinking-spike']).toBe(0)
  })
})

function tsEvent(opts: {
  role: 'user' | 'assistant'
  tsMs: number
  content?: unknown
}): SessionEvent {
  return {
    type: opts.role,
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    ts_ms: opts.tsMs,
    message: {
      role: opts.role,
      content: opts.content ?? 'noop',
    },
  }
}

describe('computeStruggleScore — S19 time-gap', () => {
  test('fires when an assistant tool_use waits > threshold for the next user record', () => {
    const start = 1_000_000
    const events: SessionEvent[] = [
      tsEvent({
        role: 'assistant',
        tsMs: start,
        content: [
          { type: 'tool_use', id: 'tu-A', name: 'Bash', input: { cmd: 'slow' } },
        ],
      }),
      tsEvent({
        role: 'user',
        tsMs: start + (TIME_GAP_THRESHOLD_SECONDS + 5) * 1000,
        content: 'reply',
      }),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({ score, kind: 'time-gap' })
    expect(evidence.toolName).toBe('Bash')
    expect(evidence.gapSeconds).toBe(TIME_GAP_THRESHOLD_SECONDS + 5)
  })

  test('does not fire on a short gap', () => {
    const start = 2_000_000
    const events: SessionEvent[] = [
      tsEvent({
        role: 'assistant',
        tsMs: start,
        content: [
          { type: 'tool_use', id: 'tu-A', name: 'Bash', input: {} },
        ],
      }),
      tsEvent({
        role: 'user',
        tsMs: start + 1_000,
        content: 'reply',
      }),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['time-gap']).toBe(0)
  })

  test('does not fire when the assistant turn has no tool_use', () => {
    const start = 3_000_000
    const events: SessionEvent[] = [
      tsEvent({
        role: 'assistant',
        tsMs: start,
        content: [{ type: 'text', text: 'hi' }],
      }),
      tsEvent({
        role: 'user',
        tsMs: start + 60_000,
        content: 'reply',
      }),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['time-gap']).toBe(0)
  })
})

function attachmentEvent(attType: string): SessionEvent {
  return {
    type: 'attachment',
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    attachment: { type: attType },
  }
}

describe('computeStruggleScore — S6 plan-mode-no-exit', () => {
  test('fires when plan_mode has no matching plan_mode_exit', () => {
    const events: SessionEvent[] = [
      attachmentEvent('plan_mode'),
      attachmentEvent('plan_mode'),
      attachmentEvent('plan_mode_exit'),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'plan-mode-no-exit',
    })
    expect(evidence.unresolvedEntries).toBe(1)
  })

  test('does not fire when every entry has an exit', () => {
    const events: SessionEvent[] = [
      attachmentEvent('plan_mode'),
      attachmentEvent('plan_mode_exit'),
      attachmentEvent('plan_mode'),
      attachmentEvent('plan_mode_exit'),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['plan-mode-no-exit']).toBe(0)
  })

  test('does not fire on a session with no plan-mode activity', () => {
    const score = computeStruggleScore([
      attachmentEvent('skill_listing'),
      attachmentEvent('nested_memory'),
    ])
    expect(score.byKind['plan-mode-no-exit']).toBe(0)
  })
})

describe('computeStruggleScore — S7 task-reminder', () => {
  test('fires when reminders meet the minimum-fires threshold', () => {
    const events: SessionEvent[] = Array.from(
      { length: TASK_REMINDER_MIN_FIRES },
      () => attachmentEvent('task_reminder'),
    )
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'task-reminder',
    })
    expect(evidence.fires).toBe(TASK_REMINDER_MIN_FIRES)
  })

  test('does not fire below the threshold', () => {
    const events: SessionEvent[] = [attachmentEvent('task_reminder')]
    const score = computeStruggleScore(events)
    expect(score.byKind['task-reminder']).toBe(0)
  })
})

function bashEvent(command: string): SessionEvent {
  return {
    type: 'assistant',
    uuid: `uuid-${nextIndex()}`,
    event_index: nextIndex(),
    byte_offset: 0,
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: `tu-${nextIndex()}`,
          name: 'Bash',
          input: { command },
        },
      ],
    },
  }
}

describe('computeStruggleScore — S20 rare-command', () => {
  test('fires when at least the minimum number of rare commands appear', () => {
    const events: SessionEvent[] = [
      bashEvent('git reflog'),
      bashEvent('git stash'),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'rare-command',
    })
    expect(evidence.matches).toBe(2)
    expect(evidence.families).toEqual(['git-recovery', 'git-state'])
  })

  test('does not fire below the minimum-matches threshold', () => {
    const events: SessionEvent[] = [bashEvent('git reflog')]
    const score = computeStruggleScore(events)
    expect(score.byKind['rare-command']).toBe(0)
  })

  test('does not fire on read-only inspection variants of stash and reflog', () => {
    // These are normal "checking what's stashed / what happened" invocations,
    // not recovery — the negative-lookaheads in the patterns exclude them.
    const events: SessionEvent[] = [
      bashEvent('git stash list'),
      bashEvent('git stash show'),
      bashEvent('git reflog show'),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['rare-command']).toBe(0)
  })

  test('does not fire on healthy Bash usage', () => {
    const events: SessionEvent[] = [
      bashEvent('npm test'),
      bashEvent('git status'),
      bashEvent('git log --oneline -5'),
      bashEvent('ls -la'),
    ]
    const score = computeStruggleScore(events)
    expect(score.byKind['rare-command']).toBe(0)
  })

  test('accumulates families and examples for evidence display', () => {
    const events: SessionEvent[] = [
      bashEvent('kill -9 1234'),
      bashEvent('npm install --force-reinstall lodash'),
      bashEvent('strace -p 5678'),
    ]
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'rare-command',
    })
    expect(evidence.families).toEqual([
      'dep-desperation',
      'investigation',
      'process-recovery',
    ])
    expect(evidence.examples.length).toBeGreaterThan(0)
    expect(evidence.matches).toBe(3)
  })

  test('does not double-count when one command matches multiple patterns', () => {
    // One command can match multiple patterns; the extractor collects all families
    // but counts the command only once — separating family collection from match counting.
    const events: SessionEvent[] = Array.from(
      { length: RARE_COMMAND_MIN_MATCHES + 1 },
      () => bashEvent('git stash && rm -rf node_modules'),
    )
    const score = computeStruggleScore(events)
    const evidence = expectSingleSignalEvidence({
      score,
      kind: 'rare-command',
    })
    expect(evidence.matches).toBe(RARE_COMMAND_MIN_MATCHES + 1)
    expect(evidence.families).toEqual(['dep-desperation', 'git-state'])
  })
})
