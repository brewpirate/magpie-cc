import type {
  Session,
  SessionBranch,
  SessionForkInfo,
  SessionGitBranch,
  SessionLineageSummary,
  SessionPr,
} from '@magpie/core'
import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronUp,
  Copy,
  GitBranch,
  GitPullRequest,
  Play,
  Sparkles,
} from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import { mergeClassNames } from '@/components/ui/utils'
import { relTime, shortCwd, shortId, shortModel, splitCwd } from '@/lib/format'

/** Formats a session's `started_at` as `MMM D, YYYY` for the header footer band. Returns `—` for null inputs. */
function formatStartedAt(startedAt: string | null): string {
  if (startedAt === null) return '—'
  const date = new Date(startedAt)
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/** Returns the directory name two levels up from `cwd` (the typical "project group" name like `ai-projects`). Null when the path is too shallow. */
function parentScopeOf(cwd: string | null): string | null {
  if (cwd === null) return null
  const parts = cwd.split('/').filter(Boolean)
  if (parts.length < 2) return null
  return parts[parts.length - 2] ?? null
}

/**
 * One of three lifecycle buckets shown in the lineage tree's per-node status
 * dot. Derived from a row's `last_event_ts` and `ended_at`:
 *
 * - `live`: ended_at is null AND last_event_ts is recent (≤5 min)
 * - `idle`: ended_at is null AND last_event_ts is older than 5 min
 * - `ended`: ended_at is set
 */
type LineageStatus = 'live' | 'idle' | 'ended'

/**
 * How recent a session's last event must be to count as "live" rather than
 * "idle" — five minutes. The threshold for {@link lineageStatusOf}.
 */
const LIVE_WINDOW_MS = 5 * 60 * 1000

/**
 * Classifies a lineage-tree node into live / idle / ended purely from its
 * persisted timestamps (no SSE state), which is all the tree has for sessions
 * other than the one being viewed. A node with no end and recent activity
 * (within {@link LIVE_WINDOW_MS}) is live; older means idle; an end timestamp
 * — or no activity at all — means ended.
 */
function lineageStatusOf(opts: {
  endedAt: string | null
  lastEventTs: string | null
}): LineageStatus {
  if (opts.endedAt !== null) return 'ended'
  if (opts.lastEventTs === null) return 'ended'
  const age = Date.now() - new Date(opts.lastEventTs).getTime()
  if (age <= LIVE_WINDOW_MS) return 'live'
  return 'idle'
}

/**
 * How long the "copied" / "failed" feedback stays visible on a copy button
 * before it resets to its idle icon.
 */
const COPY_FEEDBACK_MS = 1500

/**
 * Returns transient clipboard-copy state for a button. After a successful
 * write the indicator stays `'copied'` for ~1.5 s; on failure it surfaces
 * `'failed'` for the same window so the user knows the action didn't take
 * effect (rather than the prior silent `.catch(() => {})`).
 */
function useClipboardCopy(): {
  state: 'idle' | 'copied' | 'failed'
  copy: (text: string) => void
} {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = (text: string): void => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setState('copied')
        setTimeout(() => setState('idle'), COPY_FEEDBACK_MS)
      })
      .catch(() => {
        setState('failed')
        setTimeout(() => setState('idle'), COPY_FEEDBACK_MS)
      })
  }
  return { state, copy }
}

/** Props for the session-detail-page identity header. Each optional field is a separate JSONL-derived data slice the header renders when present. */
export interface SessionIdentityProps {
  session: Session
  eventCount: number | undefined
  liveState: 'connecting' | 'live' | 'idle' | 'off'
  /**
   * Immediate-parent pointer if this session was branched from another via
   * `/branch`, `/rewind`, or `claude --resume <id> --fork-session`. Issue
   * #175.
   */
  forkedFrom?: SessionForkInfo | null
  /**
   * Sessions branched off this one. Issue #175.
   */
  branches?: readonly SessionBranch[]
  /**
   * Every unique gitBranch value seen in this session's events (issue
   * #178). Sorted last-active first by the server. Empty array on
   * sessions that pre-date migration 007 until the backfill runs.
   */
  gitBranches?: readonly SessionGitBranch[]
  /**
   * Pull requests referenced by this session's `pr-link` events (issue
   * #179). Empty array hides the PRs row entirely.
   */
  pullRequests?: readonly SessionPr[]
  /**
   * Recursive ancestor/descendant counts + max depth across the fork tree
   * (issue #180). NULL when the detail response hasn't parsed yet; in
   * that state the summary chips fall back to the immediate-hop counts
   * we already have via {@link branches}.
   */
  lineageSummary?: SessionLineageSummary | null
  titleSlot: React.ReactNode
  tagSlot: React.ReactNode
}

