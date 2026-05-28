import {
  computeStruggleScore,
  OUTPUT_COLLAPSE_TOKEN_THRESHOLD,
  SCORE_AMBER_THRESHOLD,
  SCORE_RED_THRESHOLD,
  type StruggleEvidence,
  type StruggleSignalEvent,
  type StruggleSignalKind,
} from '@helios/core'
import type React from 'react'
import { useMemo } from 'react'
import type { SessionEvent } from '@/lib/api'
import { shortenToolName } from '@/lib/format'

/**
 * Surfaces struggle signals and a composite score for the current session.
 * Engine lives in `@helios/core`; this component is pure presentation.
 *
 * Top-evidence list is intentionally compressed: signals are sorted by
 * "size" (call count for duplicates, 1 otherwise) and then deduped by tool
 * name for duplicate/retry signals, and by kind for the rest. That means a
 * session with 10 distinct tool errors shows one summary row, not ten —
 * the per-kind count row above already carries the "10" so the evidence
 * list stays diverse. Drill-down to individual events is a follow-up.
 */
export interface StruggleCardProps {
  events: readonly SessionEvent[]
}

/** Human-readable labels for each {@link StruggleSignalKind}. Centralised here so the card and any future evidence panels render the same wording. */
export const SIGNAL_LABEL: Record<StruggleSignalKind, string> = {
  'duplicate-tool': 'Duplicate tool calls',
  'output-collapse': 'Output-token collapse',
  'stderr-retry': 'Stderr-then-retry',
  'thinking-spike': 'Thinking spike after error',
  'time-gap': 'Long time-to-reply gap',
  'plan-mode-no-exit': 'Plan mode entered without exit',
  'task-reminder': 'Task reminders fired',
  'rare-command': 'Rare-command vocabulary',
}

/** How many evidence rows the card shows before collapsing the rest. */
const EVIDENCE_DISPLAY_LIMIT = 3

/**
 * Maps a session's total struggle score onto a colour class and a plain-English
 * label (quiet / elevated / high) so the headline reads as a traffic-light
 * status rather than a bare number.
 */
function scoreTone(total: number): {
  text: string
  label: string
} {
  if (total >= SCORE_RED_THRESHOLD) {
    return { text: 'text-status-red', label: 'high' }
  }
  if (total >= SCORE_AMBER_THRESHOLD) {
    return { text: 'text-status-amber', label: 'elevated' }
  }
  return { text: 'text-status-green', label: 'quiet' }
}

/**
 * Render a one-line summary of a signal's evidence, suitable for an
 * evidence-list row. Accepts the {@link StruggleEvidence} discriminated
 * union directly so both per-fire surfaces (this card's top-evidence list
 * and the granular SignalEvidence panel) can call it without synthesising
 * a wrapper StruggleSignalEvent.
 */
export function summarizeEvidence(evidence: StruggleEvidence): string {
  if (evidence.kind === 'duplicate-tool') {
    return `${shortenToolName(evidence.toolName)} × ${evidence.calls}`
  }
  if (evidence.kind === 'stderr-retry') {
    return `${shortenToolName(evidence.toolName)} retried after error (${evidence.retriesWithinWindow}×)`
  }
  if (evidence.kind === 'thinking-spike') {
    return `${evidence.spikeBytes}B thinking vs ${evidence.baselineBytes}B avg`
  }
  if (evidence.kind === 'time-gap') {
    const toolLabel =
      evidence.toolName === null ? 'tool' : shortenToolName(evidence.toolName)
    return `${toolLabel} waited ${evidence.gapSeconds}s for reply`
  }
  if (evidence.kind === 'plan-mode-no-exit') {
    return `${evidence.unresolvedEntries} plan entr${evidence.unresolvedEntries === 1 ? 'y' : 'ies'} without exit`
  }
  if (evidence.kind === 'task-reminder') {
    return `task reminder × ${evidence.fires}`
  }
  if (evidence.kind === 'rare-command') {
    return `${evidence.matches} rare cmd${evidence.matches === 1 ? '' : 's'} (${evidence.families.join(', ')})`
  }
  return `${evidence.consecutiveTurns} turns < ${OUTPUT_COLLAPSE_TOKEN_THRESHOLD} tokens`
}

/**
 * Per-session struggle-detector readout. Runs the engine in
 * {@link computeStruggleScore} over the session's events and surfaces
 * the resulting signals + total score. Drives the "is this session
 * stuck" triage signal on `/sessions/$id`.
 */
export function StruggleCard({
  events,
}: StruggleCardProps): React.ReactElement {
  const score = useMemo(() => computeStruggleScore(events), [events])
  const tone = scoreTone(score.total)

  const topEvidence = useMemo(() => {
    // Rank signals by "size" (call count for duplicates, 1 for everything
    // else), then dedup by tool name so a single hot tool with three
    // clusters doesn't crowd out the rest of the evidence list.
    const ranked = score.events.slice().sort((first, second) => {
      const firstSize =
        first.evidence.kind === 'duplicate-tool' ? first.evidence.calls : 1
      const secondSize =
        second.evidence.kind === 'duplicate-tool' ? second.evidence.calls : 1
      return secondSize - firstSize
    })
    const seenTools = new Set<string>()
    const picked: StruggleSignalEvent[] = []
    for (const signal of ranked) {
      let toolKey: string
      if (signal.evidence.kind === 'duplicate-tool') {
        toolKey = `dup:${signal.evidence.toolName}`
      } else if (signal.evidence.kind === 'stderr-retry') {
        toolKey = `retry:${signal.evidence.toolName}`
      } else if (signal.evidence.kind === 'time-gap') {
        toolKey = `gap:${signal.evidence.toolName ?? 'unknown'}`
      } else {
        toolKey = signal.kind
      }
      if (seenTools.has(toolKey)) continue
      seenTools.add(toolKey)
      picked.push(signal)
      if (picked.length >= EVIDENCE_DISPLAY_LIMIT) break
    }
    return picked
  }, [score.events])

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <CardKicker>Struggle</CardKicker>
      {score.total === 0 ? (
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No signals detected.
        </p>
      ) : (
        <>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`font-semibold text-2xl tabular-nums ${tone.text}`}
            >
              {score.total}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
              {tone.label}
            </span>
          </div>

          <ul className="mt-3 space-y-2 font-mono text-xs">
            {(Object.keys(SIGNAL_LABEL) as StruggleSignalKind[]).map((kind) => {
              const count = score.byKind[kind]
              if (count === 0) return null
              return (
                <li key={kind} className="flex items-baseline justify-between">
                  <span className="truncate text-foreground">
                    {SIGNAL_LABEL[kind]}
                  </span>
                  <span className={`shrink-0 tabular-nums ${tone.text}`}>
                    {count}
                  </span>
                </li>
              )
            })}
          </ul>

          {topEvidence.length > 0 && (
            <div className="mt-3 border-border/50 border-t pt-3">
              <div className="mb-1 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
                Top evidence
              </div>
              <ul className="space-y-1 font-mono text-[11px] text-muted-foreground">
                {topEvidence.map((signal, index) => (
                  <li
                    key={`${signal.kind}-${signal.uuid ?? index}`}
                    className="truncate"
                    title={summarizeEvidence(signal.evidence)}
                  >
                    {summarizeEvidence(signal.evidence)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Small uppercase section label used as the card's heading kicker, kept local
 * so the struggle card's typography stays consistent with the other session
 * cards without importing a shared primitive.
 */
function CardKicker({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}
