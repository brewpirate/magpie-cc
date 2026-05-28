import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import { useEffect } from 'react'
import { WindowControlBar } from '@/components/panels/tokens/WindowControlBar'
import type { TokensQuery } from '@/lib/api'
import { getPersistedRange, setPersistedRange } from '@/lib/range-persistence'
import type { StandardRange } from '@/lib/schemas'

/** The time window over which the projects view aggregates per-project stats. */
type ProjectRange = StandardRange
/** Columns the projects list can be ordered by. */
type SortKey = 'recent' | 'tokens' | 'cost' | 'errors' | 'sessions'

/** Range presets accepted by the `/projects` search param; anything else falls
 *  back to the persisted range or `7d`. */
const VALID_RANGES: ProjectRange[] = ['today', '24h', '7d', '30d']
/** Sort keys the projects list accepts; anything else falls back to `recent`. */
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
      : (getPersistedRange(VALID_RANGES) ?? ('7d' as const)),
    sort: VALID_SORTS.includes(search.sort as SortKey)
      ? (search.sort as SortKey)
      : ('recent' as const),
  }),
  component: ProjectsLayout,
})

/**
 * Layout route for `/projects`: renders the sticky range control bar shared by
 * the projects list and any project detail page, then an `<Outlet />` for the
 * child route. Mirrors the active range into shared persistence so navigating
 * to other screens keeps the same window.
 */
function ProjectsLayout(): React.ReactElement {
  const { range } = Route.useSearch()
  const navigate = useNavigate({ from: '/projects' })

  // Mirror the active range into shared persistence so other pages open in
  // the same window.
  useEffect(() => {
    setPersistedRange(range)
  }, [range])

  function handleRangeChange(next: { range?: string }): void {
    if (next.range !== undefined) {
      navigate({
        search: (prev: { range: ProjectRange; sort: SortKey }) => ({
          ...prev,
          range: next.range as ProjectRange,
        }),
      }).catch(() => {})
    }
  }

  return (
    <div className="space-y-4 pb-6">
      <div className="sticky top-0 z-10 -mx-6 border-border border-y bg-background/85 px-6 py-2 backdrop-blur-md">
        <WindowControlBar
          value={{ range }}
          onChange={(next: TokensQuery): void => {
            if ('range' in next) handleRangeChange(next)
          }}
          showCwd={false}
          showCustom={false}
        />
      </div>
      <Outlet />
    </div>
  )
}
