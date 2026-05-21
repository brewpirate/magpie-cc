import type { Session, SessionBranch, SessionForkInfo } from '@helios/core'
import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronUp,
  Copy,
  GitBranch,
  Play,
  Sparkles,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { cn } from '@/components/ui/utils'
import { relTime, shortCwd, shortId, shortModel, splitCwd } from '@/lib/format'

function formatStartedAt(startedAt: string | null): string {
  if (startedAt == null) return '—'
  const date = new Date(startedAt)
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function parentScopeOf(cwd: string | null): string | null {
  if (cwd == null) return null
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

const LIVE_WINDOW_MS = 5 * 60 * 1000

function lineageStatusOf(opts: {
  endedAt: string | null
  lastEventTs: string | null
}): LineageStatus {
  if (opts.endedAt != null) return 'ended'
  if (opts.lastEventTs == null) return 'ended'
  const age = Date.now() - new Date(opts.lastEventTs).getTime()
  if (age <= LIVE_WINDOW_MS) return 'live'
  return 'idle'
}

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
  titleSlot: React.ReactNode
  tagSlot: React.ReactNode
  sessionPickerSlot: React.ReactNode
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
  titleSlot,
  tagSlot,
  sessionPickerSlot,
}: SessionIdentityProps) {
  const hasLineage = forkedFrom != null || branches.length > 0

  // Lineage tree expands by default when something is live (the urgency
  // cue v5 calls out), otherwise stays collapsed. Manual toggle overrides.
  const liveBranchCount = useMemo(
    () =>
      branches.filter(
        (b) =>
          lineageStatusOf({
            endedAt: b.ended_at,
            lastEventTs: b.last_event_ts,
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

          <div className="flex items-baseline gap-3 min-w-0">
            <div className="min-w-0 flex-1 truncate font-semibold text-2xl text-foreground tracking-tight">
              {titleSlot}
            </div>
          </div>

          <FactsGrid
            session={session}
            forkedFrom={forkedFrom}
            branches={branches}
            liveBranchCount={liveBranchCount}
            isTreeExpanded={isTreeExpanded}
            onToggleTree={() =>
              setTreeExpanded((prev) => !(prev ?? isTreeExpanded))
            }
            tagSlot={tagSlot}
            sessionPickerSlot={sessionPickerSlot}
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

const STATUS_LABEL: Record<LineageStatus, string> = {
  live: 'Live',
  idle: 'Idle',
  ended: 'Ended',
}

const STATUS_DOT_CLASS: Record<LineageStatus, string> = {
  live: 'bg-status-green',
  idle: 'bg-status-amber',
  ended: 'bg-muted-foreground/50',
}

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
}) {
  const status = statusFromLiveState({ liveState, endedAt, lastEventTs })
  const sinceTs = endedAt ?? lastEventTs
  const label = STATUS_LABEL[status]
  const dotClass = STATUS_DOT_CLASS[status]
  const animate = status === 'live' || liveState === 'connecting'

  return (
    <div className="inline-flex items-center gap-2 font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      <span
        className={cn(
          'size-1.5 rounded-full',
          dotClass,
          animate && 'animate-pulse',
        )}
        aria-hidden
      />
      <span>{label}</span>
      {sinceTs != null && (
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
  liveBranchCount,
  isTreeExpanded,
  onToggleTree,
  tagSlot,
  sessionPickerSlot,
}: {
  session: Session
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
  liveBranchCount: number
  isTreeExpanded: boolean
  onToggleTree: () => void
  tagSlot: React.ReactNode
  sessionPickerSlot: React.ReactNode
}) {
  const projectLeaf = splitCwd(session.cwd).name
  const scope = parentScopeOf(session.cwd)
  const gitBranchName = session.git_branch ?? 'HEAD'
  const hasLineage = forkedFrom != null || branches.length > 0

  return (
    <dl className="grid grid-cols-[72px_minmax(0,1fr)] items-baseline gap-x-3.5 gap-y-1.5">
      <FactLabel>Project</FactLabel>
      <FactValue>
        <span className="font-medium text-foreground text-[13px]">
          {projectLeaf === '—' ? 'unknown' : projectLeaf}
        </span>
        {scope != null && (
          <span className="text-muted-foreground/70">· {scope}</span>
        )}
        <CopyIcon text={projectLeaf} title="Copy project name" />
      </FactValue>

      <FactLabel>Path</FactLabel>
      <FactValue>
        <span className="truncate">{shortCwd(session.cwd)}</span>
        {session.cwd != null && (
          <CopyIcon text={session.cwd} title="Copy path" />
        )}
      </FactValue>

      <FactLabel>Branch</FactLabel>
      <FactValue>
        <span className="inline-flex max-w-[260px] items-center gap-1.5 truncate rounded-md border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-[11px] text-primary">
          <GitBranch size={10} aria-hidden />
          <span className="truncate">{gitBranchName}</span>
        </span>
        {session.model != null && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
            <Sparkles size={10} aria-hidden />
            {shortModel(session.model)}
          </span>
        )}
      </FactValue>

      {hasLineage && (
        <>
          <FactLabel>Lineage</FactLabel>
          <FactValue>
            <LineageSummary
              forkedFrom={forkedFrom}
              branches={branches}
              liveBranchCount={liveBranchCount}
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

      <FactLabel>Picker</FactLabel>
      <FactValue>{sessionPickerSlot}</FactValue>
    </dl>
  )
}

function FactLabel({ children }: { children: React.ReactNode }) {
  return (
    <dt className="select-none pt-1 font-mono text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">
      {children}
    </dt>
  )
}

function FactValue({ children }: { children: React.ReactNode }) {
  return (
    <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[12px] text-muted-foreground/90">
      {children}
    </dd>
  )
}

function CopyIcon({ text, title }: { text: string; title: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          })
          .catch(() => {})
      }}
      className="inline-flex items-center px-1 text-muted-foreground/50 transition-colors hover:text-foreground"
      title={title}
    >
      {copied ? (
        <span className="font-mono text-[10px] text-status-green">copied</span>
      ) : (
        <Copy size={11} aria-hidden />
      )}
    </button>
  )
}

/**
 * Lineage summary chips — one line, three facts at most. "branched · forks
 * N · X live now". v5's spec also calls for `max depth +N` and `parents N`
 * counts; those require multi-level traversal which we don't have yet, so
 * they're omitted today rather than mocked.
 */
function LineageSummary({
  forkedFrom,
  branches,
  liveBranchCount,
}: {
  forkedFrom: SessionForkInfo | null
  branches: readonly SessionBranch[]
  liveBranchCount: number
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {forkedFrom != null && (
        <SummaryChip>
          <span className="text-muted-foreground/70">branched</span>
          <Link
            to="/sessions/$id"
            params={{ id: forkedFrom.session_id }}
            className="font-semibold text-primary hover:underline"
            title={`Branch cut at message ${forkedFrom.message_uuid}`}
          >
            {shortId(forkedFrom.session_id)}
          </Link>
        </SummaryChip>
      )}
      {branches.length > 0 && (
        <SummaryChip>
          <span className="text-muted-foreground/70">forks</span>
          <span className="font-semibold text-foreground">
            {branches.length}
          </span>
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

function SummaryChip({
  children,
  variant,
}: {
  children: React.ReactNode
  variant?: 'live'
}) {
  return (
    <span
      className={cn(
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
function ActionsColumn({ sessionId }: { sessionId: string }) {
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
}) {
  const [copied, setCopied] = useState(false)
  const baseClass =
    'inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 font-sans text-[12px] font-medium transition-colors'
  const variantClass =
    variant === 'primary'
      ? 'bg-primary text-primary-foreground hover:bg-primary/90'
      : 'border border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          .writeText(command)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {})
      }}
      className={cn(baseClass, variantClass)}
      title={`Copies: ${command}`}
    >
      {icon}
      <span>{copied ? 'Copied' : label}</span>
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
}) {
  const selfStatus = lineageStatusOf({
    endedAt: sessionEndedAt,
    lastEventTs: sessionLastEventTs,
  })

  return (
    <div className="space-y-2 border-border/60 border-t bg-background/40 px-6 py-4">
      <Legend />

      <div className="rounded-md border border-border/40 bg-card/30">
        <div className="grid grid-cols-[14px_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-border/40 border-b px-3 py-1.5 font-mono text-[9px] font-bold text-muted-foreground/70 uppercase tracking-widest">
          <span />
          <span className="flex items-center gap-3">
            <span>id</span>
            <span className="text-muted-foreground/40">title</span>
          </span>
          <span className="text-right">state</span>
          <span className="text-right">when</span>
        </div>

        <ul className="space-y-px px-2 py-1.5">
          {forkedFrom != null && <ParentRow forkedFrom={forkedFrom} />}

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

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-dashed border-border/50 bg-background/30 px-2.5 py-1 font-mono text-[10px] text-muted-foreground">
      <span className="font-semibold uppercase tracking-widest text-muted-foreground/80">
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

function LegendItem({
  dotClass,
  children,
}: {
  dotClass: string
  children: React.ReactNode
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={cn('size-1.5 shrink-0 rounded-full', dotClass)}
        aria-hidden
      />
      <span>{children}</span>
    </span>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 px-1 pt-2 pb-1 font-mono text-[9px] text-muted-foreground/60 uppercase tracking-widest">
      <span>{children}</span>
      <span aria-hidden className="h-px flex-1 bg-border/40" />
    </li>
  )
}

function ParentRow({ forkedFrom }: { forkedFrom: SessionForkInfo }) {
  return (
    <>
      <li className="flex items-center gap-1 px-1 pt-1 pb-0.5 font-mono text-[9px] text-muted-foreground/60 uppercase tracking-widest">
        <span>↑ Ancestors (1)</span>
        <span aria-hidden className="ml-2 h-px flex-1 bg-border/40" />
      </li>
      <TreeRow
        href={`/sessions/${forkedFrom.session_id}`}
        hash={shortId(forkedFrom.session_id)}
        title={null}
        positionTag="parent"
        statusDot={<TreeDot status="ended" />}
        statusPill={null}
        when={null}
        titleTooltip={`Branch cut at message ${forkedFrom.message_uuid}`}
      />
    </>
  )
}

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
}) {
  return (
    <li className="my-1 grid grid-cols-[14px_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-md border border-dashed border-primary/30 bg-primary/5 px-3 py-1">
      <span />
      <span className="flex min-w-0 items-baseline gap-2 truncate font-mono text-[11px]">
        <TreeDot status="self" />
        <span className="font-semibold text-primary">{shortId(sessionId)}</span>
        {title != null && (
          <span className="truncate text-foreground">{title}</span>
        )}
        <PositionTag>this</PositionTag>
      </span>
      <StatusPillSmall status={status} />
      <When ts={sinceTs} />
    </li>
  )
}

function BranchRow({
  branch,
  isLast,
}: {
  branch: SessionBranch
  isLast: boolean
}) {
  const status = lineageStatusOf({
    endedAt: branch.ended_at,
    lastEventTs: branch.last_event_ts,
  })
  const label = branch.user_title ?? branch.title
  const when = branch.last_event_ts ?? branch.started_at
  const indent = isLast ? '└─' : '├─'
  return (
    <TreeRow
      href={`/sessions/${branch.session_id}`}
      hash={shortId(branch.session_id)}
      title={label}
      positionTag={null}
      indentGlyph={indent}
      statusDot={<TreeDot status={status} />}
      statusPill={<StatusPillSmall status={status} />}
      when={when}
      titleTooltip={`Branched at message ${branch.message_uuid}`}
    />
  )
}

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
}: {
  href: string
  hash: string
  title: string | null
  positionTag: string | null
  indentGlyph?: string
  statusDot: React.ReactNode
  statusPill: React.ReactNode
  when: string | null
  titleTooltip: string
}) {
  return (
    <li>
      <Link
        to={href}
        className="grid grid-cols-[14px_minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-md px-3 py-1 font-mono text-[11px] transition-colors hover:bg-foreground/[0.03]"
        title={titleTooltip}
      >
        <span className="text-center text-muted-foreground/50 text-[10px]">
          {indentGlyph ?? ''}
        </span>
        <span className="flex min-w-0 items-baseline gap-2 truncate">
          {statusDot}
          <span className="text-primary">{hash}</span>
          {title != null && (
            <span className="truncate text-muted-foreground">{title}</span>
          )}
          {positionTag != null && <PositionTag>{positionTag}</PositionTag>}
        </span>
        <span className="text-right">{statusPill}</span>
        <When ts={when} />
      </Link>
    </li>
  )
}

const TREE_DOT_CLASS: Record<LineageStatus | 'self', string> = {
  live: 'bg-status-green animate-pulse ring-2 ring-status-green/30',
  idle: 'bg-status-amber',
  ended: 'bg-muted-foreground/50',
  self: 'bg-primary ring-2 ring-primary/30',
}

function TreeDot({ status }: { status: LineageStatus | 'self' }) {
  return (
    <span
      className={cn(
        'size-1.5 shrink-0 self-center rounded-full',
        TREE_DOT_CLASS[status],
      )}
      aria-hidden
    />
  )
}

const STATUS_PILL_SMALL_CLASS: Record<LineageStatus, string> = {
  live: 'bg-status-green/15 text-status-green',
  idle: 'bg-status-amber/15 text-status-amber',
  ended: 'bg-muted/40 text-muted-foreground',
}

function StatusPillSmall({ status }: { status: LineageStatus }) {
  return (
    <span
      className={cn(
        'rounded px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-widest',
        STATUS_PILL_SMALL_CLASS[status],
      )}
    >
      {status}
    </span>
  )
}

function PositionTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded border border-border/60 px-1 py-px font-mono text-[9px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}

function When({ ts }: { ts: string | null }) {
  if (ts == null) return <span />
  return (
    <span className="text-right font-mono text-[10px] text-muted-foreground/70">
      {relTime(ts)}
    </span>
  )
}

/**
 * Footer band — session uuid (clickable to copy) + model + started date.
 * Visually subordinate (smaller, muted, tinted background, hairline above)
 * because the user rarely needs the uuid until they need to paste it.
 */
function FooterBand({ session }: { session: Session }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-border/60 border-t bg-background/40 px-6 py-2.5 font-mono text-[10.5px] text-muted-foreground">
      <CopyableUuid uuid={session.session_id} />
      <div className="flex items-center gap-3">
        {session.model != null && (
          <>
            <span className="font-semibold text-muted-foreground/60 text-[9px] uppercase tracking-widest">
              model
            </span>
            <span>{shortModel(session.model)}</span>
            <span className="text-border">|</span>
          </>
        )}
        <span className="font-semibold text-muted-foreground/60 text-[9px] uppercase tracking-widest">
          started
        </span>
        <span>{formatStartedAt(session.started_at)}</span>
      </div>
    </div>
  )
}

function CopyableUuid({ uuid }: { uuid: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          .writeText(uuid)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {})
      }}
      className="inline-flex items-center gap-2 text-muted-foreground/70 transition-colors hover:text-foreground"
      title="Copy session id"
    >
      <span className="font-semibold text-muted-foreground/60 text-[9px] uppercase tracking-widest">
        session id
      </span>
      <span className="truncate">{uuid}</span>
      {copied ? (
        <span className="text-status-green">copied</span>
      ) : (
        <Copy size={11} aria-hidden />
      )}
    </button>
  )
}

