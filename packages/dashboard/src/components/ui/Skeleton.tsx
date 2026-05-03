import { cn } from './utils'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded bg-surface-2', className)} />
}

export function SkeletonCard() {
  return (
    <div className="space-y-3 rounded-card border border-border bg-surface p-6">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-8 w-16" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-3/4" />
    </div>
  )
}

export function EmptyState({
  message,
  detail,
}: {
  message: string
  detail?: string
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <p className="text-sm text-text-dim">{message}</p>
      {detail && (
        <p className="mt-1 max-w-xs text-text-subtle text-xs">{detail}</p>
      )}
    </div>
  )
}
