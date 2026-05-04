import { createFileRoute } from '@tanstack/react-router'
import { ProjectCacheCard } from '@/components/panels/projects/ProjectCacheCard'
import { ProjectKpiStrip } from '@/components/panels/projects/ProjectKpiStrip'
import { ProjectModelsCard } from '@/components/panels/projects/ProjectModelsCard'
import { ProjectMemoryCard } from '@/components/panels/projects/ProjectMemoryCard'
import { ProjectSessionsCard } from '@/components/panels/projects/ProjectSessionsCard'
import { ProjectSubagentsCard } from '@/components/panels/projects/ProjectSubagentsCard'
import { ProjectTimeline } from '@/components/panels/projects/ProjectTimeline'
import { ProjectTokenTrendCard } from '@/components/panels/projects/ProjectTokenTrendCard'
import { ProjectToolErrorsCard } from '@/components/panels/projects/ProjectToolErrorsCard'
import { ProjectToolsCard } from '@/components/panels/projects/ProjectToolsCard'

type ProjectRange = 'today' | '24h' | '7d' | '30d' | 'all'
type SortKey = 'recent' | 'tokens' | 'cost' | 'errors' | 'sessions'

const VALID_RANGES: ProjectRange[] = ['today', '24h', '7d', '30d', 'all']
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
      : ('7d' as const),
    sort: VALID_SORTS.includes(search.sort as SortKey)
      ? (search.sort as SortKey)
      : ('recent' as const),
  }),
  component: ProjectDetailPage,
})

function ProjectDetailPage() {
  const { range } = Route.useSearch()
  const { hash } = Route.useParams()

  return (
    <div className="space-y-4 pb-6">
      <ProjectKpiStrip hash={hash} range={range} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ProjectTimeline hash={hash} range={range} />
        <ProjectTokenTrendCard hash={hash} range={range} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ProjectToolsCard hash={hash} range={range} />
        <ProjectToolErrorsCard hash={hash} range={range} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ProjectModelsCard hash={hash} range={range} />
        <ProjectSubagentsCard hash={hash} range={range} />
      </div>
      <ProjectCacheCard hash={hash} range={range} />
      <ProjectSessionsCard hash={hash} range={range} />
      <ProjectMemoryCard hash={hash} />
    </div>
  )
}
