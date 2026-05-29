import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useProjectTools } from '@/hooks/useQueries'
import { fmtDuration, shortenToolName } from '@/lib/format'
import type { ProjectToolsResponse } from '@/lib/schemas'
import { errorRateTone, latencyTone } from '@/lib/tone'

/** How many tools the card ranks; caps the list to the busiest few so the panel stays scannable. */
const TOP_TOOLS_COUNT = 10

/**
 * Headline call-count block rendered in MagpieCard's actions slot —
 * total calls across the ranked tools is the figure a viewer reads
 * first.
 */
function ToolCallsActions({
  totalCalls,
}: {
  totalCalls: number
}): React.ReactElement {
  return (
    <div className="text-right">
      <p className="font-bold font-mono text-3xl text-foreground tabular-nums leading-none">
        {totalCalls.toLocaleString()}
      </p>
      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
        calls
      </p>
    </div>
  )
}

/** Body of the loaded card: ranked per-tool bars + latency/error rows. */
function ProjectToolsBody({
  data,
}: {
  data: ProjectToolsResponse
}): React.ReactElement {
  const tools = (data.tools ?? []).slice(0, TOP_TOOLS_COUNT)
  if (tools.length === 0) {
    return <EmptyState message="No tool call data" />
  }
  const maxCalls = tools[0]?.call_count ?? 1
  return (
    <div className="space-y-1.5">
      {tools.map((tool, toolIndex) => (
        <div
          key={tool.tool_name}
          className="rounded-md px-2 py-1 transition-colors hover:bg-muted/40"
        >
          <div className="mb-1 flex items-baseline justify-between gap-2 font-mono text-xs">
            <span
              className="min-w-0 truncate text-foreground"
              title={tool.tool_name}
            >
              {shortenToolName(tool.tool_name)}
            </span>
            <span className="shrink-0 text-foreground tabular-nums">
              {tool.call_count.toLocaleString()}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                'h-full rounded-full',
                toolIndex === 0 ? 'bg-primary' : 'bg-secondary',
              )}
              style={{
                width: `${((tool.call_count / maxCalls) * 100).toFixed(1)}%`,
              }}
            />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 font-mono text-[10px] text-muted-foreground">
            <span className={latencyTone(tool.p95_ms)}>
              p95 {fmtDuration(tool.p95_ms)}
            </span>
            {tool.error_rate > 0 && (
              <span className={errorRateTone(tool.error_rate)}>
                {(tool.error_rate * 100).toFixed(1)}% err
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Projects-page panel ranking top {@link TOP_TOOLS_COUNT} tools by
 * call count for the project, with p95 latency and error rate per
 * row. Mirrors the main page `ToolLatencyCard` ranking but scoped to
 * a single cwd. Composes the Magpie card system: {@link MagpieCard}
 * owns chrome, {@link MagpieQueryCard} owns lifecycle.
 */
export function ProjectToolsCard(
  props: {
    id: string
    hash: string
    range: string
  } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, hash, range, ...gridProps } = props
  const query = useProjectTools(hash, range)
  const { data } = query

  const tools = (data?.tools ?? []).slice(0, TOP_TOOLS_COUNT)
  const totalCalls = tools.reduce((sum, tool) => sum + tool.call_count, 0)
  const top = tools[0]
  const subtitle = data
    ? `${tools.length} ranked` +
      (top ? ` · top: ${shortenToolName(top.tool_name)}` : '')
    : undefined
  const actions =
    data !== undefined ? <ToolCallsActions totalCalls={totalCalls} /> : null

  return (
    <MagpieCard
      id={id}
      title="Top Tools"
      subtitle={subtitle}
      actions={actions}
      defaultColSpan={2}
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="top tools" />
        )}
      >
        {(loaded: ProjectToolsResponse): React.ReactElement => (
          <ProjectToolsBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
