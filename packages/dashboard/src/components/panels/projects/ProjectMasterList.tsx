import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Input } from '@/components/ui/Input'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjects } from '@/hooks/useQueries'
import type { ProjectListItem } from '@/lib/schemas'

type SortKey = 'recent' | 'tokens' | 'cost' | 'errors' | 'sessions'
type ProjectRange = 'today' | '24h' | '7d' | '30d'

const SORT_LABELS: Record<SortKey, string> = {
  recent: 'Recent',
  tokens: 'Tokens',
  cost: 'Cost',
  errors: 'Errors',
  sessions: 'Sessions',
}

/** Strip `/home/<user>` or `/Users/<user>` prefix → `~` */
function stripHome(cwd: string): string {
  return cwd.replace(/^\/(?:home|Users)\/[^/]+/, '~')
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`
  return String(n)
}

function fmtCost(n: number): string {
  if (n >= 1) return `$${n.toFixed(2)}`
  return `$${n.toFixed(4)}`
}

function relTime(ts: string | null): string {
  if (!ts) return '—'
  const delta = Date.now() - new Date(ts).getTime()
  if (delta < 60_000) return `${Math.floor(delta / 1000)}s ago`
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`
  return `${Math.floor(delta / 86_400_000)}d ago`
}

function ProjectRow({
  project,
  isSelected,
  range,
  sort,
  onSelect,
}: {
  project: ProjectListItem
  isSelected: boolean
  range: ProjectRange
  sort: SortKey
  onSelect?: () => void
}) {
  const displayCwd =
    project.display_cwd === '(no cwd)'
      ? project.display_cwd
      : stripHome(project.display_cwd)

  return (
    <Link
      to="/projects/$hash"
      params={{ hash: project.hash }}
      search={{ range, sort }}
      onClick={onSelect}
      className={`group flex cursor-pointer flex-col gap-1 rounded-lg px-3 py-2.5 transition-colors ${
        isSelected ? 'bg-primary/10 text-foreground' : 'hover:bg-muted'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {project.is_active && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-status-green"
              title="Active session"
            />
          )}
          <span
            className="truncate font-mono text-xs"
            title={project.display_cwd}
          >
            {displayCwd}
          </span>
        </div>
        <span className="shrink-0 text-muted-foreground text-xs">
          {relTime(project.last_active_at)}
        </span>
      </div>
      <div className="flex gap-4 text-muted-foreground text-xs">
        <span>{project.session_count} sessions</span>
        <span>{fmtTokens(project.effective_tokens)} tok</span>
        {project.error_count > 0 && (
          <span className="text-status-red">{project.error_count} err</span>
        )}
        <span className="ml-auto">{fmtCost(project.cost_usd)}</span>
      </div>
    </Link>
  )
}

/**
 * Left-pane master list for the projects page. Handles sort selection and
 * text filtering locally; delegates range state to the parent route URL param.
 */
export function ProjectMasterList({
  selectedHash,
  range,
  sort,
  onSortChange,
  onSelect,
}: {
  selectedHash: string | null
  range: ProjectRange
  sort: SortKey
  onSortChange: (nextSort: SortKey) => void
  /** Called when a project row link is clicked — used by the picker modal to
   * close itself before the route transition. */
  onSelect?: () => void
}) {
  const [search, setSearch] = useState('')
  const { data, isLoading } = useProjects(range, sort)

  const allProjects = data?.projects ?? []
  const filtered = search
    ? allProjects.filter((project) =>
        project.display_cwd.toLowerCase().includes(search.toLowerCase()),
      )
    : allProjects

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 space-y-2 border-border border-b p-3">
        <Input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter projects…"
          className="text-xs"
        />
        <div className="flex gap-1">
          {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onSortChange(key)}
              className={`rounded px-2 py-0.5 text-xs transition-colors ${
                sort === key
                  ? 'bg-primary/20 text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {SORT_LABELS[key]}
            </button>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">
          {filtered.length} project{filtered.length !== 1 ? 's' : ''}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isLoading && (
          <div className="space-y-2">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}
        {!isLoading && filtered.length === 0 && (
          <p className="py-8 text-center text-muted-foreground text-xs">
            {search ? 'No matching projects' : 'No sessions recorded yet'}
          </p>
        )}
        {!isLoading && filtered.length > 0 && (
          <div className="space-y-0.5">
            {filtered.map((project) => (
              <ProjectRow
                key={project.hash}
                project={project}
                isSelected={project.hash === selectedHash}
                range={range}
                sort={sort}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
