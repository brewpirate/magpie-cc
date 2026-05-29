import { ExternalLink, RefreshCw } from 'lucide-react'
import type React from 'react'
import { ErrorState } from '@/components/magpie/ErrorState'
import {
  MagpieCard,
  type MagpieCardGridForwardedProps,
} from '@/components/magpie/MagpieCard'
import { MagpieQueryCard } from '@/components/magpie/MagpieQueryCard'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/components/ui/utils'
import { useClaudeStatus } from '@/hooks/useQueries'
import type { ClaudeStatus } from '@/lib/api'
import { relativeTime } from '@/lib/format'

/** Badge color per overall-status indicator from Claude's status page, so the headline badge reflects incident severity (none = green … critical = red); looked up via {@link indicatorBadgeColor} for unknown-value safety. */
const INDICATOR_BADGE_COLOR: Record<
  string,
  'green' | 'amber' | 'red' | 'cyan' | 'primary' | 'neutral'
> = {
  none: 'green',
  minor: 'amber',
  major: 'red',
  critical: 'red',
}

/** Dot-color token per individual-component status from Claude's status page, so each listed component shows a colored dot matching its health; looked up via {@link componentStatusDot} for unknown-value safety. */
const COMPONENT_STATUS_DOT: Record<string, string> = {
  operational: 'bg-status-green',
  degraded_performance: 'bg-status-amber',
  partial_outage: 'bg-status-amber',
  major_outage: 'bg-status-red',
  under_maintenance: 'bg-status-cyan',
}

/** Renders how long ago the status was last polled (or "never" before the first fetch), so an operator can tell whether a green light is fresh or stale. */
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

/** Safe lookup into {@link INDICATOR_BADGE_COLOR} that falls back to neutral for any overall-status indicator the status page introduces that we haven't mapped, so an unknown indicator can't break the badge. */
function indicatorBadgeColor(
  indicator: string,
): 'green' | 'amber' | 'red' | 'cyan' | 'primary' | 'neutral' {
  return (
    INDICATOR_BADGE_COLOR[indicator as keyof typeof INDICATOR_BADGE_COLOR] ??
    'neutral'
  )
}

/** Safe lookup into {@link COMPONENT_STATUS_DOT} that falls back to a neutral dot for any status string the status page introduces that we haven't mapped yet, so a new status value can't break the render. */
function componentStatusDot(status: string): string {
  return (
    COMPONENT_STATUS_DOT[status as keyof typeof COMPONENT_STATUS_DOT] ??
    'bg-muted-foreground'
  )
}

/** Renders the per-component breakdown of Claude's published status page on the command panel — only the showcased, ungrouped components — so an operator can see at a glance whether e.g. the API or Console is the thing that's degraded. Returns null when there's nothing worth showing. */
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
 * Refresh button rendered in {@link MagpieCard}'s actions slot.
 * Spinning icon while a refetch is in flight. Lives at the right of
 * the header next to the floating chrome cluster.
 */
function RefreshActions({
  isFetching,
  onRefresh,
}: {
  isFetching: boolean
  onRefresh: () => void
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onRefresh}
      disabled={isFetching}
      className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
      aria-label="Refresh Claude status"
    >
      <RefreshCw size={13} className={cn(isFetching && 'animate-spin')} />
    </button>
  )
}

/**
 * Body of the loaded card: status badge + per-component breakdown +
 * footer (last-checked time + link to status.claude.com).
 */
function ClaudeStatusBody({
  data,
  dataUpdatedAt,
}: {
  data: ClaudeStatus
  dataUpdatedAt: number
}): React.ReactElement {
  return (
    <>
      <div className="mb-3">
        <Badge color={indicatorBadgeColor(data.status.indicator)}>
          {data.status.description}
        </Badge>
      </div>
      <StatusComponentList components={data.components} />
      <div className="mt-auto flex items-center justify-between border-border border-t pt-2">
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
    </>
  )
}

/**
 * Command-page card surfacing the public claude.ai status feed
 * (operational / degraded / incident). Refetches periodically so
 * the dashboard reflects upstream incidents without manual reload.
 *
 * Composes the Magpie card system: {@link MagpieCard} owns chrome
 * (title + refresh actions), {@link MagpieQueryCard} owns lifecycle.
 * The previous full-card status tint (green/amber/red wash) is
 * dropped — the in-body status Badge carries the same signal
 * without competing with the floating chrome backdrop.
 */
export function ClaudeStatusCard(
  props: { id: string } & MagpieCardGridForwardedProps,
): React.ReactElement {
  const { id, ...gridProps } = props
  const query = useClaudeStatus()
  const { isFetching, refetch, dataUpdatedAt } = query

  return (
    <MagpieCard
      id={id}
      title="Claude Status"
      actions={
        <RefreshActions
          isFetching={isFetching}
          onRefresh={(): void => {
            refetch().catch(() => {})
          }}
        />
      }
      {...gridProps}
    >
      <MagpieQueryCard
        query={query}
        errorFallback={(error: Error): React.ReactElement => (
          <ErrorState error={error} label="claude status" />
        )}
      >
        {(loaded: ClaudeStatus): React.ReactElement => (
          <ClaudeStatusBody data={loaded} dataUpdatedAt={dataUpdatedAt} />
        )}
      </MagpieQueryCard>
    </MagpieCard>
  )
}
