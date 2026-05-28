import { createFileRoute } from '@tanstack/react-router'
import type { RangePreset } from '@/lib/schemas'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type React from 'react'
import { useEffect, useState } from 'react'
import { ProjectCacheCard } from '@/components/panels/projects/ProjectCacheCard'
import { ProjectHeader } from '@/components/panels/projects/ProjectHeader'
import { ProjectKpiStrip } from '@/components/panels/projects/ProjectKpiStrip'
import { ProjectMemoryCard } from '@/components/panels/projects/ProjectMemoryCard'
import { ProjectModelsCard } from '@/components/panels/projects/ProjectModelsCard'
import { ProjectSessionsCard } from '@/components/panels/projects/ProjectSessionsCard'
import { ProjectSubagentsCard } from '@/components/panels/projects/ProjectSubagentsCard'
import { ProjectTimeline } from '@/components/panels/projects/ProjectTimeline'
import { ProjectTokenTrendCard } from '@/components/panels/projects/ProjectTokenTrendCard'
import { ProjectToolErrorsCard } from '@/components/panels/projects/ProjectToolErrorsCard'
import { ProjectToolsCard } from '@/components/panels/projects/ProjectToolsCard'
import { Card } from '@/components/ui/Card'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'
import { lastProjectHash, projectMemoryOpen } from '@/lib/storage-keys'

/** The time window over which this project's detail stats are aggregated;
 *  includes `'all'` since a single project's history is bounded. */
type ProjectRange = RangePreset
/** Columns the project's session table can be ordered by. */
type SortKey = 'recent' | 'tokens' | 'cost' | 'errors' | 'sessions'

/** Range presets accepted by the `/projects/$hash` search param; anything else
 *  falls back to the persisted range or `7d`. */
const VALID_RANGES: ProjectRange[] = ['today', '24h', '7d', '30d', 'all']
/** Sort keys the project session table accepts; anything else falls back to
 *  `recent`. */
const VALID_SORTS: SortKey[] = [
  'recent',
  'tokens',
  'cost',
  'errors',
  'sessions',
]

export const Route = createFileRoute('/projects/$hash')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as ProjectRange)
      ? (search.range as ProjectRange)
      : (getPersistedRange(VALID_RANGES) ?? ('7d' as const)),
    sort: VALID_SORTS.includes(search.sort as SortKey)
      ? (search.sort as SortKey)
      : ('recent' as const),
  }),
  component: ProjectDetailPage,
})

/**
 * Renders the `/projects/$hash` detail screen: the full per-project view —
 * header, KPI strip, activity timeline, token-trend, health section, and a
 * collapsible project-memory card. Reached by selecting a project from the
 * `/projects` list. Records the viewed hash so the bare `/projects` route can
 * restore this project on return.
 */
function ProjectDetailPage(): React.ReactElement {
  const { range } = Route.useSearch()
  const { hash } = Route.useParams()

  // Remember the most recently viewed project so `/projects` (no hash) can
  // restore the user's last context on return. Writes from here cover every
  // navigation path — URL bar, picker modal, redirect — without each call
  // site having to remember.
  useEffect(() => {
    lastProjectHash.set(hash)
  }, [hash])

  // Mirror the active range into shared persistence so other pages open in
  // the same window.
  useEffect(() => {
    setPersistedRange(range)
  }, [range])
  // Memory card is 600+ lines of content; collapsed by default so the rest
  // of the page renders without waiting on it. Preference is persisted —
  // once a user opens it, it stays open across navigations.
  const [memoryOpen, setMemoryOpen] = useState<boolean>(
    () => projectMemoryOpen.get() ?? false,
  )
  function toggleMemory(): void {
    setMemoryOpen((prev) => {
      const next = !prev
      projectMemoryOpen.set(next)
      return next
    })
  }

  return (
    <div className="space-y-6 pb-6">
      <ProjectHeader hash={hash} range={range} />
      <ProjectKpiStrip hash={hash} range={range} />

      <section>
        <SectionLabel label="Activity" hint={range} />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 xl:col-span-8">
            <ProjectTimeline hash={hash} range={range} />
          </div>
          <div className="col-span-12 xl:col-span-4">
            <ProjectTokenTrendCard hash={hash} range={range} />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Health" hint={range} />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 lg:col-span-6">
            <ProjectToolErrorsCard hash={hash} range={range} />
          </div>
          <div className="col-span-12 lg:col-span-6">
            <ProjectCacheCard hash={hash} range={range} />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Composition" hint={range} />
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-12 md:col-span-6 xl:col-span-4">
            <ProjectModelsCard hash={hash} range={range} />
          </div>
          <div className="col-span-12 md:col-span-6 xl:col-span-4">
            <ProjectSubagentsCard hash={hash} range={range} />
          </div>
          <div className="col-span-12 md:col-span-12 xl:col-span-4">
            <ProjectToolsCard hash={hash} range={range} />
          </div>
        </div>
      </section>

      <section>
        <SectionLabel label="Sessions" hint={range} />
        <ProjectSessionsCard hash={hash} range={range} />
      </section>

      <section>
        <SectionLabel label="Memory" hint="project" />
        {memoryOpen ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={toggleMemory}
              className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground uppercase tracking-wider transition-colors hover:text-foreground"
            >
              <ChevronDown size={11} aria-hidden />
              hide memory
            </button>
            <ProjectMemoryCard hash={hash} />
          </div>
        ) : (
          <Card>
            <button
              type="button"
              onClick={toggleMemory}
              className="flex w-full items-center gap-2 text-left transition-colors hover:text-foreground"
            >
              <ChevronRight
                size={14}
                className="text-muted-foreground"
                aria-hidden
              />
              <span className="font-mono text-muted-foreground text-xs">
                Show memory
              </span>
              <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                feedback, project, reference, user entries
              </span>
            </button>
          </Card>
        )}
      </section>
    </div>
  )
}
