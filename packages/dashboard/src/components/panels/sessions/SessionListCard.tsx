import type { Session } from '@magpie/core'
import { Link } from '@tanstack/react-router'
import { GitBranch } from 'lucide-react'
import type React from 'react'
import { Badge } from '@/components/ui/Badge'
import { mergeClassNames } from '@/components/ui/utils'
import {
  fmtCost,
  fmtSpan,
  fmtTokens,
  relTime,
  shortCwd,
  shortId,
  shortModel,
  splitCwd,
} from '@/lib/format'

/**
 * Lifecycle label used to colour the status pill and the active-row accent.
 * Derived client-side — see {@link deriveSessionStatus}.
 */
export type SessionStatus = 'active' | 'errored' | 'completed' | 'unknown'

/**
 * Maps a {@link Session} to a single visual lifecycle bucket.
 *
 * Post-#154, `ended_at` is set only by true end signals (today only
 * `claude -p` `type:'result'` events) — never by the MAX-event-timestamp
 * heuristic. That makes it the authoritative "completed" signal: a session
 * with `ended_at` set is definitively over regardless of any stale
 * heartbeat. This check fires *before* the `liveIds` lookup so a `claude -p`
 * session that just ended shows as Completed immediately, not Active for
 * one more heartbeat cycle.
 *
 * For interactive sessions, `ended_at` stays NULL indefinitely (no idle
 * heuristic in scope per #156); `liveIds` is the dashboard's heartbeat-
 * backed truth for what's still alive right now.
 *
 * Active wins over Errored because Active is about *lifecycle* (still
 * running vs ended), not quality — a long-running session that logged a
 * recoverable error is still the live thing the operator cares about.
 *
 * @param opts.session - Session row to classify
 * @param opts.liveIds - Set of session ids reported alive by the live endpoint
 */
