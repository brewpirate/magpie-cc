/**
 * Struggle-detection engine v1 — extracts three signals from a session's
 * parsed event stream and composes them into a single score.
 *
 * Signals shipped:
 *  - S1  duplicate-tool      — same (tool name, input) called ≥ 2× per cluster
 *  - S3  stderr-retry         — error followed by same-tool retry within N events
 *  - S4  thinking-spike       — long thinking signature immediately after stderr
 *  - S5  output-collapse      — 3+ consecutive assistant turns with output_tokens < 50
 *  - S6  plan-mode-no-exit    — plan-mode entry without a matching exit
 *  - S7  task-reminder        — ≥N task_reminder attachments in a session
 *  - S19 time-gap             — wall-clock gap > N seconds between tool_use and reply
 *  - S20 rare-command         — recovery / archaeology / desperation Bash invocations
 *
 * Weights are guesses (see {@link STRUGGLE_WEIGHTS}); the plan calls for
 * data-driven recalibration once a correlation endpoint exists. Until then,
 * treat the score as a relative ranking, not an absolute "stuck" cutoff.
 *
 * Reference: docs/plans/struggle-detection-v1.md, GitHub issue #18.
 */

import { z } from 'zod'

/**
 * Structural input shape — both the dashboard's `SessionEvent` and the
 * server's `ParsedEvent` satisfy this without an explicit dep. The engine
 * only ever reads these four fields, so keeping the contract minimal makes
 * the cross-package boundary cheap.
 */
export interface StruggleSourceEvent {
  uuid?: string
  /** Milliseconds since epoch. Optional — only S19 (time-gap) reads it. */
  ts_ms?: number
  /**
   * Top-level event type from the JSONL — `assistant`, `user`, `attachment`,
   * `permission-mode`, etc. Side-channel signals (S6, S7) inspect this rather
   * than `message.role`.
   */
  type?: string
  /**
   * Attachment payload for `type=attachment` events. Only the `type` field is
   * load-bearing for our signals (e.g. `task_reminder`, `plan_mode_exit`).
   */
  attachment?: {
    type?: string
  }
  message?: {
    role?: string
    content?: unknown
    usage?: {
      output_tokens?: number
    }
  }
}

/**
 * Discriminator for the heuristic-detected "struggle" signals an agent
 * session can emit. Each kind names a distinct failure-or-friction
 * mode that surfaces in the session timeline (duplicate tool calls,
 * stderr-retry loops, time gaps, etc.). The union is closed — adding a
 * new signal requires extending {@link StruggleEvidence} and
 * {@link STRUGGLE_WEIGHTS} together so scoring stays exhaustive.
 */
export type StruggleSignalKind =
  | 'duplicate-tool'
  | 'output-collapse'
  | 'stderr-retry'
  | 'thinking-spike'
  | 'time-gap'
  | 'plan-mode-no-exit'
  | 'task-reminder'
  | 'rare-command'

/**
 * Evidence payloads per signal, discriminated by `kind`. The single source of
 * truth for both the detector's output type and the API boundary: the route
 * (`/triage/sessions/:id/signals`) and the dashboard validate against this
 * exact schema, and {@link StruggleEvidence} is inferred from it. Adding a new
 * signal means extending this union here (plus {@link STRUGGLE_WEIGHTS}).
 *
 * `rare-command` arrays are `.readonly()` so the inferred type keeps the
 * `readonly string[]` the detector constructs them as.
 */
export const StruggleEvidenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('duplicate-tool'),
    toolName: z.string(),
    inputHash: z.string(),
    calls: z.number(),
  }),
  z.object({
    kind: z.literal('output-collapse'),
    consecutiveTurns: z.number(),
    lastOutputTokens: z.number(),
  }),
  z.object({
    kind: z.literal('stderr-retry'),
    toolName: z.string(),
    retriesWithinWindow: z.number(),
  }),
  z.object({
    kind: z.literal('thinking-spike'),
    // Length of the post-error thinking signature in bytes.
    spikeBytes: z.number(),
    // Session-wide mean thinking signature length, for context.
    baselineBytes: z.number(),
  }),
  z.object({
    kind: z.literal('time-gap'),
    // Tool whose result the agent waited on (or null if unknown).
    toolName: z.string().nullable(),
    gapSeconds: z.number(),
  }),
  z.object({
    kind: z.literal('plan-mode-no-exit'),
    // Net unclosed plan-mode entries (entries minus exits).
    unresolvedEntries: z.number(),
  }),
  z.object({
    kind: z.literal('task-reminder'),
    fires: z.number(),
  }),
  z.object({
    kind: z.literal('rare-command'),
    // Distinct rare-command families that fired (e.g. ['git-recovery']).
    families: z.array(z.string()).readonly(),
    // Total matches across all families.
    matches: z.number(),
    // Up to N example commands as evidence; redacted/shortened.
    examples: z.array(z.string()).readonly(),
  }),
])
export type StruggleEvidence = z.infer<typeof StruggleEvidenceSchema>

