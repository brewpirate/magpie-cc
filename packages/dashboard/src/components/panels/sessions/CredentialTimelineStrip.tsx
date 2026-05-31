import type { AccountTimelineEntry } from '@helios/core'
import type React from 'react'
import { useMemo } from 'react'
import { mergeClassNames } from '@/components/ui/utils'
import { useAccounts, useAccountTimeline } from '@/hooks/useQueries'

/**
 * Props for {@link CredentialTimelineStrip} — the session window the strip
 * spans. `endIso` is the `last_event_ts` for live sessions or `ended_at` once
 * closed; null collapses the strip end to "now".
 */
export interface CredentialTimelineStripProps {
  startedAtIso: string | null
  endIso: string | null
}

/**
 * One contiguous coloured segment in the strip, anchored to its time range
 * and the account id active across it.
 */
interface Segment {
  accountId: string | null
  fromIso: string
  toIso: string
}

/**
 * Tailwind colour classes assigned to accounts in encounter order — same
 * palette the dashboard already uses for status pills so the strip slots
 * into the existing visual vocabulary without introducing new tokens.
 */
const SEGMENT_COLORS = [
  'bg-primary',
  'bg-secondary',
  'bg-accent',
  'bg-status-green',
  'bg-status-amber',
  'bg-status-cyan',
  'bg-status-red',
] as const
/**
 * Distinct, dimmer colour for spans before the Phase 2 attribution boundary
 * (account_id null) — visually separates "unattributed" from any real
 * account in the palette.
 */
const UNATTRIBUTED_COLOR = 'bg-muted-foreground/30'

/**
 * Walks the timeline + the session window into a list of segments
 * left-to-right. The leading segment carries `active_at_from`; each
 * `transitions` entry closes the previous segment and opens the next; the
 * final segment closes at `endIso`. Drops zero-width segments that can
 * happen when a switch lands exactly on `startedAtIso`.
 */
function buildSegments(opts: {
  startedAtIso: string
  endIso: string
  activeAtFrom: string | null
  transitions: readonly AccountTimelineEntry[]
}): Segment[] {
  const { startedAtIso, endIso, activeAtFrom, transitions } = opts
  const segments: Segment[] = []
  let cursorIso = startedAtIso
  let cursorAccount: string | null = activeAtFrom
  for (const transition of transitions) {
    if (transition.switched_at > cursorIso) {
      segments.push({
        accountId: cursorAccount,
        fromIso: cursorIso,
        toIso: transition.switched_at,
      })
    }
    cursorIso = transition.switched_at
    cursorAccount = transition.account_id
  }
  if (endIso > cursorIso) {
    segments.push({
      accountId: cursorAccount,
      fromIso: cursorIso,
      toIso: endIso,
    })
  }
  return segments
}

/**
 * Horizontal strip visualizing which Claude account was active across a
 * session's window (issue #306, Phase 4). Hidden when the session spans a
 * single account (or zero — pre-Phase-2) so it doesn't add noise to the
 * majority of sessions. One coloured segment per active span, sized
 * proportionally to its share of the window.
 */
export function CredentialTimelineStrip({
  startedAtIso,
  endIso,
}: CredentialTimelineStripProps): React.ReactElement | null {
  // We need both ends to project the strip; either missing → render nothing.
  // (Bound `endIso` to "now" when the session is still live and missing
  // last_event_ts so the strip still renders.) The fallback is stabilised
  // via `useMemo([])` so a re-render doesn't generate a fresh ISO string
  // (which would bust `useAccountTimeline`'s query key and refetch on
  // every paint). PR #333 review.
  const liveFallbackIso = useMemo(() => new Date().toISOString(), [])
  const resolvedEndIso = endIso ?? liveFallbackIso
  const timelineQuery = useAccountTimeline(
    startedAtIso !== null
      ? { from: startedAtIso, to: resolvedEndIso }
      : { from: undefined, to: undefined },
  )
  const accountsQuery = useAccounts()

  const segments = useMemo<Segment[]>(() => {
    if (startedAtIso === null) return []
    if (!timelineQuery.data) return []
    return buildSegments({
      startedAtIso,
      endIso: resolvedEndIso,
      activeAtFrom: timelineQuery.data.active_at_from,
      transitions: timelineQuery.data.transitions,
    })
  }, [startedAtIso, resolvedEndIso, timelineQuery.data])

  // Hide the strip when there's nothing interesting: only one account (or
  // none) was active across the whole session. The intent is to draw the eye
  // ONLY when the session genuinely crossed a credential boundary.
  const distinctAccountIds = new Set(
    segments.map((segment) => segment.accountId),
  )
  if (distinctAccountIds.size <= 1) return null

  // Stable colour assignment by account_id order of first appearance, so the
  // legend reads top-to-bottom in the same order as the strip's left-to-right.
  const colorByAccount = new Map<string | null, string>()
  let colorCursor = 0
  for (const segment of segments) {
    if (colorByAccount.has(segment.accountId)) continue
    if (segment.accountId === null) {
      colorByAccount.set(null, UNATTRIBUTED_COLOR)
    } else {
      const palette = SEGMENT_COLORS[colorCursor % SEGMENT_COLORS.length]
      colorByAccount.set(segment.accountId, palette ?? SEGMENT_COLORS[0])
      colorCursor += 1
    }
  }

  // Width per segment from its share of the total window. `start` / `end` are
  // the strip's anchor times (in milliseconds since epoch); guard against a
  // zero-width window (would only happen with malformed input).
  const start = Date.parse(startedAtIso ?? resolvedEndIso)
  const end = Date.parse(resolvedEndIso)
  const totalMs = end - start
  if (totalMs <= 0) return null

  // Build an id → human label map once.
  const labelById = new Map<string, string>()
  for (const account of accountsQuery.data?.accounts ?? []) {
    labelById.set(
      account.id,
      account.identifier || account.username || account.id,
    )
  }
  const labelFor = (accountId: string | null): string =>
    accountId === null
      ? 'unattributed'
      : (labelById.get(accountId) ?? accountId)

  return (
    <div className="rounded-lg border border-border bg-card/40 px-4 py-3">
      <p className="kicker">Credentials timeline</p>
      <div className="mt-2 flex h-2 w-full overflow-hidden rounded-sm">
        {segments.map((segment) => {
          const segmentMs =
            Date.parse(segment.toIso) - Date.parse(segment.fromIso)
          const widthPct = (segmentMs / totalMs) * 100
          const color =
            colorByAccount.get(segment.accountId) ?? UNATTRIBUTED_COLOR
          // `buildSegments` builds at most one segment per cursor advance, so
          // `fromIso` is unique within a strip — safe as the React key.
          return (
            <div
              key={segment.fromIso}
              className={mergeClassNames('h-full', color)}
              style={{ width: `${widthPct}%` }}
              title={`${labelFor(segment.accountId)} · ${segment.fromIso} → ${segment.toIso}`}
            />
          )
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
        {[...colorByAccount.entries()].map(([accountId, color]) => (
          <span
            key={String(accountId)}
            className="inline-flex items-center gap-1.5"
          >
            <span
              className={mergeClassNames(
                'inline-block size-2 rounded-sm',
                color,
              )}
            />
            <span>{labelFor(accountId)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