export function deriveSessionStatus(opts: {
  session: Session
  liveIds: ReadonlySet<string>
}): SessionStatus {
  const { session, liveIds } = opts
  if (session.ended_at !== null) {
    // True end signal trumps heartbeat staleness. Errored-on-completion
    // still routes through the same definitive-end check.
    if (session.error_count > 0) return 'errored'
    if (session.stop_reason?.includes('error')) return 'errored'
    return 'completed'
  }
  if (liveIds.has(session.session_id)) return 'active'
  if (session.error_count > 0) return 'errored'
  if (session.stop_reason?.includes('error')) return 'errored'
  if (session.started_at === null) return 'unknown'
  // Interactive session that's not in liveIds — heartbeat ran out, no
  // result event yet. Until an idle heuristic ships, classify as Completed
  // rather than guess at staleness.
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
  // Post-#154 `last_event_ts` is the natural "last activity" timestamp —
  // present whenever the session has produced any JSONL event. `ended_at`
  // and `started_at` remain as graceful degradations for legacy rows the
  // operator hasn't re-synced yet.
  if (session.last_event_ts !== null)
    return new Date(session.last_event_ts).getTime()
  if (session.ended_at !== null) return new Date(session.ended_at).getTime()
  if (session.started_at !== null) return new Date(session.started_at).getTime()
  return 0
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

/** Props for {@link StatusPill}. */
interface StatusPillProps {
  status: SessionStatus
}

/**
 * Renders the coloured status badge (active / errored / completed) shown on
 * each session row, mapping the session's lifecycle status to the right tone
 * and label so the list scans at a glance.
 */
function StatusPill({ status }: StatusPillProps): React.ReactElement {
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

/**
 * Inline lineage indicator for the sessions list metadata strip (issue
 * #175). Two mutually exclusive states:
 *
 * - **Branch**: this row was branched from another session. Renders as
 *   "branched" — the verb communicates the relationship; the parent link
 *   lives on the detail page.
 * - **Has branches**: some other session was branched from this row.
 *   Renders the count because going from 1 to 7 branches is meaningful.
 *
 * Deliberately lives in the metadata strip (next to tokens / model /
 * short-id) rather than as a top-row pill so it doesn't compete with
 * StatusPill. Uses the same muted monospace treatment as the rest of the
 * strip — no color, no pill — so it reads as another fact, not a CTA.
 */
function LineageIndicator({
  session,
}: {
  session: Session
}): React.ReactElement | null {
  if (session.forked_from_session_id !== null) {
    return (
      <span
        className="inline-flex items-center gap-1"
        title="Branched from another session"
      >
        <GitBranch size={11} aria-hidden />
        <span>branched</span>
      </span>
    )
  }
  if (session.has_branches) {
    return (
      <span
        className="inline-flex items-center gap-1"
        title="Other sessions were branched from this one"
      >
        <GitBranch size={11} aria-hidden />
        <span>has branches</span>
      </span>
    )
  }
  return null
}

/** Props for the related-sessions list card — sibling sessions in the same project. */
export interface SessionListCardProps {
  session: Session
  status: SessionStatus
  /** Slugs of tags currently being filtered; clicked chips toggle them. */
  activeTagSlugs: readonly string[]
  onToggleTag: (slug: string) => void
  /**
   * Resolved human label for the Claude account active at the session's
   * `started_at` (issue #306, Phase 4). The parent computes this from
   * `useAccounts()` and the session's `account_id` so each row doesn't fire
   * its own catalog lookup. Null (or omitted) hides the chip — happens for
   * pre-Phase-2 sessions whose `account_id` is null.
   */
  accountLabel?: string | null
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
  accountLabel,
}: SessionListCardProps): React.ReactElement {
  const cwd = splitCwd(session.cwd)
  const projectLeaf = cwd.name === '—' ? 'unknown' : cwd.name
  const title = resolvedTitle(session)
  const span = fmtSpan(session.started_at, session.ended_at)
  let accent = 'border-l-border'
  if (status === 'active') accent = 'border-l-status-green/70'
  else if (status === 'errored') accent = 'border-l-status-red/70'

  return (
    <Link
      to="/sessions/$id"
      params={{ id: session.session_id }}
      className={mergeClassNames(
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
          {/* Show "active <relTime>" whenever there's a real last-activity
              timestamp. Pre-#154 this gated on `ended_at` because that was
              the only signal sync ever set; post-#154 interactive sessions
              have `ended_at === null` indefinitely so we'd lose the badge
              for them. `last_event_ts` is the natural replacement. */}
          {status !== 'active' &&
            (session.last_event_ts !== null || session.ended_at !== null) && (
              <span className="text-muted-foreground">
                <span className="text-muted-foreground/60">active </span>
                {relTime(session.last_event_ts ?? session.ended_at)}
              </span>
            )}
        </div>
      </div>

      <div className="mt-1.5 flex min-w-0 items-baseline gap-2">
        <span
          className={mergeClassNames(
            'shrink-0 font-mono text-xs',
            status === 'active' ? 'text-status-green' : 'text-primary',
          )}
        >
          {session.git_branch ?? 'HEAD'}
        </span>
        {title !== null && (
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
                onClick={(event: React.MouseEvent): void => {
                  event.preventDefault()
                  event.stopPropagation()
                  onToggleTag(tag.slug)
                }}
                className={mergeClassNames(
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
          className={mergeClassNames(
            status === 'active' && 'text-status-green',
            status === 'errored' && 'text-status-red',
          )}
        >
          {span}
        </span>
        <span>{fmtTokens(session.total_tokens)} tok</span>
        <span>{shortModel(session.model)}</span>
        {session.cost_usd !== null && <span>{fmtCost(session.cost_usd)}</span>}
        {session.error_count > 0 && (
          <span className="text-status-red">{session.error_count} err</span>
        )}
        <LineageIndicator session={session} />
        {accountLabel && (
          <span
            className="text-muted-foreground/80"
            title="Claude account active when this session started"
          >
            @{accountLabel}
          </span>
        )}
        <span className="text-muted-foreground/60">
          {shortId(session.session_id)}
        </span>
      </div>

      <div className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground/70">
        {shortCwd(session.cwd)}
      </div>
    </Link>
  )
}
