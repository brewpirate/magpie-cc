import { Link } from '@tanstack/react-router'
import type { Session } from '@helios/core'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/components/ui/utils'
import {
  fmtCost,
  fmtTokens,
  relTime,
  shortCwd,
  shortModel,
  splitCwd,
} from '@/lib/format'

const MS_PER_SECOND = 1_000
const MS_PER_MINUTE = 60 * MS_PER_SECOND
const MS_PER_HOUR = 60 * MS_PER_MINUTE

/**
 * Lifecycle label used to colour the status pill and the active-row accent.
 * Derived client-side — see {@link deriveSessionStatus}.
 */
export type SessionStatus = 'active' | 'errored' | 'completed' | 'unknown'

/**
 * Maps a {@link Session} to a single visual lifecycle bucket. Active wins
 * over Errored because Active is about *lifecycle* (still running vs ended),
 * not quality — a long-running session that logged a recoverable error is
 * still the live thing the operator cares about. Once a session ends we
 * then classify it as Errored (had errors or an `error*` stop_reason) or
 * Completed.
 *
 * `liveIds` comes from `useLiveSessions()` — the dashboard's heartbeat-backed
 * truth for what's still alive in Claude Code right now. Falling back on
 * `ended_at == null` alone would mark crashed sessions as Active forever.
 *
 * @param opts.session - Session row to classify
 * @param opts.liveIds - Set of session ids reported alive by the live endpoint
 */
export function deriveSessionStatus(opts: {
  session: Session
  liveIds: ReadonlySet<string>
}): SessionStatus {
  const { session, liveIds } = opts
  if (liveIds.has(session.session_id)) return 'active'
  if (session.error_count > 0) return 'errored'
  if (session.stop_reason != null && session.stop_reason.includes('error')) {
    return 'errored'
  }
  if (session.ended_at != null) return 'completed'
  if (session.started_at == null) return 'unknown'
  return 'completed'
}

/**
 * Returns the epoch-ms timestamp the operator would reasonably call "the last
 * time this session was doing something". Live sessions clamp to `now` so they
 * always sort to the top of a "last active" ordering; ended sessions fall back
 * to `ended_at`, with `started_at` as the final floor.
 *
 * @param opts.session - Session row to score
 * @param opts.liveIds - Set of session ids reported alive by the live endpoint
 */
export function lastActiveAt(opts: {
  session: Session
  liveIds: ReadonlySet<string>
}): number {
  const { session, liveIds } = opts
  if (liveIds.has(session.session_id)) return Date.now()
  if (session.ended_at != null) return new Date(session.ended_at).getTime()
  if (session.started_at != null) return new Date(session.started_at).getTime()
  return 0
}

