import {
  errorMessage,
  SCORE_PER_HOUR_AMBER_THRESHOLD,
  SCORE_PER_HOUR_RED_THRESHOLD,
  type StruggleSignalKind,
} from '@magpie/core'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowDown, ArrowUp } from 'lucide-react'
import type React from 'react'
import { useMemo, useState } from 'react'
import { SIGNAL_LABEL } from '@/components/panels/sessions/StruggleCard'
import { Badge, StatePill } from '@/components/ui/Badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { mergeClassNames } from '@/components/ui/utils'
import { useLiveSessions, useTriageSessions } from '@/hooks/useQueries'
import { fmtSpan, relTime, shortCwd } from '@/lib/format'
import type { RangePreset, TriageSession } from '@/lib/schemas'

/** Range presets valid on the triage screen — the global set minus the
 *  always-on `today` / `all` windows that don't fit a "recent struggle" view. */
type Range = Exclude<RangePreset, 'today' | 'all'>
/** Severity bucket a session's struggle rate falls into; drives all the
 *  red/amber/green colour lookups in this file. */
type Tone = 'red' | 'amber' | 'green'
/** Which column the triage table is currently sorted by. */
type SortKey = 'rate' | 'started' | 'duration'
/** Sort direction for the active {@link SortKey}. */
type SortDir = 'asc' | 'desc'

/**
 * Range presets the triage screen accepts. Narrower than the global set: triage
 * is about recent struggle, so the `today` and `all` presets are deliberately
 * excluded. Drives both search-param validation and the segmented toggle.
 */
const VALID_RANGES: Range[] = ['24h', '7d', '30d']
/**
 * Sentinel value for the project filter's "all projects" option. A reserved
 * string (not a real cwd leaf) so it can never collide with an actual project
 * name in the picker.
 */
const ALL_PROJECTS = '__all__'

/**
 * Minimum sparkbar width as a percentage of the cell. Sub-1% bars read as
 * "empty" and lose the visual cue that the row has any signal at all.
 */
const MIN_BAR_WIDTH_PERCENT = 4

export const Route = createFileRoute('/triage')({
  validateSearch: (search: Record<string, unknown>) => ({
    range: VALID_RANGES.includes(search.range as Range)
      ? (search.range as Range)
      : ('7d' as Range),
  }),
  component: TriagePage,
})

/**
 * Buckets a session's struggle-score-per-hour into a red/amber/green tone using
 * the shared `@magpie/core` thresholds, so the dashboard colour-codes sessions
 * with the same cutoffs the rest of the system uses.
 */
function toneFor(scorePerHour: number): Tone {
  if (scorePerHour >= SCORE_PER_HOUR_RED_THRESHOLD) return 'red'
  if (scorePerHour >= SCORE_PER_HOUR_AMBER_THRESHOLD) return 'amber'
  return 'green'
}

/**
 * Tone-to-text-colour lookup for the score number, so the rate reads in the same
 * red/amber/green family as the row's severity stripe.
 */
const TONE_TEXT: Record<Tone, string> = {
  red: 'text-status-red',
  amber: 'text-status-amber',
  green: 'text-status-green',
}

/**
 * Translucent tone fills for the per-row score sparkbar. Kept at 70% opacity so
 * the bar reads as a soft proportional fill rather than a solid block competing
 * with the row's text.
 */
const TONE_BAR: Record<Tone, string> = {
  red: 'bg-status-red/70',
  amber: 'bg-status-amber/70',
  green: 'bg-status-green/70',
}

/**
 * Full-strength tone backgrounds for the solid severity accents — the left
 * border stripe on each row and the dots in the stats bar. Distinct from
 * {@link TONE_BAR} (which is translucent) because these are point markers, not
 * proportional bars.
 */
const TONE_SEVERITY: Record<Tone, string> = {
  red: 'bg-status-red',
  amber: 'bg-status-amber',
  green: 'bg-status-green',
}

/**
 * The set of badge colour families a struggle signal can be rendered in. Mirrors
 * the `Badge` component's `color` prop and the `pill-*` / `status-*` token
 * families in app.css; used to key the chip-class lookup tables below.
 */
type SignalBadgeColor =
  | 'red'
  | 'purple'
  | 'amber'
  | 'green'
  | 'cyan'
  | 'orange'
  | 'blue'
  | 'pink'
  | 'lime'