/**
 * One emitted struggle signal — a detection event with its evidence
 * payload. Tied to a specific event in the session timeline by `uuid`
 * (or `null` when the detector can't pin the anchor exactly, e.g. a
 * gap detected from a time delta between two events).
 */
export interface StruggleSignalEvent {
  kind: StruggleSignalKind
  /** Anchor uuid for this signal — the event it fired on, or null when unknown. */
  uuid: string | null
  evidence: StruggleEvidence
}

/**
 * Aggregated struggle score for a session. `total` is the weighted sum
 * across all detected signals (weights in {@link STRUGGLE_WEIGHTS});
 * `byKind` retains the unweighted per-kind counts so consumers can
 * surface "which failure mode dominated" without re-deriving from the
 * event list. `events` is the audit trail in detection order.
 */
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
  'output-collapse': 2,
  'stderr-retry': 2,
  'thinking-spike': 1,
  'time-gap': 2,
  'plan-mode-no-exit': 2,
  'task-reminder': 1,
  'rare-command': 2,
}

/**
 * Score at or above which a session is shown in amber on the triage/struggle
 * UI. Set to the 30-day corpus median (p50) per the pre-eval in
 * `docs/signals/PRE-EVAL-2026-05-15.md`; this is a calibration choice, not
 * a guess. The previous value (3) put ~93% of signaled sessions above amber.
 */
export const SCORE_AMBER_THRESHOLD = 25

/**
 * Score at or above which a session is shown in red. Set to ~p85 of the
 * 30-day corpus. The previous value (8) put 83% of signaled sessions in red,
 * which made the tone useless for ranking.
 */
export const SCORE_RED_THRESHOLD = 100

/**
 * Score-per-hour at or above which a session is shown in amber on the
 * triage page. The triage list ranks by rate; the tone follows. Derived
 * from the 30-day corpus rate distribution (p50 ≈ 7/h). See pre-eval doc.
 */
export const SCORE_PER_HOUR_AMBER_THRESHOLD = 7

/**
 * Score-per-hour at or above which a session is shown in red on the
 * triage page. Corpus p85 of the rate distribution; matches the tier
 * cutoff used for `SCORE_RED_THRESHOLD` on the raw axis.
 */
export const SCORE_PER_HOUR_RED_THRESHOLD = 30

/** Minimum consecutive low-output turns before S5 fires. */
export const OUTPUT_COLLAPSE_MIN_RUN = 3

/** Per-turn output_tokens threshold below which a turn counts as "low". */
export const OUTPUT_COLLAPSE_TOKEN_THRESHOLD = 50

/**
 * Event-index span within which two identical tool_use blocks count as the
 * same "cluster" for S1. A tight retry loop fires; a coincidental repeat
 * across a long session does not. 20 events is roughly 5 assistant turns
 * once user/tool_result rows are interleaved — see the plan doc for the
 * derivation.
 */
export const DUPLICATE_TOOL_WINDOW_EVENTS = 20

/**
 * Event-index window within which an error tool_result followed by another
 * tool_use of the same tool name counts as an S3 stderr-retry. 8 events ≈
 * 2 assistant turns once user/tool_result rows are interleaved — the issue's
 * S3 spec says "within 2 turns".
 */
export const STDERR_RETRY_WINDOW_EVENTS = 8

/**
 * Multiple of the session-wide mean thinking signature length above which a
 * post-error thinking block is considered a "spike" (S4). The issue's spec
 * says ">2× session avg".
 */
export const THINKING_SPIKE_MULTIPLE = 2

/**
 * Minimum bytes a thinking signature must carry to be considered a candidate
 * for S4 — guards against firing on the noise floor where a tiny thinking
 * block crosses 2× of an even tinier mean. Tunable in calibration (#30).
 */