/**
 * Session detail page header — v5 "combined identity + lineage" layout from
 * `.local/designs/sessions/session-header-recommendations.html`. Issue #175.
 *
 * Structure:
 * 1. **Identity zone** — status pill, large title, labelled facts grid
 *    (Project / Path / Branches / [PRs when data lands] / Lineage), and a
 *    right-side action column with one primary CTA ("Resume in Claude").
 * 2. **Expanded lineage band** — full-width below identity when any branch
 *    is live OR the user expands. Shows ancestors / self / forks with
 *    per-node status dots and a column-header row.
 * 3. **Footer band** — session uuid + model + started date in muted mono.
 *
 * Data extensions deferred to follow-up issues:
 * - Multi-branch tracking per session (today: single `git_branch` captured)
 * - PR refs from JSONL (`prNumber` / `prRepository` / `prUrl` exist in the
 *   raw events but sync doesn't capture them). PRs row hides when empty.
 * - Multi-level ancestor/descendant traversal for the lineage tree. Today:
 *   immediate parent + immediate children only; summary chip counts reflect
 *   what we know.
 */
export function SessionIdentity({
  session,
  eventCount: _eventCount,
  liveState,
  forkedFrom = null,
  branches = [],
  gitBranches = [],
  pullRequests = [],
  lineageSummary = null,
  titleSlot,
  tagSlot,
}: SessionIdentityProps): React.ReactElement {
  const hasLineage = forkedFrom !== null || branches.length > 0

  // Lineage tree expands by default when something is live (the urgency
  // cue v5 calls out), otherwise stays collapsed. Manual toggle overrides.
  const liveBranchCount = useMemo(
    () =>
      branches.filter(
        (branch) =>
          lineageStatusOf({
            endedAt: branch.ended_at,
            lastEventTs: branch.last_event_ts,
          }) === 'live',
      ).length,
    [branches],
  )
  const [treeExpanded, setTreeExpanded] = useState<boolean | null>(null)
  const isTreeExpanded = treeExpanded ?? (hasLineage && liveBranchCount > 0)

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      {/* Zone 1 — Identity */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-4 px-6 pt-5 pb-5">
        <div className="min-w-0 space-y-3">
          <StatusPill
            liveState={liveState}
            endedAt={session.ended_at}
            lastEventTs={session.last_event_ts}
            startedAt={session.started_at}
          />

          <div className="flex min-w-0 items-baseline gap-3">
            <div className="min-w-0 flex-1 truncate font-semibold text-2xl text-foreground tracking-tight">
              {titleSlot}
            </div>
          </div>

          <FactsGrid
            session={session}
            forkedFrom={forkedFrom}
            branches={branches}
            gitBranches={gitBranches}
            pullRequests={pullRequests}
            lineageSummary={lineageSummary}
            liveBranchCount={liveBranchCount}
            isTreeExpanded={isTreeExpanded}
            onToggleTree={(): void =>
              setTreeExpanded((prev) => !(prev ?? isTreeExpanded))
            }
            tagSlot={tagSlot}
          />
        </div>

        <ActionsColumn sessionId={session.session_id} />
      </div>

      {/* Zone 2 — Expanded lineage tree band (optional) */}
      {hasLineage && isTreeExpanded && (
        <LineageTreeBlock
          sessionId={session.session_id}
          sessionTitle={session.user_title ?? session.title}
          sessionEndedAt={session.ended_at}
          sessionLastEventTs={session.last_event_ts}
          forkedFrom={forkedFrom}
          branches={branches}
        />
      )}

      {/* Zone 3 — Footer band */}
      <FooterBand session={session} />
    </div>
  )
}

/**
 * Status pill at the top of the identity zone — "Live · 5m" / "Ended · 8d
 * ago" / "Idle · 2h". The single most-glanceable fact on the page; sized
 * up to read from a distance.
 */
function statusFromLiveState(opts: {
  liveState: 'connecting' | 'live' | 'idle' | 'off'
  endedAt: string | null
  lastEventTs: string | null
}): LineageStatus {
  if (opts.liveState === 'live') return 'live'
  if (opts.liveState === 'connecting') return 'idle'
  return lineageStatusOf({
    endedAt: opts.endedAt,
    lastEventTs: opts.lastEventTs,
  })
}

/**
 * Display text for the headline {@link StatusPill}, keyed by lifecycle status.
 */
const STATUS_LABEL: Record<LineageStatus, string> = {
  live: 'Live',
  idle: 'Idle',
  ended: 'Ended',
}

/**
 * Dot colour for the headline {@link StatusPill}, keyed by lifecycle status:
 * green for live, amber for idle, muted for ended.
 */
const STATUS_DOT_CLASS: Record<LineageStatus, string> = {
  live: 'bg-status-green',
  idle: 'bg-status-amber',
  ended: 'bg-muted-foreground/50',
}

/**
 * The headline lifecycle badge in the identity panel — live / idle / ended —
 * with the time elapsed since the last activity. Reconciles the SSE connection
 * state (`liveState`) with the persisted row timestamps so a momentarily
 * disconnected-but-recent session still reads as live rather than ended.
 */
function StatusPill({
  liveState,
  endedAt,
  lastEventTs,
  startedAt: _startedAt,
}: {
  liveState: 'connecting' | 'live' | 'idle' | 'off'
  endedAt: string | null
  lastEventTs: string | null
  startedAt: string | null
}): React.ReactElement {
  const status = statusFromLiveState({ liveState, endedAt, lastEventTs })
  const sinceTs = endedAt ?? lastEventTs
  const label = STATUS_LABEL[status]
  const dotClass = STATUS_DOT_CLASS[status]
  const animate = status === 'live' || liveState === 'connecting'

  return (
    <div className="inline-flex items-center gap-2 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      <span
        className={mergeClassNames(
          'size-1.5 rounded-full',
          dotClass,
          animate && 'animate-pulse',
        )}
        aria-hidden
      />
      <span>{label}</span>
      {sinceTs !== null && (
        <>
          <span className="text-muted-foreground/40">·</span>
          <span>{relTime(sinceTs)}</span>
        </>
      )}
    </div>
  )
}