/**
 * Compact session-picker button — chevron + short id. Click handler is
 * supplied by the parent route so the recent-sessions list opens/closes
 * from that scope.
 */
export function SessionPickerButton({
  sessionId,
  open,
  onClick,
}: {
  sessionId: string
  open: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-muted-foreground text-xs transition-colors hover:bg-border"
    >
      {shortId(sessionId)}…
      <ChevronDown
        size={12}
        className={
          open ? 'rotate-180 transition-transform' : 'transition-transform'
        }
      />
    </button>
  )
}

/**
 * Recent-sessions dropdown body — the picker list that hangs off the
 * SessionPickerButton. Lives in the identity strip but the data fetch
 * stays on the route.
 */
export function SessionPickerList({
  recentSessions,
  onPick,
}: {
  recentSessions: Array<{
    session_id: string
    cwd: string | null
    started_at: string | null
    total_tokens: number
  }>
  onPick: (sessionId: string) => void
}) {
  return (
    <div className="mt-3 border-border border-t pt-3">
      <div className="mb-2 font-mono text-muted-foreground text-xs">
        Recent sessions
      </div>
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {recentSessions.length === 0 && (
          <div className="text-muted-foreground text-xs">Loading…</div>
        )}
        {recentSessions.map((session) => (
          <button
            type="button"
            key={session.session_id}
            onClick={() => onPick(session.session_id)}
            className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left font-mono text-xs transition-colors hover:bg-muted"
          >
            <span className="shrink-0 text-muted-foreground">
              {shortId(session.session_id)}
            </span>
            <span className="flex-1 truncate text-muted-foreground">
              {shortCwd(session.cwd)}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