export const THINKING_SPIKE_MIN_BYTES = 200

/**
 * Maximum events to walk forward from an error tool_result before giving up
 * on finding a post-error assistant thinking block for S4.
 */
export const THINKING_SPIKE_LOOKAHEAD_EVENTS = 6

/**
 * Seconds of wall-clock gap between a tool_use and the next user record at
 * which S19 (time-gap) fires. Long gaps usually mean either a slow tool or
 * the user walking away — both are worth surfacing.
 */
export const TIME_GAP_THRESHOLD_SECONDS = 30

/**
 * Minimum task-reminder attachment count in a session before S7 fires. The
 * issue's spec says "≥ 2". A single reminder is normal; repeated reminders
 * mean Claude Code is having to remind the agent about pending tasks more
 * than once, which correlates with the agent losing the thread.
 */
export const TASK_REMINDER_MIN_FIRES = 2

/**
 * Minimum rare-command matches in a session before S20 fires. The detector
 * is a hand-curated list of "recovery / archaeology / desperation" patterns
 * (see {@link RARE_COMMAND_PATTERNS}); ≥ 2 hits distinguish "reached for one
 * recovery tool" (often legitimate) from "the agent is flailing across the
 * long tail of its vocabulary" (struggle).
 *
 * v1 uses a hand-curated list. v2 should derive rarity from a corpus
 * baseline once calibration (#30) has enough data — that converts the
 * principle from "deviation from a curated list" to "deviation from the
 * agent's own typical vocabulary."
 */
export const RARE_COMMAND_MIN_MATCHES = 2

/** Maximum example commands carried in the signal evidence for display. */
const RARE_COMMAND_EXAMPLE_LIMIT = 3
/** Maximum chars per example, so long Bash one-liners don't bloat the payload. */
const RARE_COMMAND_EXAMPLE_MAX_LENGTH = 80

/**
 * Hand-curated patterns for v1 of the rare-command detector (S20). Each
 * entry is a substring/regex match against a Bash tool_use input's
 * `command` field, plus the family the match belongs to. The family is
 * carried into the evidence so the UI/calibration can see which class of
 * recovery is firing.
 *
 * Negative-lookaheads matter where read-only inspection variants share
 * the keyword with a state-changing form — e.g. `git stash list` and
 * `git stash show` are checks, not recovery, and shouldn't fire.
 */
const RARE_COMMAND_PATTERNS: ReadonlyArray<{
  pattern: RegExp
  family: string
}> = [
  // git recovery / archaeology
  { pattern: /\bgit\s+reflog(?!\s+show)\b/u, family: 'git-recovery' },
  { pattern: /\bgit\s+fsck\b/u, family: 'git-recovery' },
  { pattern: /\bgit\s+stash(?!\s+(list|show))\b/u, family: 'git-state' },
  { pattern: /\bgit\s+reset\s+--hard\b/u, family: 'git-recovery' },
  { pattern: /\bgit\s+filter-branch\b/u, family: 'git-recovery' },
  { pattern: /\bgit\s+cat-file\b/u, family: 'git-archaeology' },
  { pattern: /\bgit\s+checkout-index\b/u, family: 'git-archaeology' },
  { pattern: /\bgit\s+update-ref\b/u, family: 'git-recovery' },
  { pattern: /\bgit\s+cherry-pick\s+--abort\b/u, family: 'git-recovery' },
  // process recovery
  { pattern: /\bkill\s+-9\b/u, family: 'process-recovery' },
  { pattern: /\bpkill\b/u, family: 'process-recovery' },
  // dependency desperation
  { pattern: /--force-reinstall\b/u, family: 'dep-desperation' },
  { pattern: /--legacy-peer-deps\b/u, family: 'dep-desperation' },
  { pattern: /\brm\s+-rf\s+node_modules\b/u, family: 'dep-desperation' },
  { pattern: /\brm\s+-fr\s+node_modules\b/u, family: 'dep-desperation' },
  { pattern: /\brimraf\b/u, family: 'dep-desperation' },
  // investigation deep dives
  { pattern: /\bstrace\b/u, family: 'investigation' },
  { pattern: /\bdtruss\b/u, family: 'investigation' },
  { pattern: /\blsof\b/u, family: 'investigation' },
]