/**
 * Chip classes mirror the pill-* rules in app.css so a chip and its matching
 * row pill read as the same colour family. Active state fills the chip; the
 * inactive state keeps the hue but at low intensity so the legend is always
 * visible.
 */
const SIGNAL_CHIP_ACTIVE: Record<SignalBadgeColor, string> = {
  red: 'border-status-red/40 bg-status-red/15 text-status-red',
  purple: 'border-status-purple/40 bg-status-purple/15 text-status-purple',
  amber: 'border-status-amber/40 bg-status-amber/15 text-status-amber',
  green: 'border-status-green/40 bg-status-green/15 text-status-green',
  cyan: 'border-status-cyan/40 bg-status-cyan/15 text-status-cyan',
  orange: 'border-status-orange/40 bg-status-orange/15 text-status-orange',
  blue: 'border-status-blue/40 bg-status-blue/15 text-status-blue',
  pink: 'border-status-pink/40 bg-status-pink/15 text-status-pink',
  lime: 'border-status-lime/40 bg-status-lime/15 text-status-lime',
}

/**
 * Inactive (unselected) variant of the signal-filter chip classes — same hue as
 * {@link SIGNAL_CHIP_ACTIVE} but low-intensity, so the chip stays legible as a
 * legend entry while signalling it isn't currently filtering the table.
 */
const SIGNAL_CHIP_INACTIVE: Record<SignalBadgeColor, string> = {
  red: 'border-status-red/20 text-status-red/70 hover:bg-status-red/10',
  purple:
    'border-status-purple/20 text-status-purple/70 hover:bg-status-purple/10',
  amber: 'border-status-amber/20 text-status-amber/70 hover:bg-status-amber/10',
  green: 'border-status-green/20 text-status-green/70 hover:bg-status-green/10',
  cyan: 'border-status-cyan/20 text-status-cyan/70 hover:bg-status-cyan/10',
  orange:
    'border-status-orange/20 text-status-orange/70 hover:bg-status-orange/10',
  blue: 'border-status-blue/20 text-status-blue/70 hover:bg-status-blue/10',
  pink: 'border-status-pink/20 text-status-pink/70 hover:bg-status-pink/10',
  lime: 'border-status-lime/20 text-status-lime/70 hover:bg-status-lime/10',
}

/**
 * Maps each struggle-signal kind to a fixed badge colour so a given signal
 * always reads as the same hue across the chip legend and the row badges. The
 * pairings are arbitrary-but-stable — the point is consistency, not semantics.
 */
const SIGNAL_TONE: Record<StruggleSignalKind, SignalBadgeColor> = {
  'duplicate-tool': 'purple',
  'stderr-retry': 'amber',
  'time-gap': 'green',
  'thinking-spike': 'cyan',
  'output-collapse': 'orange',
  'plan-mode-no-exit': 'blue',
  'task-reminder': 'pink',
  'rare-command': 'lime',
}

/**
 * Reduces a full working-directory path to its final segment for the compact
 * "Project" column — the leaf folder is the most recognisable label for a
 * session at a glance. Falls back to an em-dash when the cwd is unknown.
 */
function leafName(cwd: string | null): string {
  if (!cwd) return '—'
  const parts = cwd.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? '—'
}

/**
 * Returns the struggle-signal kinds that actually fired for a session (count >
 * 0), ordered most-frequent-first, so the row only renders badges that carry
 * signal and the loudest signal reads first.
 */
function activeSignals(session: TriageSession): StruggleSignalKind[] {
  return (Object.entries(session.by_kind) as [StruggleSignalKind, number][])
    .filter(([, count]) => count > 0)
    .sort(([, first], [, second]) => second - first)
    .map(([kind]) => kind)
}

/**
 * Comparator backing the triage table's sortable columns. Translates the active
 * sort key (rate / start time / computed duration) and direction into the
 * sign-aware delta `Array.sort` expects. Missing timestamps are treated as zero
 * so partial sessions still sort deterministically.
 */
