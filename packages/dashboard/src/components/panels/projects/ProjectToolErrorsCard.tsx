import type React from 'react'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { useProjectCardScope } from './useProjectCardScope'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { mergeClassNames } from '@/components/ui/utils'
import { useProjectToolErrors } from '@/hooks/useQueries'
import { shortenToolName } from '@/lib/format'
import type {
  ProjectToolErrorRow,
  ProjectToolErrorsResponse,
} from '@/lib/schemas'
import { errorRateTone } from '@/lib/tone'

/**
 * Headline error-count + overall rate block rendered in MagpieCard's
 * actions slot. Tone-coded by the overall error rate so the chrome
 * carries the health signal even before the body's per-tool bars
 * render.
 */
function ErrorTotalsActions({
  totalErrors,
  overallRate,
}: {
  totalErrors: number
  overallRate: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p
        className={mergeClassNames(
          'text-display',
          errorRateTone(overallRate, 'text-status-green'),
        )}
      >
        {totalErrors}
      </p>
      <p className="mt-0.5 font-mono text-muted-foreground text-xs">
        errors · {(overallRate * 100).toFixed(1)}%
      </p>
    </div>
  )
}

/** Body of the loaded card: per-tool error-count bars. */
function ProjectToolErrorsBody({
  data,
}: {
  data: ProjectToolErrorsResponse
}): React.ReactElement {
  const tools = (data.tools ?? []) as ProjectToolErrorRow[]
  if (tools.length === 0) {
    return <EmptyState message="No tool errors in this range" />
  }
  const maxErrors = tools.reduce(
    (max, tool) => Math.max(max, tool.error_count),
    1,
  )
  return (
    <div className="space-y-2">
      {tools.map((tool) => (
        <div key={tool.tool_name} className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
            <span
              className="min-w-0 truncate text-foreground"
              title={tool.tool_name}
            >
              {shortenToolName(tool.tool_name)}
            </span>
            <span className="shrink-0 tabular-nums">
              <span className="text-foreground">{tool.error_count}</span>
              <span
                className={mergeClassNames(
                  'ml-2',
                  errorRateTone(tool.error_rate, 'text-muted-foreground'),
                )}
              >
                {(tool.error_rate * 100).toFixed(1)}%
              </span>
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-status-red/70"
              style={{
                width: `${((tool.error_count / maxErrors) * 100).toFixed(1)}%`,
              }}
            />
          </div>
          <div className="font-mono text-muted-foreground text-xs">
            {tool.total_calls.toLocaleString()} calls
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Projects-page panel ranking tools by error count for this project.
 * A rarely-used tool with a high error rate is buried in the
 * call-volume ranking — this panel surfaces it. Composes the Magpie
 * card system: {@link MagpieCard} owns chrome, {@link MagpieQueryCard}
 * owns lifecycle.
 */
export function ProjectToolErrorsCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  // Entity-scoped (#338): hash + range come from the project PageProvider.
  const { hash, range } = useProjectCardScope()
  const query = useProjectToolErrors(hash, range)
  const { data } = query

  const tools = (data?.tools ?? []) as ProjectToolErrorRow[]
  const totalErrors = tools.reduce((sum, tool) => sum + tool.error_count, 0)
  const totalCalls = tools.reduce((sum, tool) => sum + tool.total_calls, 0)
  const overallRate = totalCalls > 0 ? totalErrors / totalCalls : 0
  const subtitle = data
    ? `${tools.length} tool${tools.length === 1 ? '' : 's'} with errors · ${totalCalls.toLocaleString()} calls`
    : undefined
  const actions =
    data !== undefined ? (
      <ErrorTotalsActions totalErrors={totalErrors} overallRate={overallRate} />
    ) : null

  return (
    <MagpieCard
      id={id}
      title="Tool Errors"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={6}
      defaultRowSpan={8}
      {...gridProps}
    >
      <MagpieQueryCard query={query} errorLabel="tool errors">
        {(loaded: ProjectToolErrorsResponse): React.ReactElement => (
          <ProjectToolErrorsBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
