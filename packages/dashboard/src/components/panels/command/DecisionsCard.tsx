import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { Textarea } from '@/components/ui/Textarea'
import { useDecisions } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { relTime } from '@/lib/format'

/** Local shape for a decision (an agent's blocking question) as the decisions API returns it; kept inline because the card only displays these fields and doesn't re-cross a validated server boundary that would warrant a core schema. */
interface Decision {
  decision_id: string
  session_id: string
  prompt: string
  status: string
  created_at: string
  session_title: string | null
}

/** One pending-decision row on the command panel: shows the question an agent is blocked on and expands to an answer box, so an operator can unblock a waiting session inline without leaving the dashboard. */
function DecisionRow({
  decision,
  onResolved,
}: {
  decision: Decision
  onResolved: () => void
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)
  const [answer, setAnswer] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(): Promise<void> {
    if (!answer.trim()) return
    setSaving(true)
    await api.answerDecision(decision.decision_id, answer)
    onResolved()
  }
  async function dismiss(): Promise<void> {
    setSaving(true)
    await api.dismissDecision(decision.decision_id)
    onResolved()
  }

  return (
    <div className="overflow-hidden rounded-lg border border-status-amber/30 bg-status-amber/5">
      <button
        type="button"
        onClick={(): void => setExpanded((expanded) => !expanded)}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-status-amber/10"
      >
        {expanded ? (
          <ChevronDown
            size={13}
            className="mt-0.5 shrink-0 text-status-amber"
          />
        ) : (
          <ChevronRight
            size={13}
            className="mt-0.5 shrink-0 text-status-amber"
          />
        )}
        <span className="flex-1 truncate text-foreground text-xs">
          {decision.prompt}
        </span>
        <span className="shrink-0 text-muted-foreground text-xs">
          {relTime(decision.created_at)}
        </span>
      </button>
      {expanded && (
        <div className="space-y-2 px-3 pb-3">
          {decision.session_title && (
            <p className="text-muted-foreground text-xs">
              Session: {decision.session_title}
            </p>
          )}
          <Textarea
            value={answer}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>): void =>
              setAnswer(e.target.value)
            }
            rows={3}
            placeholder="Your answer…"
            className="resize-none text-xs"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={saving || !answer.trim()}
              className="flex-1 rounded-lg bg-primary/20 py-1.5 font-mono text-primary text-xs transition-colors hover:bg-primary/30 disabled:opacity-40"
            >
              Answer
            </button>
            <button
              type="button"
              onClick={dismiss}
              disabled={saving}
              className="rounded-lg bg-muted px-3 py-1.5 font-mono text-muted-foreground text-xs transition-colors hover:bg-border disabled:opacity-40"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Tasks-page card showing pending decisions from Claude sessions that
 * require human input. Allows answering or dismissing decisions inline.
 *
 * Lifecycle stays inline because the body owns local `showResolved`
 * state and the per-row `markRead`/`dismiss` mutations need
 * QueryClient access. Chrome (title + pending-count badge) sits in
 * {@link MagpieCard}.
 */
export function DecisionsCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const { data, isLoading } = useDecisions('pending')
  const { data: resolvedData } = useDecisions('answered')
  const [showResolved, setShowResolved] = useState(false)
  const qc = useQueryClient()

  const pending = (data?.decisions ?? []) as Decision[]
  const resolved = (resolvedData?.decisions ?? []) as Decision[]

  const pendingActions =
    pending.length > 0 ? <Badge color="amber">{pending.length}</Badge> : null

  return (
    <MagpieCard
      id={id}
      title="Decisions"
      actions={pendingActions}
      defaultColSpan={3}
      {...gridProps}
    >
      {isLoading && <SkeletonCard />}
      {!isLoading && pending.length === 0 && resolved.length === 0 && (
        <EmptyState
          message="No pending decisions"
          detail="DECISION: markers in session output appear here."
        />
      )}
      {!isLoading && (pending.length > 0 || resolved.length > 0) && (
        <div className="space-y-2">
          {pending.map((decision) => (
            <DecisionRow
              key={decision.decision_id}
              decision={decision}
              onResolved={(): void => {
                void qc.invalidateQueries({ queryKey: ['decisions'] })
              }}
            />
          ))}
          {resolved.length > 0 && (
            <button
              type="button"
              onClick={(): void => setShowResolved((shown) => !shown)}
              className="mt-2 flex w-full items-center gap-1.5 border-border/40 border-t pt-2 text-muted-foreground text-xs transition-colors hover:text-foreground"
            >
              {showResolved ? (
                <ChevronDown size={13} />
              ) : (
                <ChevronRight size={13} />
              )}
              {resolved.length} resolved
            </button>
          )}
          {showResolved &&
            resolved.map((decision) => (
              <div
                key={decision.decision_id}
                className="rounded-lg bg-muted/50 px-3 py-2 opacity-60"
              >
                <p className="truncate text-muted-foreground text-xs">
                  {decision.prompt}
                </p>
              </div>
            ))}
        </div>
      )}
    </MagpieCard>
  )
}
