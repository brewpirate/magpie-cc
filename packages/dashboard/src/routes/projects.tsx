import {
  createFileRoute,
  Outlet,
  useNavigate,
  useParams,
} from '@tanstack/react-router'
import { ProjectMasterList } from '@/components/panels/projects/ProjectMasterList'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'

type ProjectRange = 'today' | '24h' | '7d' | '30d'
type SortKey = 'recent' | 'tokens' | 'cost' | 'errors' | 'sessions'

const VALID_RANGES: ProjectRange[] = ['today', '24h', '7d', '30d']
const VALID_SORTS: SortKey[] = [
  'recent',
  'tokens',
  'cost',
  'errors',
  'sessions',
]

export const Route = createFileRoute('/projects')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as ProjectRange)
      ? (search.range as ProjectRange)
      : ('7d' as const),
    sort: VALID_SORTS.includes(search.sort as SortKey)
      ? (search.sort as SortKey)
      : ('recent' as const),
  }),
  component: ProjectsLayout,
})

function ProjectsLayout() {
  const { range, sort } = Route.useSearch()
  const navigate = useNavigate({ from: '/projects' })
  const params = useParams({ strict: false })
  const selectedHash = (params as { hash?: string }).hash ?? null

  function handleSortChange(nextSort: SortKey) {
    navigate({ search: (prev) => ({ ...prev, sort: nextSort }) }).catch(
      () => {},
    )
  }

  function handleRangeChange(next: { range?: string }) {
    if (next.range !== undefined) {
      navigate({
        search: (prev) => ({ ...prev, range: next.range as ProjectRange }),
      }).catch(() => {})
    }
  }

  return (
    <div className="space-y-4">
      <WindowControlBar
        value={{ range }}
        onChange={(next) => {
          if ('range' in next) handleRangeChange(next)
        }}
        showCwd={false}
        showCustom={false}
      />

      <div className="flex h-[calc(100vh-12rem)] gap-4 overflow-hidden">
        <div className="w-80 shrink-0 overflow-hidden rounded-card border border-border bg-surface">
          <ProjectMasterList
            selectedHash={selectedHash}
            range={range}
            sort={sort}
            onSortChange={handleSortChange}
          />
        </div>

        <div className="min-w-0 flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