/**
 * Labelled facts grid — 72px label column, 1fr value column. The "heart of
 * the rework": Project / Path / Branches / Lineage all share one visual
 * pattern instead of each living in its own bespoke row. The PRs row
 * (commented placeholder) joins this grid once `prNumber` / `prRepository`
 * / `prUrl` are captured from the JSONL.
 */
function FactsGrid({
  session,
  forkedFrom,
  branches,
  gitBranches,
  pullRequests,
  lineageSummary,
  liveBranchCount,
  isTreeExpanded,
  onToggleTree,
  tagSlot,
}: {
  session: Session
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
  gitBranches: readonly SessionGitBranch[]
  pullRequests: readonly SessionPr[]
  lineageSummary: SessionLineageSummary | null
  liveBranchCount: number
  isTreeExpanded: boolean
  onToggleTree: () => void
  tagSlot: React.ReactNode
}): React.ReactElement {
  const projectLeaf = splitCwd(session.cwd).name
  const scope = parentScopeOf(session.cwd)
  const hasLineage = forkedFrom !== null || branches.length > 0

  return (
    <dl className="grid grid-cols-[72px_minmax(0,1fr)] items-baseline gap-x-3.5 gap-y-1.5">
      <FactLabel>Project</FactLabel>
      <FactValue>
        <span className="font-medium text-[13px] text-foreground">
          {projectLeaf === '—' ? 'unknown' : projectLeaf}
        </span>
        {scope !== null && (
          <span className="text-muted-foreground/70">· {scope}</span>
        )}
        <CopyIcon text={projectLeaf} title="Copy project name" />
      </FactValue>

      <FactLabel>Path</FactLabel>
      <FactValue>
        <span className="truncate">{shortCwd(session.cwd)}</span>
        {session.cwd !== null && (
          <CopyIcon text={session.cwd} title="Copy path" />
        )}
      </FactValue>

      <FactLabel>Branch</FactLabel>
      <FactValue>
        <GitBranchChips
          gitBranches={gitBranches}
          fallbackBranch={session.git_branch}
        />
        {session.model !== null && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
            <Sparkles size={10} aria-hidden />
            {shortModel(session.model)}
          </span>
        )}
      </FactValue>

      {pullRequests.length > 0 && (
        <>
          <FactLabel>PRs</FactLabel>
          <FactValue>
            <PrChips pullRequests={pullRequests} />
          </FactValue>
        </>
      )}

      {hasLineage && (
        <>
          <FactLabel>Lineage</FactLabel>
          <FactValue>
            <LineageSummary
              forkedFrom={forkedFrom}
              branches={branches}
              liveBranchCount={liveBranchCount}
              lineageSummary={lineageSummary}
            />
            <button
              type="button"
              onClick={onToggleTree}
              className="inline-flex items-center gap-1 rounded border border-transparent px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
              title={isTreeExpanded ? 'Collapse tree' : 'Expand tree'}
            >
              {isTreeExpanded ? (
                <ChevronUp size={11} aria-hidden />
              ) : (
                <ChevronDown size={11} aria-hidden />
              )}
              <span>{isTreeExpanded ? 'Collapse' : 'Expand'} tree</span>
            </button>
          </FactValue>
        </>
      )}

      {session.tags.length > 0 && (
        <>
          <FactLabel>Tags</FactLabel>
          <FactValue>{tagSlot}</FactValue>
        </>
      )}

      {(session.resume_count > 0 ||
        session.compact_count > 0 ||
        session.clear_count > 0) && (
        <>
          <FactLabel>Lifecycle</FactLabel>
          <FactValue>
            <LifecycleCounts
              resume={session.resume_count}
              compact={session.compact_count}
              clear={session.clear_count}
            />
          </FactValue>
        </>
      )}
    </dl>
  )
}

/**
 * Within-session lifecycle counters (issue #176). Renders the three
 * suffixed `SessionStart` hook subtypes — resume / compact / clear —
 * each as a small `Nx label` chip. Counts of zero are omitted entirely
 * so the row reads only the events that actually happened.
 */
function LifecycleCounts({
  resume,
  compact,
  clear,
}: {
  resume: number
  compact: number
  clear: number
}): React.ReactElement {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[12px] text-muted-foreground">
      {resume > 0 && (
        <span title="Times this session was reopened via /resume">
          <span className="font-semibold text-foreground">{resume}×</span>{' '}
          resumed
        </span>
      )}
      {compact > 0 && (
        <span title="Times this session was compacted via /compact (auto or manual)">
          <span className="font-semibold text-foreground">{compact}×</span>{' '}
          compacted
        </span>
      )}
      {clear > 0 && (
        <span title="Times this session was cleared via /clear">
          <span className="font-semibold text-foreground">{clear}×</span>{' '}
          cleared
        </span>
      )}
    </span>
  )
}