/**
 * Minimal local shape for a Claude API `tool_use` content block — enough for
 * the signal detectors to read the tool name and input. We don't import the
 * Anthropic SDK type here because the engine only needs structural matching
 * (the {@link isToolUseBlock} predicate), and pulling in the SDK type would
 * add a cross-package dep this module doesn't otherwise need.
 */
interface ToolUseBlock {
  type: 'tool_use'
  id?: string
  name?: string
  input?: unknown
}

/**
 * Minimal local shape for a Claude API `tool_result` content block. Same
 * "structural-only, don't import SDK" rationale as {@link ToolUseBlock}.
 * The `is_error` flag distinguishes stderr-style results, which is what
 * the S3 (stderr-retry) detector keys on.
 */
interface ToolResultBlock {
  type: 'tool_result'
  tool_use_id?: string
  is_error?: boolean
  content?: unknown
}

/**
 * Type-narrowing predicate for {@link ToolUseBlock}. Returns true for any
 * object whose `type` field equals the literal `'tool_use'` — narrows
 * `unknown` to {@link ToolUseBlock} so downstream code can read `.name`
 * and `.input` without further checks.
 */
function isToolUseBlock(block: unknown): block is ToolUseBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_use'
  )
}

/**
 * Type-narrowing predicate for {@link ToolResultBlock}. Mirror of
 * {@link isToolUseBlock} for the result side.
 */
function isToolResultBlock(block: unknown): block is ToolResultBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'tool_result'
  )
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
 * Per-cluster state tracked by the S1 (duplicate-tool) detector. A cluster is
 * a chain of identical `(tool, input)` calls landing within
 * {@link DUPLICATE_TOOL_WINDOW_EVENTS} of each other. We hold one of these
 * per active key; once a signal has fired we keep mutating `count` on
 * follow-on hits so the UI shows the final cluster size, not just the
 * snapshot at fire-time.
 */
interface ClusterState {
  toolName: string
  lastIndex: number
  startUuid: string | null
  count: number
  /** When the cluster has fired, this is the live signal whose call count
   *  we mutate on every additional hit so the UI reflects the final size. */
  signal: StruggleSignalEvent | null
}

/**
 * Rolling-window dedup: fires once per *contiguous* cluster of identical
 * `(tool, input)` calls. A cluster is a chain where each repeat lands within
 * {@link DUPLICATE_TOOL_WINDOW_EVENTS} of the previous one. The same key can
 * fire multiple times in a session if separate retry bursts happen far
 * apart.
 *
 * This replaces v1's whole-session dedup, which conflated "two identical
 * Bash calls 4 hours apart" with "tight retry loop" — the former is noise,
 * the latter is the signal we actually care about.
 */
function detectDuplicateTools(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  const active = new Map<string, ClusterState>()
  const signals: StruggleSignalEvent[] = []

  for (let eventIndex = 0; eventIndex < events.length; eventIndex++) {
    const event = events[eventIndex]
    if (!event) continue
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      const toolName = block.name
      if (typeof toolName !== 'string' || toolName.length === 0) continue
      const key = toolCallKey(toolName, block.input)
      const cluster = active.get(key)
      const withinWindow =
        cluster !== undefined &&
        eventIndex - cluster.lastIndex <= DUPLICATE_TOOL_WINDOW_EVENTS
      if (cluster !== undefined && withinWindow) {
        cluster.count += 1
        cluster.lastIndex = eventIndex
        if (cluster.signal === null) {
          const signal: StruggleSignalEvent = {
            kind: 'duplicate-tool',
            uuid: cluster.startUuid,
            evidence: {
              kind: 'duplicate-tool',
              toolName: cluster.toolName,
              inputHash: key,
              calls: cluster.count,
            },
          }
          signals.push(signal)
          cluster.signal = signal
        } else if (cluster.signal.evidence.kind === 'duplicate-tool') {
          cluster.signal.evidence.calls = cluster.count
        }
      } else {
        active.set(key, {
          toolName,
          lastIndex: eventIndex,
          startUuid: event.uuid ?? null,
          count: 1,
          signal: null,
        })
      }
    }
  }

  return signals
}

