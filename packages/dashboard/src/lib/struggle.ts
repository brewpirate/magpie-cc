/**
 * Struggle-detection engine v1 — extracts three signals from a session's
 * parsed event stream and composes them into a single score.
 *
 * Signals shipped in v1:
 *  - S1 duplicate-tool — same (tool name, input) called ≥ 2× per session
 *  - S2 tool-error      — tool_result block with is_error=true
 *  - S5 output-collapse — 3+ consecutive assistant turns with output_tokens < 50
 *
 * Weights are guesses (see {@link STRUGGLE_WEIGHTS}); the plan calls for
 * data-driven recalibration once a correlation endpoint exists. Until then,
 * treat the score as a relative ranking, not an absolute "stuck" cutoff.
 *
 * Reference: docs/plans/struggle-detection-v1.md, GitHub issue #18.
 */

import type { SessionEvent } from '@/lib/api'

export type StruggleSignalKind =
  | 'duplicate-tool'
  | 'tool-error'
  | 'output-collapse'

/** Evidence payloads per signal, discriminated by `kind`. */
export type StruggleEvidence =
  | {
      kind: 'duplicate-tool'
      toolName: string
      inputHash: string
      calls: number
    }
  | {
      kind: 'tool-error'
      toolUseId: string | null
      snippet: string
    }
  | {
      kind: 'output-collapse'
      consecutiveTurns: number
      lastOutputTokens: number
    }

export interface StruggleSignalEvent {
  kind: StruggleSignalKind
  /** Anchor uuid for this signal — the event it fired on, or null when unknown. */
  uuid: string | null
  evidence: StruggleEvidence
}

export interface StruggleScore {
  total: number
  byKind: Record<StruggleSignalKind, number>
  events: StruggleSignalEvent[]
}

/**
 * Per-signal weights. Hand-picked from the issue's proposal — known to be
 * unscientific. Documented so weight changes are deliberate.
 */
export const STRUGGLE_WEIGHTS: Record<StruggleSignalKind, number> = {
  'duplicate-tool': 3,
  'tool-error': 1,
  'output-collapse': 2,
}

/** Minimum consecutive low-output turns before S5 fires. */
export const OUTPUT_COLLAPSE_MIN_RUN = 3

/** Per-turn output_tokens threshold below which a turn counts as "low". */
export const OUTPUT_COLLAPSE_TOKEN_THRESHOLD = 50

/** Maximum bytes of a tool-result content snippet kept for evidence display. */
const TOOL_ERROR_SNIPPET_MAX_LENGTH = 120

interface ToolUseBlock {
  type: 'tool_use'
  id?: string
  name?: string
  input?: unknown
}

interface ToolResultBlock {
  type: 'tool_result'
  tool_use_id?: string
  is_error?: boolean
  content?: unknown
}

function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

function isToolResultBlock(block: unknown): block is ToolResultBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_result'
  )
}

/**
 * Coerces a tool_result's `content` field (which may be a string, an array of
 * text blocks, or something else entirely) into a short text snippet for
 * evidence display. Returns an empty string when nothing readable is found.
 */
function extractToolResultSnippet(content: unknown): string {
  if (typeof content === 'string') {
    return content.slice(0, TOOL_ERROR_SNIPPET_MAX_LENGTH)
  }
  if (!Array.isArray(content)) return ''
  for (const block of content) {
    if (typeof block !== 'object' || block === null) continue
    const text = (block as { text?: unknown }).text
    if (typeof text === 'string' && text.length > 0) {
      return text.slice(0, TOOL_ERROR_SNIPPET_MAX_LENGTH)
    }
  }
  return ''
}

/**
 * Stable string key for a tool-call grouping. `JSON.stringify` is *not*
 * stable across implementations for unordered keys, but the input objects
 * we see here come from the Claude API with deterministic key order, so a
 * naive stringify is good enough for v1. If we start seeing false negatives
 * we'll switch to a sorted-key stringifier.
 */
function toolCallKey(toolName: string, input: unknown): string {
  return `${toolName}|${JSON.stringify(input ?? null)}`
}