function compareSessions(opts: {
  first: TriageSession
  second: TriageSession
  key: SortKey
  direction: SortDir
}): number {
  const { first, second, key, direction } = opts
  const factor = direction === 'asc' ? 1 : -1
  if (key === 'rate') {
    return factor * (first.score_per_hour - second.score_per_hour)
  }
  if (key === 'started') {
    const firstTime = first.started_at ? Date.parse(first.started_at) : 0
    const secondTime = second.started_at ? Date.parse(second.started_at) : 0
    return factor * (firstTime - secondTime)
  }
  const firstDuration =
    first.started_at && first.ended_at
      ? Date.parse(first.ended_at) - Date.parse(first.started_at)
      : 0
  const secondDuration =
    second.started_at && second.ended_at
      ? Date.parse(second.ended_at) - Date.parse(second.started_at)
      : 0
  return factor * (firstDuration - secondDuration)
}

/**
 * Renders the /triage screen: the operator's worklist of recent sessions ranked
 * by struggle-score-per-hour. Currently-live sessions are pinned to a separate
 * "Active" section at the top; the rest are filterable by project and by
 * struggle-signal kind and sortable by rate, start time, or duration.
 */
function TriagePage(): React.ReactElement {
  const { range } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { data, isLoading, error } = useTriageSessions({ range })
  const { data: live } = useLiveSessions()

  const [sort, setSort] = useState<{ key: SortKey; direction: SortDir }>({
    key: 'rate',
    direction: 'desc',
  })
  const [selectedSignals, setSelectedSignals] = useState<
    Set<StruggleSignalKind>
  >(new Set())
  const [projectFilter, setProjectFilter] = useState<string>(ALL_PROJECTS)

  const distinctProjects = useMemo(() => {
    if (!data) return [] as string[]
    const set = new Set<string>()
    for (const session of data.sessions) {
      set.add(leafName(session.cwd))
    }
    return Array.from(set).sort((first, second) => first.localeCompare(second))
  }, [data])

  const liveSessions = useMemo(() => live?.sessions ?? [], [live])
  const liveSessionIds = useMemo(
    () => new Set(liveSessions.map((session) => session.session_id)),
    [liveSessions],
  )

  const triageById = useMemo(() => {
    const map = new Map<string, TriageSession>()
    if (!data) return map
    for (const session of data.sessions) {
      map.set(session.session_id, session)
    }
    return map
  }, [data])

  const filteredSessions = useMemo(() => {
    if (!data) return [] as TriageSession[]
    const rows = data.sessions.filter((session) => {
      if (liveSessionIds.has(session.session_id)) return false
      if (
        projectFilter !== ALL_PROJECTS &&
        leafName(session.cwd) !== projectFilter
      ) {
        return false
      }
      if (selectedSignals.size > 0) {
        const hasAny = [...selectedSignals].some(
          (kind) => session.by_kind[kind] > 0,
        )
        if (!hasAny) return false
      }
      return true
    })
    return rows.sort((first, second) =>
      compareSessions({
        first,
        second,
        key: sort.key,
        direction: sort.direction,
      }),
    )
  }, [data, projectFilter, selectedSignals, sort, liveSessionIds])

  const toneCounts = useMemo(() => {
    const counts = { red: 0, amber: 0, green: 0 }
    for (const session of filteredSessions) {
      counts[toneFor(session.score_per_hour)] += 1
    }
    return counts
  }, [filteredSessions])

  const maxRate = useMemo(() => {
    let max = 0
    for (const session of filteredSessions) {
      if (session.score_per_hour > max) max = session.score_per_hour
    }
    return max
  }, [filteredSessions])

  const setRange = (next: Range): void => {
    setProjectFilter(ALL_PROJECTS)
    navigate({ search: { range: next } }).catch(() => {})
  }

  const toggleSignal = (kind: StruggleSignalKind): void => {
    setSelectedSignals((prev) => {
      const next = new Set(prev)
      if (next.has(kind)) {
        next.delete(kind)
      } else {
        next.add(kind)
      }
      return next
    })
  }

  const toggleSort = (key: SortKey): void => {
    setSort((prev) =>
      prev.key === key
        ? { key, direction: prev.direction === 'desc' ? 'asc' : 'desc' }
        : { key, direction: 'desc' },
    )
  }

  return (
    <div className="mx-auto max-w-screen-xl space-y-4 px-6 py-6">
      <header className="space-y-1">
        <h1 className="font-semibold text-foreground text-lg">Triage</h1>
        <p className="font-mono text-muted-foreground text-xs">
          Recent sessions ranked by struggle score. Click a row to inspect.
        </p>
      </header>

      <SegmentedRange value={range} onChange={setRange} />

      {isLoading && (
        <p className="font-mono text-muted-foreground text-xs">Loading…</p>
      )}
      {error && (
        <p className="font-mono text-status-red text-xs">
          Failed to load triage: {errorMessage(error)}
        </p>
      )}

      {data && data.sessions.length === 0 && (
        <div className="rounded-xl border border-border bg-card p-6 text-center font-mono text-muted-foreground text-xs">
          No struggle signals in the {range} window. Scanned {data.scanned}{' '}
          session
          {data.scanned === 1 ? '' : 's'}.
        </div>
      )}

      {data && data.sessions.length > 0 && (
        <>
          <StatsBar
            counts={toneCounts}
            visible={filteredSessions.length}
            scanned={data.scanned}
          />

          <FilterBar
            projects={distinctProjects}
            projectFilter={projectFilter}
            onProjectChange={setProjectFilter}
            selectedSignals={selectedSignals}
            onToggleSignal={toggleSignal}
          />

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <table className="w-full table-fixed font-mono text-xs">
              <colgroup>
                <col className="w-24" />
                <col className="w-72" />
                <col />
                <col className="w-72" />
                <col className="w-20" />
                <col className="w-20" />
              </colgroup>
              <thead className="border-border border-b bg-muted/30 text-[10px] text-muted-foreground uppercase tracking-widest">
                <tr>
                  <SortableTh
                    label="Rate"
                    active={sort.key === 'rate'}
                    direction={sort.direction}
                    onClick={(): void => toggleSort('rate')}
                  />
                  <th className="px-3 py-2 text-left">Session</th>
                  <th className="px-3 py-2 text-left">Project</th>
                  <th className="px-3 py-2 text-left">Signals</th>
                  <SortableTh
                    label="Started"
                    active={sort.key === 'started'}
                    direction={sort.direction}
                    onClick={(): void => toggleSort('started')}
                  />
                  <SortableTh
                    label="Duration"
                    active={sort.key === 'duration'}
                    direction={sort.direction}
                    onClick={(): void => toggleSort('duration')}
                  />
                </tr>
              </thead>
              {liveSessions.length > 0 && (
                <tbody className="bg-status-green/5">
                  <tr className="border-status-green/40 border-b-2 bg-status-green/10">
                    <td
                      colSpan={6}
                      className="px-3 py-3 font-semibold text-[11px] text-status-green uppercase tracking-widest"
                    >
                      <span className="mr-2 inline-block size-2 animate-pulse rounded-full bg-status-green align-middle shadow-[0_0_8px_var(--color-status-green)]" />
                      Active · {liveSessions.length} live session
                      {liveSessions.length === 1 ? '' : 's'}
                    </td>
                  </tr>
                  {liveSessions.map((liveSession) => (
                    <ActiveRow
                      key={liveSession.session_id}
                      live={liveSession}
                      triage={triageById.get(liveSession.session_id) ?? null}
                      maxRate={maxRate}
                    />
                  ))}
                  <tr>
                    <td colSpan={6} className="h-4 bg-card" />
                  </tr>
                </tbody>
              )}
              <tbody>
                {liveSessions.length > 0 && (
                  <tr className="border-border border-y-2 bg-muted/30">
                    <td
                      colSpan={6}
                      className="px-3 py-3 font-semibold text-[11px] text-muted-foreground uppercase tracking-widest"
                    >
                      Triage · {filteredSessions.length} session
                      {filteredSessions.length === 1 ? '' : 's'}
                    </td>
                  </tr>
                )}
                {filteredSessions.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-4 text-center text-muted-foreground"
                    >
                      No sessions match these filters.
                    </td>
                  </tr>
                )}
                {filteredSessions.map((session) => (
                  <TriageRow
                    key={session.session_id}
                    session={session}
                    maxRate={maxRate}
                    isLive={false}
                  />
                ))}
              </tbody>
            </table>
            <div className="border-border border-t px-3 py-2 font-mono text-[10px] text-muted-foreground">
              {filteredSessions.length} of {data.scanned} scanned sessions shown
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Renders the range-preset segmented toggle (24h / 7d / 30d) that scopes the
 * triage window.
 */
function SegmentedRange({
  value,
  onChange,
}: {
  value: Range
  onChange: (next: Range) => void
}): React.ReactElement {
  return (
    <div className="inline-flex items-center rounded-md border border-border bg-muted p-0.5 font-mono text-xs">
      {VALID_RANGES.map((option) => (
        <button
          key={option}
          type="button"
          onClick={(): void => onChange(option)}
          className={mergeClassNames(
            'rounded px-3 py-1 transition-colors',
            value === option
              ? 'bg-card text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

/**
 * Renders a currently-live session in the triage table's "Active" section. When
 * the live session also has struggle signals in the window it delegates to
 * {@link TriageRow} so the row reads identically; otherwise it draws the same
 * column layout with placeholders to stay aligned with the triage rows below.
 */
function ActiveRow({
  live,
  triage,
  maxRate,
}: {
  live: {
    session_id: string
    cwd: string | null
    state: string | null
    started_at: string | null
  }
  triage: TriageSession | null
  maxRate: number
}): React.ReactElement {
  // Reuse the standard TriageRow layout when a live session also has signals
  // in the current window — that way the live section reads as the same kind
  // of row, just promoted.
  if (triage) {
    return <TriageRow session={triage} maxRate={maxRate} isLive />
  }

  // No struggle data yet: render the same column structure with placeholders
  // so the live row stays visually aligned with the triage rows below.
  return (
    <tr className="relative border-border/50 border-t transition-colors hover:bg-muted/20">
      <td className="relative py-2 pr-3 pl-4">
        <span className="absolute inset-y-0 left-0 w-0.5 bg-status-green" />
        <span className="text-muted-foreground">—</span>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1.5">
          <span
            title="Live session"
            className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-status-green"
          />
          <Link
            to="/sessions/$id"
            params={{ id: live.session_id }}
            className="text-primary hover:underline"
          >
            {live.session_id}
          </Link>
          <span className="font-semibold text-[9px] text-status-green uppercase tracking-widest">
            live
          </span>
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="truncate font-medium text-foreground">
          {leafName(live.cwd)}
        </div>
        <div className="truncate text-[10px] text-muted-foreground">
          {shortCwd(live.cwd)}
        </div>
      </td>
      <td className="px-3 py-2">
        <StatePill state={live.state} />
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
        {relTime(live.started_at)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
        running
      </td>
    </tr>
  )
}

/**
 * Renders the summary strip above the triage table: how many of the visible
 * sessions fall into each tone bucket (red/amber/quiet) plus the shown-vs-scanned
 * totals.
 */
function StatsBar({
  counts,
  visible,
  scanned,
}: {
  counts: Record<Tone, number>
  visible: number
  scanned: number
}): React.ReactElement {
  return (
    <div className="flex items-center gap-5 rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs">
      <StatItem tone="red" label="red" count={counts.red} />
      <span className="text-border">·</span>
      <StatItem tone="amber" label="amber" count={counts.amber} />
      <span className="text-border">·</span>
      <StatItem tone="green" label="quiet" count={counts.green} />
      <span className="text-border">·</span>
      <span className="text-muted-foreground">
        {visible} shown · {scanned} scanned
      </span>
    </div>
  )
}

/**
 * Renders a single tone tally inside the {@link StatsBar} — a coloured dot, the
 * count, and a label (e.g. "3 red").
 */
function StatItem({
  tone,
  label,
  count,
}: {
  tone: Tone
  label: string
  count: number
}): React.ReactElement {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className={mergeClassNames(
          'inline-block size-1.5 rounded-full',
          TONE_SEVERITY[tone],
        )}
      />
      <span className="font-semibold text-foreground">{count}</span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  )
}

/**
 * Renders the triage filter controls: a project picker plus a row of toggleable
 * struggle-signal chips that narrow the table to sessions exhibiting the
 * selected signals.
 */
function FilterBar({
  projects,
  projectFilter,
  onProjectChange,
  selectedSignals,
  onToggleSignal,
}: {
  projects: string[]
  projectFilter: string
  onProjectChange: (next: string) => void
  selectedSignals: Set<StruggleSignalKind>
  onToggleSignal: (kind: StruggleSignalKind) => void
}): React.ReactElement {
  const signalKinds = Object.keys(SIGNAL_LABEL) as StruggleSignalKind[]
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-48">
        <Select value={projectFilter} onValueChange={onProjectChange}>
          <SelectTrigger className="h-8 font-mono text-xs">
            <SelectValue placeholder="All projects" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_PROJECTS}>All projects</SelectItem>
            {projects.map((project) => (
              <SelectItem key={project} value={project}>
                {project}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {signalKinds.map((kind) => {
          const active = selectedSignals.has(kind)
          const color = SIGNAL_TONE[kind]
          return (
            <button
              key={kind}
              type="button"
              onClick={(): void => onToggleSignal(kind)}
              className={mergeClassNames(
                'rounded-full border px-2.5 py-0.5 font-mono text-[10px] transition-colors',
                active
                  ? SIGNAL_CHIP_ACTIVE[color]
                  : SIGNAL_CHIP_INACTIVE[color],
              )}
            >
              {SIGNAL_LABEL[kind]}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Renders a clickable table header cell that drives column sorting, showing an
 * up/down arrow when its column is the active sort key.
 */
function SortableTh({
  label,
  active,
  direction,
  onClick,
}: {
  label: string
  active: boolean
  direction: SortDir
  onClick: () => void
}): React.ReactElement {
  return (
    <th className="px-3 py-2 text-left">
      <button
        type="button"
        onClick={onClick}
        className={mergeClassNames(
          'inline-flex items-center gap-1 transition-colors',
          active ? 'text-foreground' : 'hover:text-foreground',
        )}
      >
        {label}
        {active &&
          (direction === 'desc' ? (
            <ArrowDown size={10} />
          ) : (
            <ArrowUp size={10} />
          ))}
      </button>
    </th>
  )
}

/**
 * Renders one session row in the triage table: the score/hour with a tone-coded
 * sparkbar, a link to the session, its project, the active struggle-signal
 * badges, start time, and duration. Reused for both the live and triage
 * sections (the `isLive` flag adds the live marker).
 */
function TriageRow({
  session,
  maxRate,
  isLive,
}: {
  session: TriageSession
  maxRate: number
  isLive: boolean
}): React.ReactElement {
  const tone = toneFor(session.score_per_hour)
  const barWidth =
    maxRate > 0
      ? Math.max(
          MIN_BAR_WIDTH_PERCENT,
          (session.score_per_hour / maxRate) * 100,
        )
      : 0
  const signals = activeSignals(session)
  return (
    <tr className="relative border-border/50 border-t transition-colors hover:bg-muted/20">
      <td className="relative py-2 pr-3 pl-4">
        <span
          className={mergeClassNames(
            'absolute inset-y-0 left-0 w-0.5',
            TONE_SEVERITY[tone],
          )}
        />
        <div className="flex flex-col gap-1">
          <span
            className={mergeClassNames(
              'font-semibold tabular-nums',
              TONE_TEXT[tone],
            )}
          >
            {session.score_per_hour.toFixed(1)}
            <span className="ml-0.5 font-normal text-[10px]">/h</span>
          </span>
          <span className="block h-0.5 w-16 overflow-hidden rounded-full bg-border">
            <span
              className={mergeClassNames(
                'block h-full rounded-full',
                TONE_BAR[tone],
              )}
              style={{ width: `${barWidth}%` }}
            />
          </span>
          <span className="text-[10px] text-muted-foreground tabular-nums">
            score {session.score}
          </span>
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-1.5">
          {isLive && (
            <span
              title="Live session"
              className="inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-status-green"
            />
          )}
          <Link
            to="/sessions/$id"
            params={{ id: session.session_id }}
            className="text-primary hover:underline"
          >
            {session.session_id}
          </Link>
          {isLive && (
            <span className="font-semibold text-[9px] text-status-green uppercase tracking-widest">
              live
            </span>
          )}
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="truncate font-medium text-foreground">
          {leafName(session.cwd)}
        </div>
        <div className="truncate text-[10px] text-muted-foreground">
          {shortCwd(session.cwd)}
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap gap-1">
          {signals.length === 0 && (
            <span className="text-muted-foreground">—</span>
          )}
          {signals.map((kind) => (
            <Badge
              key={kind}
              color={SIGNAL_TONE[kind]}
              className="gap-0.5 px-1 py-0 text-[9px]"
            >
              <span className="font-bold">{session.by_kind[kind]}</span>
              <span>{SIGNAL_LABEL[kind].toLowerCase()}</span>
            </Badge>
          ))}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
        {relTime(session.started_at)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
        {fmtSpan(session.started_at, session.ended_at)}
      </td>
    </tr>
  )
}