/**
 * The label cell (`<dt>`) of a fact row in the identity panel's definition
 * list. Renders the small uppercase caption (cwd, branch, model, …) beside its
 * {@link FactValue}.
 */
function FactLabel({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <dt className="select-none pt-1 font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </dt>
  )
}

/**
 * The value cell (`<dd>`) of a fact row in the identity panel's definition
 * list. Wraps and aligns its children so multi-chip values (branches, PRs)
 * flow cleanly beside their {@link FactLabel}.
 */
function FactValue({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[12px] text-muted-foreground/90">
      {children}
    </dd>
  )
}

/**
 * How many git-branch chips render before the rest collapse behind a "+N more"
 * toggle, keeping a session that touched many branches from overflowing the
 * facts row.
 */
const GIT_BRANCH_VISIBLE_COUNT = 3

/**
 * Multi-chip git branch row (issue #178). The first
 * {@link GIT_BRANCH_VISIBLE_COUNT} branches render unconditionally with
 * the `is_last_active` row marked primary; the rest are tucked behind a
 * "+N more" toggle that expands inline. Falls back to the legacy single
 * chip from `session.git_branch` when `gitBranches` is empty — relevant
 * during the window between migration 007 and the first sync that
 * populates the new table.
 */
function GitBranchChips({
  gitBranches,
  fallbackBranch,
}: {
  gitBranches: readonly SessionGitBranch[]
  fallbackBranch: string | null
}): React.ReactElement {
  const [expanded, setExpanded] = useState(false)

  if (gitBranches.length === 0) {
    const name = fallbackBranch ?? 'HEAD'
    return <GitBranchChip name={name} primary />
  }

  const visible = expanded
    ? gitBranches
    : gitBranches.slice(0, GIT_BRANCH_VISIBLE_COUNT)
  const hidden = gitBranches.length - visible.length

  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1.5">
      {visible.map((branch) => (
        <GitBranchChip
          key={branch.git_branch}
          name={branch.git_branch}
          primary={branch.is_last_active}
          title={`Last seen ${branch.last_seen_at}`}
        />
      ))}
      {hidden > 0 && (
        <button
          type="button"
          onClick={(): void => setExpanded(true)}
          className="inline-flex items-center rounded border border-transparent px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
          title={`Show ${hidden} more branch${hidden === 1 ? '' : 'es'}`}
        >
          +{hidden} more
        </button>
      )}
      {expanded && gitBranches.length > GIT_BRANCH_VISIBLE_COUNT && (
        <button
          type="button"
          onClick={(): void => setExpanded(false)}
          className="inline-flex items-center rounded border border-transparent px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
        >
          collapse
        </button>
      )}
    </span>
  )
}

/**
 * A single git-branch pill in the facts panel. The `primary` variant (the
 * last-active branch) gets the accent treatment so the currently-relevant
 * branch stands out among several.
 */
function GitBranchChip({
  name,
  primary,
  title,
}: {
  name: string
  primary: boolean
  title?: string
}): React.ReactElement {
  const className = primary
    ? 'border-primary/40 bg-primary/5 text-primary'
    : 'border-border bg-background/30 text-muted-foreground'
  return (
    <span
      className={mergeClassNames(
        'inline-flex max-w-[260px] items-center gap-1.5 truncate rounded-md border px-2 py-0.5 font-mono text-[11px]',
        className,
      )}
      title={title}
    >
      <GitBranch size={10} aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  )
}

/**
 * PR chips (issue #179). State-less `#NNN` pills linking to each PR. State
 * colours (merged / open / draft) are deferred — they require a GitHub
 * API call with caching, tracked separately. Opens in a new tab; click
 * doesn't bubble to any enclosing navigation.
 */
function PrChips({
  pullRequests,
}: {
  pullRequests: readonly SessionPr[]
}): React.ReactElement {
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1.5">
      {pullRequests.map((pr) => (
        <a
          key={`${pr.pr_repository}#${pr.pr_number}`}
          href={pr.pr_url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event: React.MouseEvent): void => event.stopPropagation()}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-background/30 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
          title={`${pr.pr_repository}#${pr.pr_number}`}
        >
          <GitPullRequest size={10} aria-hidden />#{pr.pr_number}
        </a>
      ))}
    </span>
  )
}

/**
 * A bare copy-to-clipboard icon button placed next to a fact value (e.g. cwd,
 * branch) so the operator can grab it without selecting text. Shows transient
 * copied/failed state via {@link useClipboardCopy}.
 */
function CopyIcon({
  text,
  title,
}: {
  text: string
  title: string
}): React.ReactElement {
  const { state, copy } = useClipboardCopy()
  return (
    <button
      type="button"
      onClick={(e: React.MouseEvent): void => {
        e.preventDefault()
        e.stopPropagation()
        copy(text)
      }}
      className="inline-flex items-center px-1 text-muted-foreground/50 transition-colors hover:text-foreground"
      title={title}
    >
      {state === 'copied' && (
        <span className="font-mono text-[10px] text-status-green">copied</span>
      )}
      {state === 'failed' && (
        <span className="font-mono text-[10px] text-status-red">failed</span>
      )}
      {state === 'idle' && <Copy size={11} aria-hidden />}
    </button>
  )
}