/**
 * S3 stderr-retry — fires when a tool errors and the same tool is invoked
 * again within {@link STDERR_RETRY_WINDOW_EVENTS}. The retry pattern matters
 * because a bare error count (S2) treats "one failing call we moved past"
 * and "an agent hammering the same broken tool" identically; S3 catches the
 * second.
 *
 * Resolution requires mapping tool_use_id → tool name, since tool_result
 * blocks don't carry the name directly. We do a single pre-pass to build
 * that index, then walk a second time to detect retries.
 */
function detectStderrRetry(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  const toolNameByUseId = new Map<string, string>()
  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      if (typeof block.id !== 'string' || typeof block.name !== 'string') {
        continue
      }
      toolNameByUseId.set(block.id, block.name)
    }
  }

  const signals: StruggleSignalEvent[] = []
  for (let errorIndex = 0; errorIndex < events.length; errorIndex++) {
    const event = events[errorIndex]
    if (!event) continue
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolResultBlock(block)) continue
      if (block.is_error !== true) continue
      const toolUseId = block.tool_use_id
      if (typeof toolUseId !== 'string') continue
      const toolName = toolNameByUseId.get(toolUseId)
      if (!toolName) continue

      let retries = 0
      const limit = Math.min(
        events.length,
        errorIndex + 1 + STDERR_RETRY_WINDOW_EVENTS,
      )
      for (let i = errorIndex + 1; i < limit; i++) {
        const next = events[i]
        if (!next) continue
        const nextContent = next.message?.content
        if (!Array.isArray(nextContent)) continue
        for (const nextBlock of nextContent) {
          if (!isToolUseBlock(nextBlock)) continue
          if (nextBlock.name === toolName) retries += 1
        }
      }
      if (retries === 0) continue
      signals.push({
        kind: 'stderr-retry',
        uuid: event.uuid ?? null,
        evidence: {
          kind: 'stderr-retry',
          toolName,
          retriesWithinWindow: retries,
        },
      })
    }
  }
  return signals
}

/**
 * Minimal local shape for a Claude API `thinking` content block. The S4
 * (thinking-spike) detector compares signature lengths across blocks, so
 * we only need to see `signature` structurally. Same "don't import SDK
 * type" rationale as {@link ToolUseBlock}.
 */
interface ThinkingBlock {
  type: 'thinking'
  thinking?: unknown
  signature?: unknown
}

/**
 * Type-narrowing predicate for {@link ThinkingBlock}. Mirror of
 * {@link isToolUseBlock} for the thinking content block kind.
 */
function isThinkingBlock(block: unknown): block is ThinkingBlock {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as { type?: unknown }).type === 'thinking'
  )
}

/** Bytes the signature consumes when serialized — proxy for thinking depth. */
function thinkingSignatureBytes(event: StruggleSourceEvent): number {
  const content = event.message?.content
  if (!Array.isArray(content)) return 0
  let total = 0
  for (const block of content) {
    if (!isThinkingBlock(block)) continue
    const signature = block.signature
    if (typeof signature === 'string') total += signature.length
  }
  return total
}

/**
 * S4 thinking-spike — fires when an error is followed (within
 * {@link THINKING_SPIKE_LOOKAHEAD_EVENTS}) by an assistant turn whose
 * thinking signature is more than {@link THINKING_SPIKE_MULTIPLE}× the
 * session-wide mean. Captures the "long reasoning burst after stderr"
 * pattern — agent stops to think hard about why something broke.
 *
 * Needs a session baseline, so we run a pre-pass to compute the mean
 * signature length across all assistant turns that carry one.
 */
function detectThinkingSpike(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  let totalBytes = 0
  let totalCount = 0
  for (const event of events) {
    if (event.message?.role !== 'assistant') continue
    const bytes = thinkingSignatureBytes(event)
    if (bytes === 0) continue
    totalBytes += bytes
    totalCount += 1
  }
  if (totalCount === 0) return []
  const mean = totalBytes / totalCount
  const threshold = Math.max(
    THINKING_SPIKE_MIN_BYTES,
    mean * THINKING_SPIKE_MULTIPLE,
  )

  const signals: StruggleSignalEvent[] = []
  for (let errorIndex = 0; errorIndex < events.length; errorIndex++) {
    const event = events[errorIndex]
    if (!event) continue
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    let hasError = false
    for (const block of content) {
      if (!isToolResultBlock(block)) continue
      if (block.is_error === true) {
        hasError = true
        break
      }
    }
    if (!hasError) continue

    const limit = Math.min(
      events.length,
      errorIndex + 1 + THINKING_SPIKE_LOOKAHEAD_EVENTS,
    )
    for (let i = errorIndex + 1; i < limit; i++) {
      const next = events[i]
      if (!next || next.message?.role !== 'assistant') continue
      const bytes = thinkingSignatureBytes(next)
      if (bytes === 0) continue
      // Take the first thinking-carrying assistant event after the error —
      // either it spikes or it doesn't; later events would be separate
      // reasoning bursts and outside the "immediate" framing of S4.
      if (bytes > threshold) {
        signals.push({
          kind: 'thinking-spike',
          uuid: next.uuid ?? null,
          evidence: {
            kind: 'thinking-spike',
            spikeBytes: bytes,
            baselineBytes: Math.round(mean),
          },
        })
      }
      break
    }
  }
  return signals
}

