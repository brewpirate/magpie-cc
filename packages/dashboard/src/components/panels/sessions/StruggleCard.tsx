import { useMemo } from 'react'
import type { SessionEvent } from '@/lib/api'
import { shortenToolName } from '@/lib/format'
import {
  computeStruggleScore,
  OUTPUT_COLLAPSE_TOKEN_THRESHOLD,
  type StruggleSignalEvent,
  type StruggleSignalKind,
} from '@helios/core'

/**
 * Surfaces three struggle signals (duplicate tool calls, tool errors,
 * output-token collapse) and a composite score for the current session.
 * Engine lives in `@/lib/struggle`; this component is pure presentation.
 *
 * No interaction in v1 — the value is the at-a-glance glance, not a
 * drill-down. If the surface earns clicks, evidence rows can become links
 * to the events log later.
 */
export interface StruggleCardProps {
  events: readonly SessionEvent[]
}

const SIGNAL_LABEL: Record<StruggleSignalKind, string> = {
  'duplicate-tool': 'Duplicate tool calls',
  'tool-error': 'Tool errors',
  'output-collapse': 'Output-token collapse',
  'stderr-retry': 'Stderr-then-retry',
}

const SCORE_AMBER_THRESHOLD = 3
const SCORE_RED_THRESHOLD = 8

const EVIDENCE_DISPLAY_LIMIT = 3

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

function summarizeEvidence(signal: StruggleSignalEvent): string {
  if (signal.evidence.kind === 'duplicate-tool') {
    return `${shortenToolName(signal.evidence.toolName)} × ${signal.evidence.calls}`
  }
  if (signal.evidence.kind === 'tool-error') {
    return signal.evidence.snippet.length > 0
      ? signal.evidence.snippet
      : 'tool_result error'
  }
  if (signal.evidence.kind === 'stderr-retry') {
    return `${shortenToolName(signal.evidence.toolName)} retried after error (${signal.evidence.retriesWithinWindow}×)`
  }
  return `${signal.evidence.consecutiveTurns} turns < ${OUTPUT_COLLAPSE_TOKEN_THRESHOLD} tokens`
}

export function StruggleCard({ events }: StruggleCardProps) {
  const score = useMemo(() => computeStruggleScore(events), [events])
  const tone = scoreTone(score.total)

  const topEvidence = useMemo(() => {
    // Rank signals by "size" (call count for duplicates, 1 for everything
    // else), then dedup by tool name so a single hot tool with three
    // clusters doesn't crowd out the rest of the evidence list.
    const ranked = score.events.slice().sort((a, b) => {
      const aSize = a.evidence.kind === 'duplicate-tool' ? a.evidence.calls : 1
      const bSize = b.evidence.kind === 'duplicate-tool' ? b.evidence.calls : 1
      return bSize - aSize
    })
    const seenTools = new Set<string>()
    const picked: StruggleSignalEvent[] = []
    for (const signal of ranked) {
      let toolKey: string
      if (signal.evidence.kind === 'duplicate-tool') {
        toolKey = `dup:${signal.evidence.toolName}`
      } else if (signal.evidence.kind === 'stderr-retry') {
        toolKey = `retry:${signal.evidence.toolName}`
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
                    title={summarizeEvidence(signal)}
                  >
                    {summarizeEvidence(signal)}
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

function CardKicker({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}
