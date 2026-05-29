import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectSubagents } from '@/hooks/useQueries'
import { fmtTokens } from '@/lib/format'
import type {
  ProjectSubagentsResponse,
  ProjectSubagentTypeRow,
} from '@/lib/schemas'

/**
 * Headline invocation-count block rendered in MagpieCard's actions
 * slot. Total invocations + total tokens — what a viewer wants to see
 * before drilling into individual subagent types.
 */
function SubagentTotalsActions({
  totalCount,
  totalTokens,
}: {
  totalCount: number
  totalTokens: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {totalCount}
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        invocations · {fmtTokens(totalTokens)}
      </p>
    </div>
  )
}

/** Body of the loaded card: ranked subagent-type bars. */
function ProjectSubagentsBody({
  data,
}: {
  data: ProjectSubagentsResponse
}): React.ReactElement {
  const byType = (data.by_type ?? []) as ProjectSubagentTypeRow[]
  if (byType.length === 0) {
    return <EmptyState message="No subagent sessions in this range" />
  }
  const maxCount = byType.reduce((max, row) => Math.max(max, row.count), 1)
  return (
    <div className="space-y-1.5">
      {byType.map((row, rowIndex) => (
        <div
          key={row.agent_type}
          className="rounded-md px-2 py-1 transition-colors hover:bg-muted/40"
        >
          <div className="mb-1 flex items-baseline justify-between gap-2 font-mono text-xs">
            <span
              className="min-w-0 truncate text-foreground"
              title={row.agent_type}
            >
              {row.agent_type}
            </span>
            <span className="shrink-0 text-foreground tabular-nums">
              {row.count}×
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full',
                rowIndex === 0 ? 'bg-primary' : 'bg-secondary',
              )}
              style={{
                width: `${((row.count / maxCount) * 100).toFixed(1)}%`,
              }}
            />
          </div>
          <div className="mt-1 flex gap-x-3 font-mono text-[10px] text-muted-foreground">
            <span>{fmtTokens(row.avg_tokens)} avg</span>
            <span>{fmtTokens(row.total_tokens)} total</span>
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Projects-page panel ranking subagent-type invocations for the
 * project. Composes the Magpie card system: {@link MagpieCard} owns
 * chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function ProjectSubagentsCard(
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
  const query = useProjectSubagents(hash, range)
  const { data } = query

  const byType = (data?.by_type ?? []) as ProjectSubagentTypeRow[]
  const totalCount = data?.total_count ?? 0
  const totalTokens = byType.reduce((sum, row) => sum + row.total_tokens, 0)
  const top = byType[0]
  const subtitle = data
    ? `${byType.length} type${byType.length === 1 ? '' : 's'}` +
      (top ? ` · top: ${top.agent_type}` : '')
    : undefined
  const actions =
    data !== undefined ? (
      <SubagentTotalsActions
        totalCount={totalCount}
        totalTokens={totalTokens}
      />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Subagents"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="subagents" />
        )}
      >
        {(loaded: ProjectSubagentsResponse): React.ReactElement => (
          <ProjectSubagentsBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