/**
 * S19 time-gap — wall-clock gap between an assistant `tool_use` and the
 * next user record exceeds {@link TIME_GAP_THRESHOLD_SECONDS}. Long gaps
 * usually mean either a slow tool (Bash blocking on something), a network
 * stall, or the user walking away from an `AskUserQuestion`. Either is
 * worth surfacing on the triage list — they all suspend forward progress.
 */
function detectTimeGap(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  const signals: StruggleSignalEvent[] = []
  const thresholdMs = TIME_GAP_THRESHOLD_SECONDS * 1000

  for (let eventIndex = 0; eventIndex < events.length; eventIndex++) {
    const event = events[eventIndex]
    if (!event) continue
    if (event.message?.role !== 'assistant') continue
    const timestampMs = event.ts_ms
    if (typeof timestampMs !== 'number') continue
    const content = event.message?.content
    if (!Array.isArray(content)) continue

    let toolName: string | null = null
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      if (typeof block.name === 'string') {
        toolName = block.name
        break
      }
    }
    if (toolName === null) continue

    for (
      let followIndex = eventIndex + 1;
      followIndex < events.length;
      followIndex++
    ) {
      const next = events[followIndex]
      if (!next) continue
      if (next.message?.role !== 'user') continue
      const nextTs = next.ts_ms
      if (typeof nextTs !== 'number') break
      const gapMs = nextTs - timestampMs
      if (gapMs >= thresholdMs) {
        signals.push({
          kind: 'time-gap',
          uuid: event.uuid ?? null,
          evidence: {
            kind: 'time-gap',
            toolName,
            gapSeconds: Math.round(gapMs / 1000),
          },
        })
      }
      break
    }
  }
  return signals
}

/**
 * S6 plan-mode-no-exit — counts \`plan_mode\` attachments and subtracts
 * \`plan_mode_exit\` attachments. If the net is positive the agent entered
 * plan mode and never explicitly exited before the session window ended.
 * Fires once with the net count as evidence; doesn't fire if every entry
 * has a matching exit.
 */
function detectPlanModeNoExit(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  let entries = 0
  let exits = 0
  let firstEntryUuid: string | null = null
  for (const event of events) {
    if (event.type !== 'attachment') continue
    const attachmentType = event.attachment?.type
    if (attachmentType === 'plan_mode') {
      entries += 1
      if (firstEntryUuid === null) firstEntryUuid = event.uuid ?? null
    } else if (attachmentType === 'plan_mode_exit') {
      exits += 1
    }
  }
  const unresolved = entries - exits
  if (unresolved <= 0) return []
  return [
    {
      kind: 'plan-mode-no-exit',
      uuid: firstEntryUuid,
      evidence: {
        kind: 'plan-mode-no-exit',
        unresolvedEntries: unresolved,
      },
    },
  ]
}

/**
 * S7 task-reminder — counts \`task_reminder\` attachments. Fires once when
 * the count crosses {@link TASK_REMINDER_MIN_FIRES}. Carries the total count
 * so the UI can show "agent was reminded 14 times" rather than a binary.
 */
function detectTaskReminder(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  let fires = 0
  let firstUuid: string | null = null
  for (const event of events) {
    if (event.type !== 'attachment') continue
    if (event.attachment?.type !== 'task_reminder') continue
    fires += 1
    if (firstUuid === null) firstUuid = event.uuid ?? null
  }
  if (fires < TASK_REMINDER_MIN_FIRES) return []
  return [
    {
      kind: 'task-reminder',
      uuid: firstUuid,
      evidence: { kind: 'task-reminder', fires },
    },
  ]
}

