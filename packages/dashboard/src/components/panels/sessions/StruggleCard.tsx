import {
  computeStruggleScore,
  OUTPUT_COLLAPSE_TOKEN_THRESHOLD,
  SCORE_AMBER_THRESHOLD,
  SCORE_RED_THRESHOLD,
  type StruggleEvidence,
  type StruggleSignalEvent,
  type StruggleSignalKind,
} from '@magpie/core'
import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { usePageContext } from '@/components/pages/PageContext'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import {
  SESSION_CONVERSATION_LIMIT,
  useSessionConversation,
} from '@/hooks/useQueries'
import type { SessionEvent } from '@/lib/api'
import { shortenToolName } from '@/lib/format'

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

/** Tone classes + label for the headline score in the actions slot. */
interface ScoreTone {
  text: string
  label: string
}

/**
 * Maps a session's total struggle score onto a colour class and a plain-English
 * label (quiet / elevated / high) so the headline reads as a traffic-light
 * status rather than a bare number.
 */
function scoreTone(total: number): ScoreTone {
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
 * Picks the top-N evidence rows: ranks duplicate-tool clusters by call
 * count, then dedupes by tool name (or signal kind for non-tool kinds)
 * so a single hot tool with three clusters doesn't crowd out the rest
 * of the evidence list.
 */
function pickTopEvidence(
  signals: readonly StruggleSignalEvent[],
): StruggleSignalEvent[] {
  const ranked = signals.slice().sort((first, second) => {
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
}

/** Conversation response shape narrowed to the events the body needs. */
interface ConversationEventsData {
  events: readonly SessionEvent[]
}

/** Headline total-score block rendered in MagpieCard's actions slot. */
function ScoreActions({
  total,
  tone,
}: {
  total: number
  tone: ScoreTone
}): React.ReactElement {
  return (
    <div className="text-right">
      <span className={`font-semibold text-2xl tabular-nums ${tone.text}`}>
        {total}
      </span>
      <span className="ml-2 font-mono text-muted-foreground text-xs uppercase tracking-widest">
        {tone.label}
      </span>
    </div>
  )
}

/** Body of the loaded card: per-kind tallies + top-evidence list. */
function StruggleCardBody({
  data,
}: {
  data: ConversationEventsData
}): React.ReactElement {
  const score = computeStruggleScore(data.events)
  if (score.total === 0) {
    return <EmptyState message="No signals detected." />
  }
  const tone = scoreTone(score.total)
  const topEvidence = pickTopEvidence(score.events)

  return (
    <>
      <ul className="space-y-2 font-mono text-xs">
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
          <div className="mb-1 font-mono text-muted-foreground text-xs uppercase tracking-widest">
            Top evidence
          </div>
          <ul className="space-y-1 font-mono text-muted-foreground text-xs">
            {topEvidence.map((signal, signalIndex) => (
              <li
                key={`${signal.kind}-${signal.uuid ?? signalIndex}`}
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
  )
}

/**
 * Per-session struggle-detector readout. Runs the engine in
 * {@link computeStruggleScore} over the session's events and surfaces
 * the resulting signals + total score. Drives the "is this session
 * stuck" triage signal on `/sessions/$id`.
 *
 * Self-fetching — owns its `useSessionConversation` call so the panel
 * can sit inside a {@link MagpieCardGrid} without the route having to
 * thread `events` props down. TanStack Query dedupes the call with
 * the route's matching subscription.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function StruggleCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped: sessionId comes from the page's PageProvider (#338), not a
  // prop, so the registry places this card by id alone.
  const sessionId = usePageContext().sessionId ?? ''
  const query = useSessionConversation(sessionId, SESSION_CONVERSATION_LIMIT)
  const { data } = query

  // Pre-compute the headline score so the chrome's actions slot can
  // render the total + tone without re-walking the events again from
  // the body. Body still does its own walk (different shape — needs
  // byKind + signal list), but the score.total bit is small enough
  // that the double walk is fine; the bigger win is keeping the
  // actions-slot signal visible while the body lays out.
  const score = data ? computeStruggleScore(data.events) : null
  const actions = score ? (
    <ScoreActions total={score.total} tone={scoreTone(score.total)} />
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Struggle"
      actions={actions}
      defaultColSpan={3}
      defaultRowSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="struggle">
        {(loaded: ConversationEventsData): React.ReactElement => (
          <StruggleCardBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
