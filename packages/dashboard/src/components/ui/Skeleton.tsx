import type React from 'react'
import { cn } from './utils'

export function Skeleton({
  className,
}: {
  className?: string
}): React.ReactElement {
  return <div className={cn('animate-pulse rounded bg-muted', className)} />
}

export function SkeletonCard(): React.ReactElement {
  return (
    <div className="space-y-3 rounded-card border border-border bg-card p-6">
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
}): React.ReactElement {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <p className="text-muted-foreground text-sm">{message}</p>
      {detail && (
        <p className="mt-1 max-w-xs text-muted-foreground text-xs">{detail}</p>
      )}
    </div>
  )
}
