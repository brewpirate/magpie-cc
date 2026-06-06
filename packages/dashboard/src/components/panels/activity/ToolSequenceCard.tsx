import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/Skeleton'
import { useToolSequences } from '@/hooks/useQueries'
import type { ToolSequencesResponse } from '@/lib/api'
import { shortId } from '@/lib/format'
import { usePageContext } from '@/components/pages/PageContext'

/** Body of the loaded card: top transitions list + thrashing-session callouts. */
function ToolSequenceBody({
  data,
}: {
  data: ToolSequencesResponse
}): React.ReactElement {
  const transitions = data.transitions ?? []
  const thrashing = data.thrashing_sessions ?? []
  if (transitions.length === 0) {
    return (
      <EmptyState
        message="No tool call data"
        detail="Run Claude Code to see sequences."
      />
    )
  }
  const maxCount = transitions[0]?.count ?? 1
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        {transitions.slice(0, 10).map((transition) => (
          <div
            key={`${transition.from}-${transition.to}`}
            className="flex items-center gap-2 text-xs"
          >
            <span className="w-40 shrink-0 truncate font-mono text-muted-foreground">
              {transition.from}
              <span className="text-muted-foreground">→</span>
              {transition.to}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{
                  width: `${Math.round((transition.count / maxCount) * 100)}%`,
                }}
              />
            </div>
            <span className="w-12 shrink-0 text-right font-mono text-muted-foreground">
              {transition.count.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
      {thrashing.length > 0 && (
        <div>
          <p className="kicker mb-1">Thrashing sessions ({thrashing.length})</p>
          <div className="space-y-1">
            {thrashing.slice(0, 5).map((thrashEntry) => (
              <div
                key={`${thrashEntry.session_id}-${thrashEntry.pair}`}
                className="flex items-center justify-between text-xs"
              >
                <span className="font-mono text-status-amber">
                  {thrashEntry.pair}
                </span>
                <span className="font-mono text-muted-foreground">
                  {shortId(thrashEntry.session_id)} ×{thrashEntry.cycles}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Activity-page panel ranking the most common tool→tool transition
 * pairs over the selected range plus any sessions exhibiting thrashing
 * (rapid back-and-forth between the same pair). Composes the Magpie
 * card system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function ToolSequenceCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Page-scoped (#338): range comes from the activity page's PageProvider.
  const { range } = usePageContext()
  const query = useToolSequences(range)
  const { data } = query
  // The "low sample (<100 calls)" warning lives in the actions slot so
  // the chrome carries the qualifier — operator can tell at a glance
  // that the numbers below are not statistically stable.
  const actions = data?.low_sample ? (
    <Badge color="amber">low sample (&lt;100 calls)</Badge>
  ) : null

  return (
    <MagpieCard
      id={id}
      title="Tool Sequences"
      actions={actions}
      defaultColSpan={12}
      defaultRowSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="tool sequences">
        {(loaded: ToolSequencesResponse): React.ReactElement => (
          <ToolSequenceBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