/**
 * S20 rare-command — scans `Bash` tool_use inputs for substrings matching
 * the curated {@link RARE_COMMAND_PATTERNS} list (recovery / archaeology /
 * desperation tooling). Fires once per session when ≥ {@link
 * RARE_COMMAND_MIN_MATCHES} matches accumulate, regardless of family.
 *
 * v1 uses a hand-curated list. The generalized principle — "deviation from
 * the agent's typical vocabulary" — eventually wants corpus-derived rarity
 * scores instead of a fixed list. That's a calibration follow-up.
 */
function detectRareCommand(
  events: readonly StruggleSourceEvent[],
): StruggleSignalEvent[] {
  const families = new Set<string>()
  const examples: string[] = []
  let matches = 0
  let firstUuid: string | null = null

  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (!isToolUseBlock(block)) continue
      if (block.name !== 'Bash') continue
      const input = block.input as { command?: unknown } | undefined
      const command = input?.command
      if (typeof command !== 'string' || command.length === 0) continue
      // Collect all matching families for this command so compound lines like
      // `git stash && rm -rf node_modules` record both families in evidence.
      // The command still counts as one match regardless of how many patterns
      // it hits — this separates family collection from match counting.
      const matchingFamilies = RARE_COMMAND_PATTERNS.filter(({ pattern }) =>
        pattern.test(command),
      ).map(({ family }) => family)
      if (matchingFamilies.length === 0) continue
      matches += 1
      for (const family of matchingFamilies) families.add(family)
      if (firstUuid === null) firstUuid = event.uuid ?? null
      if (examples.length < RARE_COMMAND_EXAMPLE_LIMIT) {
        examples.push(command.slice(0, RARE_COMMAND_EXAMPLE_MAX_LENGTH))
      }
    }
  }

  if (matches < RARE_COMMAND_MIN_MATCHES) return []
  return [
    {
      kind: 'rare-command',
      uuid: firstUuid,
      evidence: {
        kind: 'rare-command',
        families: [...families].sort(),
        matches,
        examples,
      },
    },
  ]
}

/**
 * S5 detector — fires when {@link OUTPUT_COLLAPSE_MIN_RUN} or more consecutive
 * assistant turns have `output_tokens` below
 * {@link OUTPUT_COLLAPSE_TOKEN_THRESHOLD}. A collapse usually means the agent
 * has stopped producing meaningful output (terse one-liners, "ok", etc.) which
 * correlates with the agent losing the thread or hitting a refusal loop. The
 * anchor uuid is the first low-token turn in the run, so the UI can highlight
 * where the collapse began rather than where it finally crossed the threshold.
 */
function detectOutputCollapse(
  events: readonly StruggleSourceEvent[],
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
  events: readonly StruggleSourceEvent[],
): StruggleScore {
  const byKind: Record<StruggleSignalKind, number> = {
    'duplicate-tool': 0,
    'output-collapse': 0,
    'stderr-retry': 0,
    'thinking-spike': 0,
    'time-gap': 0,
    'plan-mode-no-exit': 0,
    'task-reminder': 0,
    'rare-command': 0,
  }
  const raw: StruggleSignalEvent[] = [
    ...detectDuplicateTools(events),
    ...detectOutputCollapse(events),
    ...detectStderrRetry(events),
    ...detectThinkingSpike(events),
    ...detectTimeGap(events),
    ...detectPlanModeNoExit(events),
    ...detectTaskReminder(events),
    ...detectRareCommand(events),
  ]

  // Match the `signal_labels (session_id, signal_kind, anchor_uuid)` PK
  // contract — one fire per (kind, anchor). Claude Code's JSONL transcript
  // re-writes events with the same uuid across resume/compact (different
  // `promptId`, same `uuid`); without this collapse step the detectors
  // would emit N fires for the same anchor and the labels table could only
  // judge one of them.
  const seen = new Set<string>()
  const all: StruggleSignalEvent[] = []
  for (const signal of raw) {
    const key = `${signal.kind}\0${signal.uuid ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    all.push(signal)
  }

  for (const signal of all) byKind[signal.kind] += 1
  let total = 0
  for (const kind of Object.keys(byKind) as StruggleSignalKind[]) {
    total += byKind[kind] * STRUGGLE_WEIGHTS[kind]
  }
  return { total, byKind, events: all }
}
