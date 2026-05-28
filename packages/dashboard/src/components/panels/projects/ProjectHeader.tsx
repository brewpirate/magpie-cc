import { useNavigate, useSearch } from '@tanstack/react-router'
import type { StandardRange } from '@/lib/schemas'
import { ChevronDown } from 'lucide-react'
import type React from 'react'
import { useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Skeleton } from '@/components/ui/Skeleton'
import { useProjectDetail } from '@/hooks/useQueries'
import { relTime, splitCwd } from '@/lib/format'
import { ProjectMasterList } from './ProjectMasterList'

/**
 * A project counts as "active" when its most recent session activity is
 * within this window — mirrors the stale-session heuristic used elsewhere.
 */
const ACTIVE_THRESHOLD_MS = 15 * 60 * 1000

/** Metric the embedded master-list picker can order projects by; mirrors the same union in {@link ProjectMasterList}. */
type SortKey = 'recent' | 'tokens' | 'cost' | 'errors' | 'sessions'

/**
 * Identity strip for the project detail page: the project's leaf directory
 * name (foreground) over its parent path (muted), an active-status dot
 * derived from {@link ProjectDetail.last_active_at}, the relative
 * last-active time, the project hash, and a "switch project" picker that
 * opens a modal hosting the full master list.
 */
export function ProjectHeader({
  hash,
  range,
}: {
  hash: string
  range: string
}): React.ReactElement | null {
  const { data, isLoading } = useProjectDetail(hash, range)
  const navigate = useNavigate({ from: '/projects' })
  // Pull the parent layout's sort so the picker list orders itself the same
  // way the user last requested.
  const { sort } = useSearch({ from: '/projects' })
  const [pickerOpen, setPickerOpen] = useState(false)

  function handleSortChange(nextSort: SortKey): void {
    navigate({
      search: (prev: { range: StandardRange; sort: SortKey }) => ({
        ...prev,
        sort: nextSort,
      }),
    }).catch((): void => {})
  }

  if (isLoading) return <Skeleton className="h-14" />
  if (!data) return null

  const { parent, name } = splitCwd(data.display_cwd)
  const lastActiveMs = data.last_active_at
    ? Date.now() - new Date(data.last_active_at).getTime()
    : null
  const isActive = lastActiveMs != null && lastActiveMs < ACTIVE_THRESHOLD_MS

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-border border-b pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`size-2 shrink-0 rounded-full ${
              isActive
                ? 'bg-status-green shadow-[0_0_6px_var(--color-status-green)]'
                : 'bg-muted-foreground/40'
            }`}
            title={isActive ? 'Active session' : 'Idle'}
            aria-hidden
          />
          <div className="min-w-0">
            <h1 className="flex min-w-0 items-baseline gap-2 font-mono text-foreground text-lg leading-tight">
              <span className="truncate">
                <span className="text-muted-foreground text-sm">{parent}</span>
                <span className="font-semibold">{name}</span>
              </span>
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-[10px] text-muted-foreground uppercase tracking-wider transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Switch project"
                title="Switch project"
              >
                switch
                <ChevronDown size={11} aria-hidden />
              </button>
            </h1>
            <p
              className="truncate font-mono text-[10px] text-muted-foreground"
              title={data.raw_cwd ?? data.display_cwd}
            >
              {data.raw_cwd ?? data.display_cwd}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] text-muted-foreground">
          <span>
            {isActive ? (
              <span className="text-status-green">active</span>
            ) : (
              'last active'
            )}{' '}
            <span className="text-foreground">
              {relTime(data.last_active_at)}
            </span>
          </span>
          <span className="rounded-md border border-border bg-muted/40 px-1.5 py-0.5 text-muted-foreground">
            {data.hash}
          </span>
        </div>
      </div>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Switch project"
      >
        <div className="h-[60vh]">
          <ProjectMasterList
            selectedHash={hash}
            range={range as StandardRange}
            sort={sort as SortKey}
            onSortChange={handleSortChange}
            onSelect={() => setPickerOpen(false)}
          />
        </div>
      </Modal>
    </>
  )
}
