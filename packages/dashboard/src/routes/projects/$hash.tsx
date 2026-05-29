import { createFileRoute } from '@tanstack/react-router'
import type { RangePreset } from '@/lib/schemas'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type React from 'react'
import { useEffect, useState } from 'react'
import { MagpieCardGrid } from '@/components/magpie/MagpieCardGrid'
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
import { useManifestState } from '@/hooks/useManifestState'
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
 * Empty default manifest shared by every Magpie section on
 * `/projects/$hash`. Each migrated panel declares its own
 * `defaultColSpan` so the grid renders them in JSX order with declared
 * spans until the user mutates something via the chrome controls.
 */
const PROJECT_EMPTY_DEFAULT_MANIFEST = [] as const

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

  // Per-section manifest state for the Magpie-migrated grids on this
  // page. Each section gets its own localStorage key
  // (`project-<slug>`) so a user's per-section layout doesn't bleed
  // across sections, and so the per-project state is shared across
  // every project (chrome state isn't a per-project preference).
  const [overviewManifest, setOverviewManifest] = useManifestState({
    storageKey: 'project-overview',
    defaultManifest: PROJECT_EMPTY_DEFAULT_MANIFEST,
  })
  const [activityManifest, setActivityManifest] = useManifestState({
    storageKey: 'project-activity',
    defaultManifest: PROJECT_EMPTY_DEFAULT_MANIFEST,
  })
  const [healthManifest, setHealthManifest] = useManifestState({
    storageKey: 'project-health',
    defaultManifest: PROJECT_EMPTY_DEFAULT_MANIFEST,
  })
  const [compositionManifest, setCompositionManifest] = useManifestState({
    storageKey: 'project-composition',
    defaultManifest: PROJECT_EMPTY_DEFAULT_MANIFEST,
  })
  const [sessionsManifest, setSessionsManifest] = useManifestState({
    storageKey: 'project-sessions',
    defaultManifest: PROJECT_EMPTY_DEFAULT_MANIFEST,
  })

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
      <MagpieCardGrid
        manifest={overviewManifest}
        onManifestChange={setOverviewManifest}
      >
        <ProjectKpiStrip id="project-kpi" hash={hash} range={range} />
      </MagpieCardGrid>

      <section>
        <SectionLabel label="Activity" hint={range} />
        <MagpieCardGrid
          manifest={activityManifest}
          onManifestChange={setActivityManifest}
        >
          <ProjectTimeline id="project-timeline" hash={hash} range={range} />
          <ProjectTokenTrendCard
            id="project-token-trend"
            hash={hash}
            range={range}
          />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Health" hint={range} />
        <MagpieCardGrid
          manifest={healthManifest}
          onManifestChange={setHealthManifest}
        >
          <ProjectToolErrorsCard
            id="project-tool-errors"
            hash={hash}
            range={range}
          />
          <ProjectCacheCard id="project-cache" hash={hash} range={range} />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Composition" hint={range} />
        <MagpieCardGrid
          manifest={compositionManifest}
          onManifestChange={setCompositionManifest}
        >
          <ProjectModelsCard id="project-models" hash={hash} range={range} />
          <ProjectSubagentsCard
            id="project-subagents"
            hash={hash}
            range={range}
          />
          <ProjectToolsCard id="project-tools" hash={hash} range={range} />
        </MagpieCardGrid>
      </section>

      <section>
        <SectionLabel label="Sessions" hint={range} />
        <MagpieCardGrid
          manifest={sessionsManifest}
          onManifestChange={setSessionsManifest}
        >
          <ProjectSessionsCard
            id="project-sessions"
            hash={hash}
            range={range}
          />
        </MagpieCardGrid>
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
