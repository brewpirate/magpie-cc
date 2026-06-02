import { errorMessage, type StruggleSignalKind } from '@magpie/core'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import { mergeClassNames } from '@/components/ui/utils'
import {
  useJudgeSignalFire,
  useSessionSignals,
  useUnjudgeSignalFire,
} from '@/hooks/useQueries'
import type { SignalFire, SignalLabelJudgment } from '@/lib/schemas'
import { SIGNAL_LABEL, summarizeEvidence } from './StruggleCard'

/**
 * Props for {@link SignalEvidence} — the session whose struggle-signal fires
 * should be loaded and presented for per-fire judging.
 */
interface SignalEvidenceProps {
  sessionId: string
}

/**
 * Concise inline help text per signal — sourced from `docs/signals/SX-*.md`
 * but hand-trimmed to one sentence so the labeling UI doesn't bury the
 * actual fires. The full docs are linked.
 */
const SIGNAL_HELP_TEXT: Record<StruggleSignalKind, string> = {
  'duplicate-tool':
    'Same tool with the same input called repeatedly within a tight window. Tight retries are the signal; long-spaced repeats are not.',
  'output-collapse':
    'Three or more consecutive assistant turns producing < 50 output tokens — sustained terseness while the session is otherwise active.',
  'stderr-retry':
    'A tool errored and the same tool name was invoked again within a few events. Catches "errored and kept hammering" vs "errored and moved on".',
  'thinking-spike':
    'A post-error assistant turn carries a thinking signature substantially larger than the session baseline (> 2× mean).',
  'time-gap':
    'Wall-clock gap > 30 seconds between an assistant tool_use and the next user record. Slow tools, network stalls, or operator absence all qualify.',
  'plan-mode-no-exit':
    'The agent entered plan mode but the session ended without an explicit plan_mode_exit. May indicate abandonment or interruption.',
  'task-reminder':
    'Two or more task_reminder attachments fired in the session. Repeated reminders suggest the agent is losing the thread of its task list.',
  'rare-command':
    'Two or more invocations of "recovery / archaeology / desperation" Bash patterns — git reflog, kill -9, --force-reinstall, rm -rf node_modules, strace, etc.',
}

/**
 * Display order for the signal-kind sections — roughly highest-signal first —
 * so the most actionable kinds surface at the top regardless of how the fires
 * arrive from the API.
 */
const KIND_ORDER: StruggleSignalKind[] = [
  'duplicate-tool',
  'stderr-retry',
  'thinking-spike',
  'time-gap',
  'output-collapse',
  'plan-mode-no-exit',
  'task-reminder',
  'rare-command',
]

/**
 * All fires of one signal kind, plus the count still awaiting a verdict.
 * `unlabeledCount` is precomputed by {@link groupSignals} so the UI can decide
 * expansion and badge remaining work without re-scanning `fires`.
 */
interface GroupedSignals {
  kind: StruggleSignalKind
  fires: SignalFire[]
  unlabeledCount: number
}

/**
 * Per-fire labeling panel rendered on `/sessions/$id`. Each signal-kind
 * section is collapsible; sections with unlabeled fires start expanded
 * to call attention. High-cardinality signals (think S19 time-gap with
 * 73 fires) page through 10 at a time so the operator can label a
 * representative slice without paging through them all.
 */
export function SignalEvidence({
  sessionId,
}: SignalEvidenceProps): React.ReactElement {
  const { data, isLoading, error } = useSessionSignals(sessionId)
  const grouped = useMemo(() => groupSignals(data?.signals ?? []), [data])

  if (isLoading) {
    return (
      <div className="rounded-xl border border-border bg-card p-5">
        <CardKicker>Signals</CardKicker>
        <p className="mt-2 font-mono text-muted-foreground text-xs">Loading…</p>
      </div>
    )
  }
  if (error) {
    return (
      <div className="rounded-xl border border-border bg-card p-5">
        <CardKicker>Signals</CardKicker>
        <p className="mt-2 font-mono text-status-red text-xs">
          Failed to load: {errorMessage(error)}
        </p>
      </div>
    )
  }
  if (grouped.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card p-5">
        <CardKicker>Signals</CardKicker>
        <p className="mt-2 font-mono text-muted-foreground text-xs">
          No signals fired for this session.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <CardKicker>Signals — judge per fire</CardKicker>
      <p className="mt-1 mb-4 font-mono text-[11px] text-muted-foreground">
        Click ✓ when the engine correctly flagged a struggle moment. ✕ when it
        was a false positive. ? when you can&apos;t tell. Sections with
        unlabeled fires start open.
      </p>
      <div className="space-y-3">
        {grouped.map((group) => (
          <SignalGroup key={group.kind} sessionId={sessionId} group={group} />
        ))}
      </div>
    </div>
  )
}

/**
 * Maps each signal kind to its full documentation page in the repo, linked
 * from the section header so an operator can read the precise detection rules
 * before judging a fire. The trimmed inline copy lives in
 * {@link SIGNAL_HELP_TEXT}.
 */
