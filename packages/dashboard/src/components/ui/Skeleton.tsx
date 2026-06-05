import type React from 'react'
import { mergeClassNames } from './utils'

/**
 * Animated placeholder div for loading states — a muted block with a slow
 * shimmer sweep (`.skeleton-shimmer`, defined in app.css) while the data it
 * represents is being fetched. Sized via `className` (h-*, w-*). Building
 * block for {@link SkeletonCard}.
 */
export function Skeleton({
  className,
}: {
  className?: string
}): React.ReactElement {
  return (
    <div className={mergeClassNames('skeleton-shimmer rounded', className)} />
  )
}

/**
 * Card-shaped loading placeholder — bordered, padded box with four
 * stacked {@link Skeleton} rows mimicking a typical KPI card's
 * title / metric / detail layout.
 */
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

/**
 * Centered "no data" message for empty list/table results. Pairs a
 * primary message with optional secondary detail. Used wherever a
 * query succeeds but returns 0 rows.
 */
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
