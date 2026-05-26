import { ExternalLink, RefreshCw } from 'lucide-react'
import type React from 'react'
import { Badge } from '@/components/ui/Badge'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { PanelError } from '@/components/ui/PanelError'
import { SkeletonCard } from '@/components/ui/Skeleton'
import { cn } from '@/components/ui/utils'
import { useClaudeStatus } from '@/hooks/useQueries'
import type { ClaudeStatus } from '@/lib/api'
import { relativeTime } from '@/lib/format'

const INDICATOR_BADGE_COLOR: Record<
  string,
  'green' | 'amber' | 'red' | 'cyan' | 'primary' | 'neutral'
> = {
  none: 'green',
  minor: 'amber',
  major: 'red',
  critical: 'red',
}

const INDICATOR_CARD_CLASS: Record<string, string> = {
  none: 'border-status-green/30 bg-status-green/5',
  minor: 'border-status-amber/40 bg-status-amber/5',
  major: 'border-status-red/40 bg-status-red/5',
  critical: 'border-status-red/50 bg-status-red/10',
}

function indicatorCardClass(indicator: string): string {
  return (
    INDICATOR_CARD_CLASS[indicator as keyof typeof INDICATOR_CARD_CLASS] ?? ''
  )
}

const COMPONENT_STATUS_DOT: Record<string, string> = {
  operational: 'bg-status-green',
  degraded_performance: 'bg-status-amber',
  partial_outage: 'bg-status-amber',
  major_outage: 'bg-status-red',
  under_maintenance: 'bg-status-cyan',
}

function formatLastChecked(dataUpdatedAt: number): string {
  // `dataUpdatedAt === 0` is TanStack Query's "no fetch yet" sentinel; map it
  // to null so `relativeTime`'s `zeroLabel` renders the literal "never".
  const deltaMs = dataUpdatedAt === 0 ? null : Date.now() - dataUpdatedAt
  return relativeTime(deltaMs, {
    zeroLabel: 'never',
    justNowThresholdMs: 5000,
    maxUnit: 'minute',
  })
}

function indicatorBadgeColor(
  indicator: string,
): 'green' | 'amber' | 'red' | 'cyan' | 'primary' | 'neutral' {
  return (
    INDICATOR_BADGE_COLOR[indicator as keyof typeof INDICATOR_BADGE_COLOR] ??
    'neutral'
  )
}

function componentStatusDot(status: string): string {
  return (
    COMPONENT_STATUS_DOT[status as keyof typeof COMPONENT_STATUS_DOT] ??
    'bg-muted-foreground'
  )
}

function StatusComponentList({
  components,
}: {
  components: ClaudeStatus['components']
}): React.ReactElement | null {
  const showcased = components.filter(
    (component) => component.showcase && !component.group,
  )
  if (showcased.length === 0) return null
  return (
    <div className="space-y-2">
      {showcased.map((component) => (
        <div
          key={component.id}
          className="flex items-center justify-between gap-2"
        >
          <span className="min-w-0 truncate text-muted-foreground text-xs">
            {component.name}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <div
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                componentStatusDot(component.status),
              )}
            />
            <span className="font-mono text-muted-foreground text-xs">
              {component.status.replace(/_/g, ' ')}
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Command-page card surfacing the public claude.ai status feed
 * (operational / degraded / incident). Refetches periodically so the
 * dashboard reflects upstream incidents without manual reload.
 */
export function ClaudeStatusCard(): React.ReactElement {
  const { data, isLoading, error, isFetching, refetch, dataUpdatedAt } =
    useClaudeStatus()

  if (isLoading) return <SkeletonCard />

  return (
    <Card
      className={cn(
        'flex h-full flex-col',
        data && indicatorCardClass(data.status.indicator),
      )}
    >
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle>Claude Status</CardTitle>
            {data && (
              <div className="mt-1">
                <Badge color={indicatorBadgeColor(data.status.indicator)}>
                  {data.status.description}
                </Badge>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={(): void => {
              refetch().catch(() => {})
            }}
            disabled={isFetching}
            className="mt-0.5 shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            aria-label="Refresh Claude status"
          >
            <RefreshCw size={13} className={cn(isFetching && 'animate-spin')} />
          </button>
        </div>
      </CardHeader>

      {error !== null && (
        <div className="px-4 pb-4">
          <PanelError error={error} label="Status unavailable" />
        </div>
      )}
      {data && (
        <div className="flex flex-col gap-3 px-4 pb-4">
          <StatusComponentList components={data.components} />
        </div>
      )}

      <div className="mt-auto flex items-center justify-between border-border border-t px-4 py-2">
        <p className="text-muted-foreground text-xs">
          Checked {formatLastChecked(dataUpdatedAt)}
        </p>
        <a
          href="https://status.claude.com"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
          aria-label="Open Claude status page"
        >
          status.claude.com
          <ExternalLink size={10} />
        </a>
      </div>
    </Card>
  )
}
