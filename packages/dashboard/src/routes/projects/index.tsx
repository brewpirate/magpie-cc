import { createFileRoute, useNavigate, useSearch } from '@tanstack/react-router'
import { FolderOpen } from 'lucide-react'
import type React from 'react'
import { useEffect } from 'react'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { useProjects } from '@/hooks/useQueries'
import { lastProjectHash } from '@/lib/storage-keys'

export const Route = createFileRoute('/projects/')({
  component: ProjectsIndex,
})

/**
 * Lands on `/projects` with no hash — restores the user's last-selected
 * project from localStorage when that project still exists in the live
 * list, otherwise falls back to the most-recently-active one. Empty state
 * only when the user has never run a session.
 */
function ProjectsIndex(): React.ReactElement {
  const { range, sort } = useSearch({ from: '/projects' })
  const navigate = useNavigate()
  const { data, isLoading } = useProjects(range, sort)
  const projects = data?.projects ?? []

  // Validate the saved hash against the live list — a stale entry (project
  // purged or hash format changed) should fall through to most-recent
  // rather than 404 the user.
  const lastSelected = lastProjectHash.get()
  const savedExists =
    lastSelected != null &&
    projects.some((project) => project.hash === lastSelected)
  const targetHash = savedExists ? lastSelected : (projects[0]?.hash ?? null)

  useEffect(() => {
    if (!targetHash) return
    navigate({
      to: '/projects/$hash',
      params: { hash: targetHash },
      search: { range, sort },
      replace: true,
    }).catch(() => {})
  }, [targetHash, navigate, range, sort])

  if (isLoading) return <SkeletonCard />
  if (targetHash) return <SkeletonCard />

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <FolderOpen size={32} className="text-muted-foreground" />
      <p className="text-muted-foreground text-sm">No projects yet</p>
      <p className="max-w-xs font-mono text-[10px] text-muted-foreground">
        Projects are grouped by working directory from your session history —
        run a Claude Code session to populate.
      </p>
    </div>
  )
}
