import { createFileRoute } from '@tanstack/react-router'
import type { RangePreset } from '@/lib/schemas'
import type React from 'react'
import { useEffect, useState } from 'react'
import type { MagpieCardManifestEntry } from '@/components/magpie/MagpieCardGrid'
import { RegistryCardGrid } from '@/components/magpie/RegistryCardGrid'
import { PageProvider } from '@/components/pages/PageContext'
import { ProjectHeader } from '@/components/panels/projects/ProjectHeader'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { useManifestState } from '@/hooks/useManifestState'
import { type ManifestSection, sectionMoveProps } from '@/lib/section-move'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'
import { lastProjectHash } from '@/lib/storage-keys'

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
 * Default per-section layouts for the `/projects/$hash` detail grids (#338 —
 * the `/projects/$hash` entity-scoped route conversion). Each section is a
 * {@link RegistryCardGrid} that looks its ids up in `CARD_REGISTRY`; the
 * manifest only carries the ids in order, since each card's span comes from
 * its own MagpieCard declaration. Seeded (not empty) so a first-time visitor
 * sees the full detail page in its prior shape; {@link useManifestState}
 * persists the user's resize / hide / reorder edits over the top, per section.
 *
 * Kept as separate sections (not one grid) because each carries its own
 * {@link SectionLabel} heading. Cross-section card moves are a follow-up.
 */
const PROJECT_OVERVIEW_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'project-kpi' },
]
/** Activity section: the session-outcomes timeline and the token-trend chart. */
const PROJECT_ACTIVITY_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'project-timeline' },
  { id: 'project-token-trend' },
]
/** Health section: the tool-error breakdown and the cache hit-rate. */
const PROJECT_HEALTH_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'project-tool-errors' },
  { id: 'project-cache' },
]
/** Composition section: model mix, subagent usage, and top tools. */
const PROJECT_COMPOSITION_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] =
  [
    { id: 'project-models' },
    { id: 'project-subagents' },
    { id: 'project-tools' },
  ]