const SIGNAL_KIND_DOC_LINK: Record<StruggleSignalKind, string> = {
  'duplicate-tool':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S1-duplicate-tool.md',
  'output-collapse':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S5-output-collapse.md',
  'stderr-retry':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S3-stderr-retry.md',
  'thinking-spike':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S4-thinking-spike.md',
  'time-gap':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S19-time-gap.md',
  'plan-mode-no-exit':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S6-plan-mode-no-exit.md',
  'task-reminder':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S7-task-reminder.md',
  'rare-command':
    'https://github.com/brewpirate/magpie/blob/main/docs/signals/S20-rare-command.md',
}

/**
 * How many fires a signal-kind section shows before the "show all" toggle.
 * Keeps high-cardinality kinds (e.g. time-gap with dozens of fires) from
 * flooding the card while still surfacing a representative slice to label.
 */
const INITIAL_PAGE_SIZE = 10

/**
 * One collapsible signal-kind section: header (label, fire count, help text,
 * docs link) plus the per-fire rows. Starts expanded when the group has
 * unlabeled fires so attention lands on pending work, and pages the rows at
 * {@link INITIAL_PAGE_SIZE} so a high-cardinality kind doesn't flood the card.
 */
function SignalGroup({
  sessionId,
  group,
}: {
  sessionId: string
  group: GroupedSignals
}): React.ReactElement {
  const [expanded, setExpanded] = useState(group.unlabeledCount > 0)
  const [showAll, setShowAll] = useState(false)
  const fires = showAll ? group.fires : group.fires.slice(0, INITIAL_PAGE_SIZE)
  const hasMore = group.fires.length > INITIAL_PAGE_SIZE

  return (
    <div className="rounded-lg border border-border/70">
      <button
        type="button"
        onClick={(): void => setExpanded((expanded) => !expanded)}
        className="flex w-full items-center justify-between px-3 py-2 text-left font-mono text-xs hover:bg-muted/30"
      >
        <span className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown size={14} className="text-muted-foreground" />
          ) : (
            <ChevronRight size={14} className="text-muted-foreground" />
          )}
          <span className="font-semibold text-foreground">
            {SIGNAL_LABEL[group.kind]}
          </span>
          <span className="text-muted-foreground">
            · {group.fires.length} fire{group.fires.length === 1 ? '' : 's'}
          </span>
          {group.unlabeledCount > 0 && (
            <span className="rounded bg-status-amber/15 px-1.5 py-0.5 text-[10px] text-status-amber">
              {group.unlabeledCount} unjudged
            </span>
          )}
        </span>
        <a
          href={SIGNAL_KIND_DOC_LINK[group.kind]}
          target="_blank"
          rel="noreferrer"
          onClick={(e: React.MouseEvent): void => e.stopPropagation()}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-primary"
        >
          docs <ExternalLink size={10} />
        </a>
      </button>
      {expanded && (
        <div className="border-border/50 border-t px-3 py-2">
          <p className="mb-2 font-mono text-[11px] text-muted-foreground italic">
            {SIGNAL_HELP_TEXT[group.kind]}
          </p>
          <ul className="space-y-1.5">
            {fires.map((fire) => (
              <SignalFireRow
                key={`${fire.kind}-${fire.anchor_uuid}`}
                sessionId={sessionId}
                fire={fire}
              />
            ))}
          </ul>
          {hasMore && (
            <button
              type="button"
              onClick={(): void => setShowAll((shown) => !shown)}
              className="mt-2 font-mono text-[10px] text-muted-foreground hover:text-primary"
            >
              {showAll
                ? `Show first ${INITIAL_PAGE_SIZE}`
                : `Show all ${group.fires.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A single fire within a group: its timestamp, evidence summary, and the three
 * verdict buttons. Owns the judge/unjudge mutations so clicking a verdict
 * persists it (and clicking the active one clears it), disabling the buttons
 * while either request is in flight.
 */
function SignalFireRow({
  sessionId,
  fire,
}: {
  sessionId: string
  fire: SignalFire
}): React.ReactElement {
  const judgeMutation = useJudgeSignalFire()
  const unjudgeMutation = useUnjudgeSignalFire()
  const busy = judgeMutation.isPending || unjudgeMutation.isPending

  function setJudgment(next: SignalLabelJudgment): void {
    if (fire.judgment === next) {
      unjudgeMutation.mutate({
        sessionId,
        signal_kind: fire.kind,
        anchor_uuid: fire.anchor_uuid,
      })
    } else {
      judgeMutation.mutate({
        sessionId,
        signal_kind: fire.kind,
        anchor_uuid: fire.anchor_uuid,
        judgment: next,
      })
    }
  }

  return (
    <li className="flex items-center justify-between gap-3 rounded border border-transparent px-2 py-1 font-mono text-xs hover:border-border/60 hover:bg-muted/20">
      <span className="flex min-w-0 items-center gap-3">
        <span className="w-20 shrink-0 text-muted-foreground tabular-nums">
          {formatFireTimestamp(fire)}
        </span>
        <span className="min-w-0 truncate text-foreground">
          {summarizeEvidence(fire.evidence)}
        </span>
      </span>
      <span className="flex items-center gap-1">
        <JudgeButton
          tone="green"
          glyph="✓"
          label="correct"
          active={fire.judgment === 'correct'}
          disabled={busy}
          onClick={(): void => setJudgment('correct')}
        />
        <JudgeButton
          tone="red"
          glyph="✕"
          label="false positive"
          active={fire.judgment === 'false-positive'}
          disabled={busy}
          onClick={(): void => setJudgment('false-positive')}
        />
        <JudgeButton
          tone="amber"
          glyph="?"
          label="unclear"
          active={fire.judgment === 'unclear'}
          disabled={busy}
          onClick={(): void => setJudgment('unclear')}
        />
      </span>
    </li>
  )
}

/**
 * Active (selected) styling per verdict tone — a solid filled treatment so the
 * chosen verdict reads as committed. Paired with {@link JUDGE_TONE_IDLE} for
 * the unselected state.
 */
const JUDGE_TONE_ACTIVE: Record<'red' | 'green' | 'amber', string> = {
  red: 'bg-status-red text-background border-status-red',
  green: 'bg-status-green text-background border-status-green',
  amber: 'bg-status-amber text-background border-status-amber',
}

/**
 * Idle (unselected) styling per verdict tone — a faint outlined treatment so
 * the buttons are present but recede until the operator picks one. Paired with
 * {@link JUDGE_TONE_ACTIVE} for the selected state.
 */
const JUDGE_TONE_IDLE: Record<'red' | 'green' | 'amber', string> = {
  red: 'border-status-red/30 text-status-red/70 hover:bg-status-red/10',
  green: 'border-status-green/30 text-status-green/70 hover:bg-status-green/10',
  amber: 'border-status-amber/30 text-status-amber/70 hover:bg-status-amber/10',
}

/**
 * One of the three verdict buttons (✓ / ✕ / ?) on a fire row. Renders its
 * tone-coloured active vs idle styling and exposes `aria-pressed` so the
 * current verdict is conveyed to assistive tech; clicking the active verdict
 * again clears it (handled by the parent's toggle logic).
 */
function JudgeButton({
  active,
  disabled,
  tone,
  label,
  glyph,
  onClick,
}: {
  active: boolean
  disabled: boolean
  tone: 'red' | 'green' | 'amber'
  label: string
  glyph: string
  onClick: () => void
}): React.ReactElement {
  return (
    <button
      type="button"
      title={`Mark as ${label}${active ? ' (click again to clear)' : ''}`}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={mergeClassNames(
        'flex size-5 items-center justify-center rounded border font-bold text-[10px] transition-colors disabled:opacity-50',
        active ? JUDGE_TONE_ACTIVE[tone] : JUDGE_TONE_IDLE[tone],
      )}
    >
      {glyph}
    </button>
  )
}

/**
 * Buckets a flat list of fires by signal kind and returns the groups in
 * {@link KIND_ORDER} (kinds with no fires are dropped). Also precomputes each
 * group's `unlabeledCount` so the UI can start sections with pending fires
 * expanded and badge how much labeling work remains.
 */
function groupSignals(fires: readonly SignalFire[]): GroupedSignals[] {
  const byKind = new Map<StruggleSignalKind, SignalFire[]>()
  for (const fire of fires) {
    const kind = fire.kind as StruggleSignalKind
    const bucket = byKind.get(kind) ?? []
    bucket.push(fire)
    byKind.set(kind, bucket)
  }
  const groups: GroupedSignals[] = []
  for (const kind of KIND_ORDER) {
    const kindFires = byKind.get(kind)
    if (!kindFires || kindFires.length === 0) continue
    const unlabeledCount = kindFires.filter(
      (fire) => fire.judgment === null,
    ).length
    groups.push({ kind, fires: kindFires, unlabeledCount })
  }
  return groups
}

/**
 * Formats a fire's wall-clock time as `HH:MM` for the row's left gutter.
 * Session-scoped signals (no specific moment) carry a null `ts_ms` and render
 * as `[session]` instead.
 */
function formatFireTimestamp(fire: SignalFire): string {
  if (fire.ts_ms === null) return '[session]'
  const date = new Date(fire.ts_ms)
  const hh = date.getHours().toString().padStart(2, '0')
  const mm = date.getMinutes().toString().padStart(2, '0')
  return `${hh}:${mm}`
}

/**
 * The small uppercase section heading ("kicker") above each card body. Kept as
 * a local component so every state of this card (loading / error / empty /
 * loaded) renders the heading with identical styling.
 */
function CardKicker({
  children,
}: {
  children: React.ReactNode
}): React.ReactElement {
  return (
    <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
      {children}
    </span>
  )
}