/**
 * Lineage summary chips — one line of v5 facts: "branched · parents N ·
 * forks N · max depth +N · X live now". `parents` and `max depth` render
 * only when ≥ 2 (singular parent is implied by the branched-from chip;
 * depth 1 is implied by the `forks` count). `forks` shows
 * `descendant_count` from the recursive CTE so multi-level trees
 * surface the full subtree size, not just immediate children.
 */
function LineageSummary({
  forkedFrom,
  branches,
  liveBranchCount,
  lineageSummary,
}: {
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
  liveBranchCount: number
  lineageSummary: SessionLineageSummary | null
}): React.ReactElement {
  // Prefer the recursive counts when available (issue #180). `forks` shows
  // total descendants (subtree size) rather than just the immediate-children
  // count, which matches what the v5 design calls for. The `parents N` and
  // `max depth +N` chips are gated to only render when they carry new info
  // beyond what the existing chips already convey.
  const totalForks = lineageSummary?.descendant_count ?? branches.length
  const ancestorCount = lineageSummary?.ancestor_count ?? 0
  const maxDepth = lineageSummary?.max_depth ?? 0

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {forkedFrom !== null && (
        <SummaryChip>
          <span className="text-muted-foreground/70">branched</span>
          {forkedFrom.root_exists ? (
            <Link
              to="/sessions/$id"
              params={{ id: forkedFrom.session_id }}
              className="font-semibold text-primary hover:underline"
              title={`Branch cut at message ${forkedFrom.message_uuid}`}
            >
              {shortId(forkedFrom.session_id)}
            </Link>
          ) : (
            <span
              className="font-semibold text-muted-foreground"
              title={`Branch cut at message ${forkedFrom.message_uuid}`}
            >
              {shortId(forkedFrom.session_id)}
              <span className="text-[10px]"> (no longer available)</span>
            </span>
          )}
        </SummaryChip>
      )}
      {ancestorCount > 1 && (
        <SummaryChip>
          <span className="text-muted-foreground/70">parents</span>
          <span className="font-semibold text-foreground">{ancestorCount}</span>
        </SummaryChip>
      )}
      {totalForks > 0 && (
        <SummaryChip>
          <span className="text-muted-foreground/70">forks</span>
          <span className="font-semibold text-foreground">{totalForks}</span>
        </SummaryChip>
      )}
      {maxDepth > 1 && (
        <SummaryChip>
          <span className="text-muted-foreground/70">max depth</span>
          <span className="font-semibold text-foreground">+{maxDepth}</span>
        </SummaryChip>
      )}
      {liveBranchCount > 0 && (
        <SummaryChip variant="live">
          <span
            className="size-1.5 animate-pulse rounded-full bg-status-green"
            aria-hidden
          />
          <span className="font-semibold">{liveBranchCount}</span>
          <span>live now</span>
        </SummaryChip>
      )}
    </span>
  )
}

/**
 * A small pill in the header summary strip (e.g. event count, duration). The
 * optional `live` variant tints it green to flag an in-progress session.
 */
