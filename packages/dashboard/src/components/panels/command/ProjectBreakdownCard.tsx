import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { EmptyState } from '@/components/ui/Skeleton'
import { useSessionsByProject } from '@/hooks/useQueries'
import { shortCwd } from '@/lib/format'
import type { ObsByProjectResponse, StandardRange } from '@/lib/schemas'

/**
 * Local alias so the component prop reads as `range: Range`; the
 * shared StandardRange in @helios/core is the source of truth for
 * the preset values.
 */
type Range = StandardRange

/** Body of the loaded card: per-project bar chart. */
function ProjectBreakdownBody({
  data,
}: {
  data: ObsByProjectResponse
}): React.ReactElement {
  const projects = data.projects ?? []
  if (projects.length === 0) return <EmptyState message="No sessions" />
  const totalTokens = projects.reduce(
    (sum, project) => sum + (project.effective_tokens ?? 0),
    0,
  )
  return (
    <div className="space-y-2">
      {projects.map((project) => {
        const name = shortCwd(project.cwd)
        // `effective_tokens` is nullable on the wire (sessions with
        // no recorded tokens come back as null); coalesce to 0 so
        // the percentage math doesn't NaN.
        const projectTokens = project.effective_tokens ?? 0
        const pct =
          totalTokens > 0 ? Math.round((projectTokens / totalTokens) * 100) : 0
        return (
          <div key={project.cwd} className="flex items-center gap-2">
            <span
              className="flex-1 truncate font-mono text-muted-foreground text-xs"
              title={project.cwd}
            >
              {name}
            </span>
            <span className="font-mono text-muted-foreground text-xs">
              {project.session_count}s
            </span>
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="w-7 text-right font-mono text-muted-foreground text-xs">
              {pct}%
            </span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Horizontal bar chart of token usage by project directory.
 * Composes the Magpie card system: {@link MagpieCard} owns chrome,
 * {@link MagpieQueryCard} owns lifecycle.
 */
export function ProjectBreakdownCard(
  props: { id: string; range: Range } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, range, ...gridProps } = props
  // `useSessionsByProject` now returns `UseQueryResult<ObsByProjectResponse, Error>`
  // — `api.sessionsByProject` parses against `ObsByProjectResponseSchema` at
  // the API boundary (per `zod-schemas.md`) so the body's render-prop sees
  // typed data without a cast.
  const query = useSessionsByProject(range)

  return (
    <MagpieCard id={id} title="Projects" defaultColSpan={4} {...gridProps}>
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="project breakdown" />
        )}
      >
        {(loaded: ObsByProjectResponse): React.ReactElement => (
          <ProjectBreakdownBody data={loaded} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