/**
 * v1 simplification: whole-session dedup, not a rolling window. A
 * `(name, input)` pair repeated at minute 1 and minute 60 counts the same
 * as a tight retry loop. The plan calls for a rolling 5-turn window with
 * suppress-until-exit semantics; we ship the simpler version first and
 * upgrade once we've seen what kinds of duplicates actually appear in real
 * sessions. Recorded in docs/plans/struggle-detection-v1.md.
 */
function detectDuplicateTools(
  events: readonly SessionEvent[],
): StruggleSignalEvent[] {
  const groups = new Map<
    string,
    { toolName: string; count: number; firstUuid: string | null }
  >()
  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      const name = block.name
      if (typeof name !== 'string' || name.length === 0) continue
      const key = toolCallKey(name, block.input)
      const existing = groups.get(key)
      if (existing) {
        existing.count += 1
      } else {
        groups.set(key, {
          toolName: name,
          count: 1,
          firstUuid: event.uuid ?? null,
        })
      }
    }
  }
  const signals: StruggleSignalEvent[] = []
  for (const [key, group] of groups) {
    if (group.count < 2) continue
    signals.push({
      kind: 'duplicate-tool',
      uuid: group.firstUuid,
      evidence: {
        kind: 'duplicate-tool',
        toolName: group.toolName,
        inputHash: key,
        calls: group.count,
      },
    })
  }
  return signals
}

function detectToolErrors(
  events: readonly SessionEvent[],
): StruggleSignalEvent[] {
  const signals: StruggleSignalEvent[] = []
  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolResultBlock(block)) continue
      if (block.is_error !== true) continue
      signals.push({
        kind: 'tool-error',
        uuid: event.uuid ?? null,
        evidence: {
          kind: 'tool-error',
          toolUseId: block.tool_use_id ?? null,
          snippet: extractToolResultSnippet(block.content),
        },
      })
    }
  }
  return signals
}

function detectOutputCollapse(
  events: readonly SessionEvent[],
): StruggleSignalEvent[] {
  const signals: StruggleSignalEvent[] = []
  let runLength = 0
  let runStartUuid: string | null = null
  let lastTokens = 0
  for (const event of events) {
    if (event.message?.role !== 'assistant') continue
    const output = event.message?.usage?.output_tokens
    if (typeof output !== 'number') continue
    if (output < OUTPUT_COLLAPSE_TOKEN_THRESHOLD) {
      if (runLength === 0) runStartUuid = event.uuid ?? null
      runLength += 1
      lastTokens = output
      continue
    }
    if (runLength >= OUTPUT_COLLAPSE_MIN_RUN) {
      signals.push({
        kind: 'output-collapse',
        uuid: runStartUuid,
        evidence: {
          kind: 'output-collapse',
          consecutiveTurns: runLength,
          lastOutputTokens: lastTokens,
        },
      })
    }
    runLength = 0
    runStartUuid = null
  }
  if (runLength >= OUTPUT_COLLAPSE_MIN_RUN) {
    signals.push({
      kind: 'output-collapse',
      uuid: runStartUuid,
      evidence: {
        kind: 'output-collapse',
        consecutiveTurns: runLength,
        lastOutputTokens: lastTokens,
      },
    })
  }
  return signals
}

/**
 * Run all v1 extractors and compose a single score. Pure function — no I/O,
 * no side effects. Memoize on the `events` array reference at the call site.
 *
 * Score weighting: each emitted signal event contributes
 * {@link STRUGGLE_WEIGHTS}[kind] points. A duplicate-tool *group* counts once
 * regardless of call count (the call count is on the evidence payload).
 * Tool errors and output collapses count per-occurrence.
 */
export function computeStruggleScore(
  events: readonly SessionEvent[],
): StruggleScore {
  const byKind: Record<StruggleSignalKind, number> = {
    'duplicate-tool': 0,
    'tool-error': 0,
    'output-collapse': 0,
  }
  const all: StruggleSignalEvent[] = [
    ...detectDuplicateTools(events),
    ...detectToolErrors(events),
    ...detectOutputCollapse(events),
  ]
  for (const signal of all) byKind[signal.kind] += 1
  let total = 0
  for (const kind of Object.keys(byKind) as StruggleSignalKind[]) {
    total += byKind[kind] * STRUGGLE_WEIGHTS[kind]
  }
  return { total, byKind, events: all }
}
