import { createFileRoute } from '@tanstack/react-router'
import { FolderOpen } from 'lucide-react'

export const Route = createFileRoute('/projects/')({
  component: ProjectsEmptyState,
})

function ProjectsEmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <FolderOpen size={32} className="text-text-subtle" />
      <p className="text-sm text-text-dim">Pick a project from the list</p>
      <p className="max-w-xs text-text-subtle text-xs">
        Projects are grouped by working directory from your session history.
      </p>
    </div>
  )
}
