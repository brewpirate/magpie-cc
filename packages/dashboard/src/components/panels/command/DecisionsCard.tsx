import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { EmptyState, SkeletonCard } from '@/components/ui/Skeleton'
import { useDecisions } from '@/hooks/useQueries'
import { api } from '@/lib/api'
import { relTime } from '@/lib/format'

interface Decision {
  decision_id: string
  session_id: string
  prompt: string
  status: string
  created_at: string
  session_title: string | null
}

function DecisionRow({
  decision,
  onResolved,
}: {
  decision: Decision
  onResolved: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [answer, setAnswer] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    if (!answer.trim()) return
    setSaving(true)
    await api.answerDecision(decision.decision_id, answer)
    onResolved()
  }
  async function dismiss() {
    setSaving(true)
    await api.dismissDecision(decision.decision_id)
    onResolved()
  }

  return (
    <div className="overflow-hidden rounded-lg border border-status-amber/30 bg-status-amber/5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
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
          <textarea
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            rows={3}
            placeholder="Your answer…"
            className="w-full resize-none rounded-lg border border-border bg-muted px-3 py-2 text-foreground text-xs focus:border-primary/50 focus:outline-none"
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
 * Shows pending decisions from Claude sessions that require human input.
 * Allows answering or dismissing decisions inline.
 */
export function DecisionsCard() {
  const { data, isLoading } = useDecisions('pending')
  const { data: resolvedData } = useDecisions('answered')
  const [showResolved, setShowResolved] = useState(false)
  const qc = useQueryClient()

  const pending = (data?.decisions ?? []) as Decision[]
  const resolved = (resolvedData?.decisions ?? []) as Decision[]

  if (isLoading) return <SkeletonCard />

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>Decisions</CardTitle>
          {pending.length > 0 && <Badge color="amber">{pending.length}</Badge>}
        </div>
      </CardHeader>
      {pending.length === 0 && resolved.length === 0 ? (
        <EmptyState
          message="No pending decisions"
          detail="DECISION: markers in session output appear here."
        />
      ) : (
        <div className="mt-2 space-y-2">
          {pending.map((d) => (
            <DecisionRow
              key={d.decision_id}
              decision={d}
              onResolved={() =>
                qc.invalidateQueries({ queryKey: ['decisions'] })
              }
            />
          ))}
          {resolved.length > 0 && (
            <button
              type="button"
              onClick={() => setShowResolved((v) => !v)}
              className="mt-2 flex w-full items-center gap-1.5 border-border/40 border-t pt-2 text-muted-foreground text-xs transition-colors hover:text-muted-foreground"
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
            resolved.map((d) => (
              <div
                key={d.decision_id}
                className="rounded-lg bg-muted/50 px-3 py-2 opacity-60"
              >
                <p className="truncate text-muted-foreground text-xs">
                  {d.prompt}
                </p>
              </div>
            ))}
        </div>
      )}
    </Card>
  )
}