function formatSpan(startedAt: string | null, endedAt: string | null): string {
  if (startedAt == null) return '—'
  const startMs = new Date(startedAt).getTime()
  const endMs = endedAt != null ? new Date(endedAt).getTime() : Date.now()
  const ms = Math.max(0, endMs - startMs)
  if (ms < MS_PER_MINUTE) {
    return `${Math.round(ms / MS_PER_SECOND)}s`
  }
  if (ms < MS_PER_HOUR) {
    const minutes = Math.floor(ms / MS_PER_MINUTE)
    const seconds = Math.round((ms % MS_PER_MINUTE) / MS_PER_SECOND)
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`
  }
  const hours = Math.floor(ms / MS_PER_HOUR)
  const minutes = Math.round((ms % MS_PER_HOUR) / MS_PER_MINUTE)
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

/**
 * Returns a real, user-meaningful title when one exists, or `null` when
 * neither override nor ai-title is set. Caller decides whether to render
 * a fallback — for the card we omit the line entirely rather than showing
 * `session:<hash>`, which the metrics row already displays.
 */
function resolvedTitle(session: Session): string | null {
  return session.user_title ?? session.title ?? null
}

interface StatusPillProps {
  status: SessionStatus
}

function StatusPill({ status }: StatusPillProps) {
  if (status === 'active') {
    return (
      <Badge color="green" className="gap-1.5">
        <span className="size-1.5 animate-pulse rounded-full bg-status-green" />
        Active
      </Badge>
    )
  }
  if (status === 'errored') {
    return <Badge color="red">Errored</Badge>
  }
  if (status === 'completed') {
    return (
      <Badge color="neutral" className="gap-1.5">
        <span className="size-1.5 rounded-full bg-muted-foreground/50" />
        Completed
      </Badge>
    )
  }
  return <Badge color="neutral">—</Badge>
}

export interface SessionListCardProps {
  session: Session
  status: SessionStatus
  /** Slugs of tags currently being filtered; clicked chips toggle them. */
  activeTagSlugs: readonly string[]
  onToggleTag: (slug: string) => void
}

/**
 * One session rendered as a card row — mirrors the reference dashboard layout
 * (project leaf + pill / branch + title / metrics / cwd) while keeping our
 * dark-theme palette and click-the-whole-card affordance. Tag chips inside
 * the card are clickable filter toggles, so their `onClick` calls
 * `event.preventDefault()` to keep the surrounding `<Link>` from navigating.
 */
export function SessionListCard({
  session,
  status,
  activeTagSlugs,
  onToggleTag,
}: SessionListCardProps) {
  const cwd = splitCwd(session.cwd)
  const projectLeaf = cwd.name === '—' ? 'unknown' : cwd.name
  const title = resolvedTitle(session)
  const span = formatSpan(session.started_at, session.ended_at)
  let accent = 'border-l-border'
  if (status === 'active') accent = 'border-l-status-green/70'
  else if (status === 'errored') accent = 'border-l-status-red/70'

  return (
    <Link
      to="/sessions/$id"
      params={{ id: session.session_id }}
      className={cn(
        'group block rounded-lg border border-border border-l-2 bg-card/40 px-4 py-3 transition-colors hover:border-border/80 hover:bg-card/70',
        accent,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold text-foreground text-sm">
            {projectLeaf}
          </span>
          <StatusPill status={status} />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5 font-mono text-[11px]">
          <span className="text-muted-foreground">
            <span className="text-muted-foreground/60">started </span>
            {relTime(session.started_at)}
          </span>
          {status !== 'active' && session.ended_at != null && (
            <span className="text-muted-foreground">
              <span className="text-muted-foreground/60">active </span>
              {relTime(session.ended_at)}
            </span>
          )}
        </div>
      </div>

      <div className="mt-1.5 flex min-w-0 items-baseline gap-2">
        <span
          className={cn(
            'shrink-0 font-mono text-xs',
            status === 'active' ? 'text-status-green' : 'text-primary',
          )}
        >
          {session.git_branch ?? 'HEAD'}
        </span>
        {title != null && (
          <span className="truncate text-foreground text-sm group-hover:text-primary">
            {title}
          </span>
        )}
      </div>

      {session.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {session.tags.map((tag) => {
            const isActiveFilter = activeTagSlugs.includes(tag.slug)
            return (
              <button
                type="button"
                key={tag.tag_id}
                onClick={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  onToggleTag(tag.slug)
                }}
                className={cn(
                  'inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[11px] transition-colors',
                  isActiveFilter
                    ? 'bg-primary/15 text-primary'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
                title={
                  isActiveFilter
                    ? `Remove "${tag.name}" filter`
                    : `Filter by "${tag.name}"`
                }
              >
                {tag.name}
              </button>
            )
          })}
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-muted-foreground text-xs">
        <span
          className={cn(
            status === 'active' && 'text-status-green',
            status === 'errored' && 'text-status-red',
          )}
        >
          {span}
        </span>
        <span>{fmtTokens(session.total_tokens)} tok</span>
        <span>{shortModel(session.model)}</span>
        {session.cost_usd != null && <span>{fmtCost(session.cost_usd)}</span>}
        {session.error_count > 0 && (
          <span className="text-status-red">{session.error_count} err</span>
        )}
        <span className="text-muted-foreground/60">
          {session.session_id.slice(0, 8)}
        </span>
      </div>

      <div className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground/70">
        {shortCwd(session.cwd)}
      </div>
    </Link>
  )
}