/** Sessions section: the project's session table. */
const PROJECT_SESSIONS_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'project-sessions' },
]
/** Memory section: the project-memory (CLAUDE.md) card. */
const PROJECT_MEMORY_DEFAULT_MANIFEST: readonly MagpieCardManifestEntry[] = [
  { id: 'project-memory' },
]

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

  // Layout-edit mode: one page-level toggle that pins every card's chrome
  // visible across all section grids and surfaces resize / hide / drag.
  // Mirrors the `/tokens`, `/sessions/$id`, and `/` "Edit layout" toggle (#338).
  const [isEditMode, setIsEditMode] = useState(false)

  // Per-section manifest state for the registry-driven grids on this
  // page. Each section gets its own localStorage key
  // (`project-<slug>`) so a user's per-section layout doesn't bleed
  // across sections, and so the per-project state is shared across
  // every project (chrome state isn't a per-project preference).
  const [overviewManifest, setOverviewManifest] = useManifestState({
    storageKey: 'project-overview',
    defaultManifest: PROJECT_OVERVIEW_DEFAULT_MANIFEST,
  })
  const [activityManifest, setActivityManifest] = useManifestState({
    storageKey: 'project-activity',
    defaultManifest: PROJECT_ACTIVITY_DEFAULT_MANIFEST,
  })
  const [healthManifest, setHealthManifest] = useManifestState({
    storageKey: 'project-health',
    defaultManifest: PROJECT_HEALTH_DEFAULT_MANIFEST,
  })
  const [compositionManifest, setCompositionManifest] = useManifestState({
    storageKey: 'project-composition',
    defaultManifest: PROJECT_COMPOSITION_DEFAULT_MANIFEST,
  })
  const [sessionsManifest, setSessionsManifest] = useManifestState({
    storageKey: 'project-sessions',
    defaultManifest: PROJECT_SESSIONS_DEFAULT_MANIFEST,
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
  // Memory card state persists via MagpieCardGrid's manifest, replacing
  // the bespoke `projectMemoryOpen` localStorage key. Defaults to
  // expanded — the previous default-collapsed UX worked because the
  // route's "Show memory" CTA had explanatory text; Magpie's collapsed
  // chrome (chevron only) doesn't communicate "there's content here,"
  // so an operator first hitting the page saw a near-empty card.
  // The collapse chevron is still available for users who don't want
  // the heavy panel rendered every visit.
  const [memoryManifest, setMemoryManifest] = useManifestState({
    storageKey: 'project-memory',
    defaultManifest: PROJECT_MEMORY_DEFAULT_MANIFEST,
  })

  // The six card sections, ordered as they render, for the cross-section move
  // helper (#338 follow-up). Each card's edit-mode "Move to section" menu
  // offers the OTHER five; picking one relocates the card's manifest entry to
  // the target. Labels match the SectionLabel headers so the menu reads in the
  // section's own name.
  const moveSections: ManifestSection[] = [
    {
      key: 'overview',
      label: 'Overview',
      manifest: overviewManifest,
      setManifest: setOverviewManifest,
    },
    {
      key: 'activity',
      label: 'Activity',
      manifest: activityManifest,
      setManifest: setActivityManifest,
    },
    {
      key: 'health',
      label: 'Health',
      manifest: healthManifest,
      setManifest: setHealthManifest,
    },
    {
      key: 'composition',
      label: 'Composition',
      manifest: compositionManifest,
      setManifest: setCompositionManifest,
    },
    {
      key: 'sessions',
      label: 'Sessions',
      manifest: sessionsManifest,
      setManifest: setSessionsManifest,
    },
    {
      key: 'memory',
      label: 'Memory',
      manifest: memoryManifest,
      setManifest: setMemoryManifest,
    },
  ]

  return (
    // PageProvider publishes the project's hash + range into context so the
    // registry-driven cards below read them via useProjectCardScope() instead
    // of props (#338). `range` is the provider's required StandardRange
    // baseline (unused here); the project's own range — which may be `'all'`
    // — flows through `projectRange`.
    <PageProvider range="7d" projectHash={hash} projectRange={range}>
      <div className="space-y-6 pb-6">
        <div className="flex items-start justify-between gap-4">
          <ProjectHeader hash={hash} range={range} />
          {/* Layout-edit toggle, mirroring `/tokens` and `/sessions/$id`. In
              edit mode every card across all section grids pins its chrome and
              shows resize / hide / drag. */}
          <button
            type="button"
            onClick={(): void => setIsEditMode((previous) => !previous)}
            aria-pressed={isEditMode}
            className="mt-1 shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground"
          >
            {isEditMode ? 'Done' : 'Edit layout'}
          </button>
        </div>
        {/* Overview gets a header too (it had none) so it's a named
            destination in the "Move to section" menu (#338 follow-up). */}
        <section>
          <SectionLabel label="Overview" hint={range} />
          <RegistryCardGrid
            manifest={overviewManifest}
            onManifestChange={setOverviewManifest}
            isEditMode={isEditMode}
            {...sectionMoveProps(moveSections, 'overview')}
          />
        </section>

        <section>
          <SectionLabel label="Activity" hint={range} />
          <RegistryCardGrid
            manifest={activityManifest}
            onManifestChange={setActivityManifest}
            isEditMode={isEditMode}
            {...sectionMoveProps(moveSections, 'activity')}
          />
        </section>

        <section>
          <SectionLabel label="Health" hint={range} />
          <RegistryCardGrid
            manifest={healthManifest}
            onManifestChange={setHealthManifest}
            isEditMode={isEditMode}
            {...sectionMoveProps(moveSections, 'health')}
          />
        </section>

        <section>
          <SectionLabel label="Composition" hint={range} />
          <RegistryCardGrid
            manifest={compositionManifest}
            onManifestChange={setCompositionManifest}
            isEditMode={isEditMode}
            {...sectionMoveProps(moveSections, 'composition')}
          />
        </section>

        <section>
          <SectionLabel label="Sessions" hint={range} />
          <RegistryCardGrid
            manifest={sessionsManifest}
            onManifestChange={setSessionsManifest}
            isEditMode={isEditMode}
            {...sectionMoveProps(moveSections, 'sessions')}
          />
        </section>

        <section>
          <SectionLabel label="Memory" hint="project" />
          <RegistryCardGrid
            manifest={memoryManifest}
            onManifestChange={setMemoryManifest}
            isEditMode={isEditMode}
            {...sectionMoveProps(moveSections, 'memory')}
          />
        </section>
      </div>
    </PageProvider>
  )
}