function SummaryChip({
  children,
  variant,
}: {
  children: React.ReactNode
  variant?: 'live'
}): React.ReactElement {
  return (
    <span
      className={mergeClassNames(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px]',
        variant === 'live'
          ? 'border-status-green/40 bg-status-green/5 text-status-green'
          : 'border-border bg-background/30 text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

/**
 * Right-side action column — primary CTA ("Resume in Claude") with a
 * compact secondary ("Branch session") below. Both copy a `claude` command
 * to the clipboard; the dashboard doesn't yet shell out to a terminal, so
 * the affordance is paste-to-shell. The primary uses the design's blue
 * accent; the secondary stays ghost-style to avoid two competing CTAs.
 */
function ActionsColumn({
  sessionId,
}: {
  sessionId: string
}): React.ReactElement {
  return (
    <div className="flex shrink-0 flex-col items-stretch gap-1.5">
      <CopyCommandButton
        command={`claude --resume ${sessionId}`}
        label="Resume in Claude"
        icon={<Play size={11} aria-hidden />}
        variant="primary"
      />
      <CopyCommandButton
        command={`claude --resume ${sessionId} --fork-session`}
        label="Branch session"
        icon={<GitBranch size={11} aria-hidden />}
        variant="ghost"
      />
    </div>
  )
}

/**
 * Button that copies a `claude` CLI command to the clipboard (e.g. resume /
 * branch this session), since the dashboard can't yet shell out to a terminal
 * — the affordance is paste-to-shell. Shows transient "Copied" / "Copy failed"
 * feedback and supports a primary vs ghost visual weight.
 */
function CopyCommandButton({
  command,
  label,
  icon,
  variant,
}: {
  command: string
  label: string
  icon: React.ReactNode
  variant: 'primary' | 'ghost'
}): React.ReactElement {
  const { state, copy } = useClipboardCopy()
  const baseClass =
    'inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 font-sans text-[12px] font-medium transition-colors'
  const variantClass =
    variant === 'primary'
      ? 'bg-primary text-primary-foreground hover:bg-primary/90'
      : 'border border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
  let displayLabel = label
  if (state === 'copied') displayLabel = 'Copied'
  else if (state === 'failed') displayLabel = 'Copy failed'
  return (
    <button
      type="button"
      onClick={(): void => copy(command)}
      className={mergeClassNames(baseClass, variantClass)}
      title={`Copies: ${command}`}
    >
      {icon}
      <span>{displayLabel}</span>
    </button>
  )
}

/**
 * Expanded lineage tree (v5 dense form). Full-width band beneath the
 * identity zone. Renders: legend → column headers → ancestors section →
 * self row → forks section. Per-node status dots are colour-coded
 * (live / idle / ended / self), the self row gets a dashed primary
 * outline. v5's depth-2+ inline expansion and `+N more` truncation are
 * deferred until multi-level lineage data lands; today we only have
 * immediate parent + immediate children so depth >1 doesn't exist.
 */
function LineageTreeBlock({
  sessionId,
  sessionTitle,
  sessionEndedAt,
  sessionLastEventTs,
  forkedFrom,
  branches,
}: {
  sessionId: string
  sessionTitle: string | null
  sessionEndedAt: string | null
  sessionLastEventTs: string | null
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
}): React.ReactElement {
  const selfStatus = lineageStatusOf({
    endedAt: sessionEndedAt,
    lastEventTs: sessionLastEventTs,
  })

  return (
    <div className="space-y-2 border-border/60 border-t bg-background/40 px-6 py-4">
      <Legend />

      <div className="rounded-md border border-border/40 bg-card/30">
        <div className="grid grid-cols-[14px_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-border/40 border-b px-3 py-1.5 font-bold font-mono text-[9px] text-muted-foreground/70 uppercase tracking-widest">
          <span />
          <span className="flex items-center gap-3">
            <span>id</span>
            <span className="text-muted-foreground/40">title</span>
          </span>
          <span className="text-right">state</span>
          <span className="text-right">when</span>
        </div>

        <ul className="space-y-px px-2 py-1.5">
          {forkedFrom !== null && <ParentRow forkedFrom={forkedFrom} />}

          <SelfRow
            sessionId={sessionId}
            title={sessionTitle}
            status={selfStatus}
            sinceTs={sessionEndedAt ?? sessionLastEventTs}
          />

          {branches.length > 0 && (
            <SectionLabel>↓ Forks ({branches.length})</SectionLabel>
          )}
          {branches.map((branch, index) => (
            <BranchRow
              key={branch.session_id}
              branch={branch}
              isLast={index === branches.length - 1}
            />
          ))}
        </ul>
      </div>
    </div>
  )
}

/**
 * The colour key for the lineage tree's status dots (live / idle / ended /
 * this session), so a reader can decode the dots without hovering each node.
 */
function Legend(): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border/50 border-dashed bg-background/30 px-2.5 py-1 font-mono text-[10px] text-muted-foreground">
      <span className="font-semibold text-muted-foreground/80 uppercase tracking-widest">
        Legend
      </span>
      <LegendItem dotClass="bg-status-green">live (≤5m)</LegendItem>
      <LegendItem dotClass="bg-status-amber">idle</LegendItem>
      <LegendItem dotClass="bg-muted-foreground/50">ended</LegendItem>
      <LegendItem dotClass="bg-primary ring-2 ring-primary/30">
        this session
      </LegendItem>
    </div>
  )
}

/**
 * One dot-plus-text entry in the lineage tree's {@link Legend}, mapping a dot
 * colour to the status it represents.
 */
function LegendItem({
  dotClass,
  children,
}: {
  dotClass: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={mergeClassNames('size-1.5 shrink-0 rounded-full', dotClass)}
        aria-hidden
      />
      <span>{children}</span>
    </span>
  )
}

/**
 * A divider-with-text header separating sections of the lineage tree (e.g.
 * "Branches"), rendered as a tree-list item so it sits inline with the rows it
 * groups.
 */
function SectionLabel({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <li className="flex items-center gap-2 px-1 pt-2 pb-1 font-mono text-[9px] text-muted-foreground/60 uppercase tracking-widest">
      <span>{children}</span>
      <span aria-hidden className="h-px flex-1 bg-border/40" />
    </li>
  )
}

/**
 * The "Ancestors" header plus the single parent node this session was forked
 * from. Links to the parent when its session still exists, and notes "(no
 * longer available)" when the root was pruned. Tooltips the message the branch
 * was cut at.
 */
function ParentRow({
  forkedFrom,
}: {
  forkedFrom: SessionForkInfo
}): React.ReactElement {
  return (
    <>
      <li className="flex items-center gap-1 px-1 pt-1 pb-0.5 font-mono text-[9px] text-muted-foreground/60 uppercase tracking-widest">
        <span>↑ Ancestors (1)</span>
        <span aria-hidden className="ml-2 h-px flex-1 bg-border/40" />
      </li>
      <TreeRow
        href={
          forkedFrom.root_exists ? `/sessions/${forkedFrom.session_id}` : null
        }
        hash={shortId(forkedFrom.session_id)}
        title={null}
        positionTag="parent"
        statusDot={<TreeDot status="ended" />}
        statusPill={null}
        when={null}
        titleTooltip={`Branch cut at message ${forkedFrom.message_uuid}`}
        trailingNote={
          forkedFrom.root_exists ? undefined : '(no longer available)'
        }
      />
    </>
  )
}

/**
 * The lineage-tree row for the session currently being viewed. Visually
 * highlighted (primary dashed border, "this" tag, self-coloured dot) so the
 * operator can immediately locate where they are within the fork tree.
 */
function SelfRow({
  sessionId,
  title,
  status,
  sinceTs,
}: {
  sessionId: string
  title: string | null
  status: LineageStatus
  sinceTs: string | null
}): React.ReactElement {
  return (
    <li className="my-1 grid grid-cols-[14px_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-md border border-primary/30 border-dashed bg-primary/5 px-3 py-1">
      <span />
      <span className="flex min-w-0 items-baseline gap-2 truncate font-mono text-[11px]">
        <TreeDot status="self" />
        <span className="font-semibold text-primary">{shortId(sessionId)}</span>
        {title !== null && (
          <span className="truncate text-foreground">{title}</span>
        )}
        <PositionTag>this</PositionTag>
      </span>
      <StatusPillSmall status={status} />
      <When timestamp={sinceTs} />
    </li>
  )
}

/**
 * A descendant (forked) session in the lineage tree. Derives its own lifecycle
 * status, draws the box-drawing indent glyph (└─ for the last child, ├─
 * otherwise), and swaps its status pill for a nested-count chip when it has
 * descendants of its own.
 */
function BranchRow({
  branch,
  isLast,
}: {
  branch: SessionBranch
  isLast: boolean
}): React.ReactElement {
  const status = lineageStatusOf({
    endedAt: branch.ended_at,
    lastEventTs: branch.last_event_ts,
  })
  const label = branch.user_title ?? branch.title
  const when = branch.last_event_ts ?? branch.started_at
  const indent = isLast ? '└─' : '├─'
  // The status column shows lifecycle (live/idle/ended) by default but
  // swaps to "+N nested" when this branch has its own descendants (issue
  // #180). The status dot beside the hash still conveys lifecycle, so the
  // pill swap loses no information.
  const statusSlot =
    branch.nested_count > 0 ? (
      <NestedCountChip count={branch.nested_count} />
    ) : (
      <StatusPillSmall status={status} />
    )
  return (
    <TreeRow
      href={`/sessions/${branch.session_id}`}
      hash={shortId(branch.session_id)}
      title={label}
      positionTag={null}
      indentGlyph={indent}
      statusDot={<TreeDot status={status} />}
      statusPill={statusSlot}
      when={when}
      titleTooltip={`Branched at message ${branch.message_uuid}`}
    />
  )
}

/**
 * Replaces the status pill on a branch row that has its own descendants,
 * showing how many sessions sit below it (issue #180). The lifecycle dot
 * beside the hash still conveys status, so swapping the pill loses no info.
 */
function NestedCountChip({ count }: { count: number }): React.ReactElement {
  return (
    <span
      className="rounded px-1.5 py-px font-bold font-mono text-primary text-xs uppercase tracking-widest"
      title={`${count} descendant${count === 1 ? '' : 's'} below this branch`}
    >
      +{count} nested
    </span>
  )
}

/**
 * The shared row primitive for every lineage-tree node (parent, self, branch).
 * Renders as a navigable {@link Link} when `href` is set and a plain row when
 * it isn't (used for parents whose root session no longer exists). Centralises
 * the four-column grid so all node kinds align regardless of which optional
 * slots they fill.
 */
function TreeRow({
  href,
  hash,
  title,
  positionTag,
  indentGlyph,
  statusDot,
  statusPill,
  when,
  titleTooltip,
  trailingNote,
}: {
  /** When null, the row renders as a non-link span — used for missing-root parents. */
  href: string | null
  hash: string
  title: string | null
  positionTag: string | null
  indentGlyph?: string
  statusDot: React.ReactNode
  statusPill: React.ReactNode
  when: string | null
  titleTooltip: string
  /** Optional muted text appended after the hash — e.g. "(no longer available)". */
  trailingNote?: string
}): React.ReactElement {
  const body = (
    <>
      <span className="text-center text-[10px] text-muted-foreground/50">
        {indentGlyph ?? ''}
      </span>
      <span className="flex min-w-0 items-baseline gap-2 truncate">
        {statusDot}
        <span
          className={mergeClassNames(
            href === null ? 'text-muted-foreground' : 'text-primary',
          )}
        >
          {hash}
        </span>
        {title !== null && (
          <span className="truncate text-muted-foreground">{title}</span>
        )}
        {positionTag !== null && <PositionTag>{positionTag}</PositionTag>}
        {trailingNote !== undefined && (
          <span className="text-[10px] text-muted-foreground/60">
            {trailingNote}
          </span>
        )}
      </span>
      <span className="text-right">{statusPill}</span>
      <When timestamp={when} />
    </>
  )
  /**
   * Shared grid layout for the row, applied to both the linked and non-linked
   * variants below so a parent with a missing root lines up with its siblings.
   */
  const rowClass =
    'grid grid-cols-[14px_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-md px-3 py-1 font-mono text-[11px]'
  return (
    <li>
      {href !== null ? (
        <Link
          to={href}
          className={mergeClassNames(
            rowClass,
            'transition-colors hover:bg-foreground/[0.03]',
          )}
          title={titleTooltip}
        >
          {body}
        </Link>
      ) : (
        <div className={rowClass} title={titleTooltip}>
          {body}
        </div>
      )}
    </li>
  )
}

/**
 * Dot styling per lineage status (plus the `self` highlight). The live variant
 * pulses and rings so an active session in the tree draws the eye; `self` uses
 * the primary accent to locate the current session at a glance.
 */
const TREE_DOT_CLASS: Record<LineageStatus | 'self', string> = {
  live: 'bg-status-green animate-pulse ring-2 ring-status-green/30',
  idle: 'bg-status-amber',
  ended: 'bg-muted-foreground/50',
  self: 'bg-primary ring-2 ring-primary/30',
}

/**
 * The small status dot beside each lineage-tree node's hash. Conveys lifecycle
 * (live/idle/ended) and additionally marks the current session via the `self`
 * variant, so the dot still carries lifecycle info even when the status pill
 * is swapped for a nested-count chip.
 */
function TreeDot({
  status,
}: {
  status: LineageStatus | 'self'
}): React.ReactElement {
  return (
    <span
      className={mergeClassNames(
        'size-1.5 shrink-0 self-center rounded-full',
        TREE_DOT_CLASS[status],
      )}
      aria-hidden
    />
  )
}

/**
 * Background/text classes for the compact {@link StatusPillSmall}, keyed by
 * lifecycle status. Kept separate from the dot classes so the pill and the dot
 * can be tuned independently.
 */
const STATUS_PILL_SMALL_CLASS: Record<LineageStatus, string> = {
  live: 'bg-status-green/15 text-status-green',
  idle: 'bg-status-amber/15 text-status-amber',
  ended: 'bg-muted/40 text-muted-foreground',
}

/**
 * Compact lifecycle pill (live / idle / ended) used in the dense lineage tree
 * rows, where the full-size {@link StatusPill} would be too heavy.
 */
function StatusPillSmall({
  status,
}: {
  status: LineageStatus
}): React.ReactElement {
  return (
    <span
      className={mergeClassNames(
        'rounded px-1.5 py-px font-bold font-mono text-[9px] uppercase tracking-widest',
        STATUS_PILL_SMALL_CLASS[status],
      )}
    >
      {status}
    </span>
  )
}

/**
 * A small outlined tag marking a node's role in the lineage tree (e.g.
 * "parent", "this"), so a reader can orient within the tree without tracing
 * the indentation.
 */
function PositionTag({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="rounded border border-border/60 px-1 py-px font-mono text-[9px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}

/**
 * The right-aligned relative-time cell in a lineage tree row (e.g. "3m ago").
 * Renders an empty span when there's no timestamp so the row's grid columns
 * stay aligned across nodes that do and don't have a time.
 */
function When({ timestamp }: { timestamp: string | null }): React.ReactElement {
  if (timestamp === null) return <span />
  return (
    <span className="text-right font-mono text-[10px] text-muted-foreground/70">
      {relTime(timestamp)}
    </span>
  )
}

/**
 * Footer band — session uuid (clickable to copy) + model + started date.
 * Visually subordinate (smaller, muted, tinted background, hairline above)
 * because the user rarely needs the uuid until they need to paste it.
 */
function FooterBand({ session }: { session: Session }): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-border/60 border-t bg-background/40 px-6 py-2.5 font-mono text-[10.5px] text-muted-foreground">
      <CopyableUuid uuid={session.session_id} />
      <div className="flex items-center gap-3">
        {session.model !== null && (
          <>
            <span className="font-semibold text-[9px] text-muted-foreground/60 uppercase tracking-widest">
              model
            </span>
            <span>{shortModel(session.model)}</span>
            <span className="text-border">|</span>
          </>
        )}
        <span className="font-semibold text-[9px] text-muted-foreground/60 uppercase tracking-widest">
          started
        </span>
        <span>{formatStartedAt(session.started_at)}</span>
      </div>
    </div>
  )
}

/**
 * Renders the full session UUID in the footer as a click-to-copy button, with
 * transient copied/failed feedback. Lives in the footer because the operator
 * rarely needs the raw id until they want to paste it into a command.
 */
function CopyableUuid({ uuid }: { uuid: string }): React.ReactElement {
  const { state, copy } = useClipboardCopy()
  return (
    <button
      type="button"
      onClick={(): void => copy(uuid)}
      className="inline-flex items-center gap-2 text-muted-foreground/70 transition-colors hover:text-foreground"
      title="Copy session id"
    >
      <span className="font-semibold text-[9px] text-muted-foreground/60 uppercase tracking-widest">
        session id
      </span>
      <span className="truncate">{uuid}</span>
      {state === 'copied' && <span className="text-status-green">copied</span>}
      {state === 'failed' && <span className="text-status-red">failed</span>}
      {state === 'idle' && <Copy size={11} aria-hidden />}
    </button>
  )
}
