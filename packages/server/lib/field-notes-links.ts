/**
 * Field-notes auto-linking — parse `## HH:MM` blocks and match each against the
 * sessions table with tier-ranked precedence:
 *
 *   active-during > adjacent (±5min) > same-day fallback
 *
 * Strict-precedence semantics (NOT a fuzzy ranking): same-day fallback only
 * fires when both active-during AND adjacent are empty. This is deliberate —
 * on session-heavy days, returning every same-day session for every block
 * drowns the signal. The fallback exists for entries written about something
 * earlier in the day when no session is still running and no boundary is
 * adjacent (e.g., reflection at the end of the day).
 *
 * No storage. Compute on demand. The markdown file is canonical.
 */
import { SessionFieldNotesRowSchema } from '@magpie/core'
import { z } from 'zod'
import { defineQuery, type SqliteAdapter } from 'zqlite'

/**
 * Strength tier for a session linked from a field-notes entry. `active-during`
 * is the strongest (session was running while the entry's timeblock was
 * recorded); `adjacent` is within {@link ADJACENT_WINDOW_SECONDS} of the
 * block start; `same-day` is the weakest fallback (just shares the date).
 */
export type LinkTier = 'active-during' | 'adjacent' | 'same-day'

/**
 * Fields common to every {@link SessionLink} tier — the session identity and
 * timestamps the UI needs to render a link, independent of which matching tier
 * produced it. The discriminated `SessionLink` union extends this per tier.
 */
interface SessionLinkBase {
  session_id: string
  cwd: string | null
  title: string | null
  started_at: string | null
  ended_at: string | null
  last_event_ts: string | null
}

/**
 * Discriminated union representing one session linked from a field-notes block,
 * with tier-specific extra fields. `adjacent` carries `delta_seconds` (gap
 * between block time and session start/end) so the UI can label the link
 * ("12 min before"); the other tiers don't need a delta.
 */
export type SessionLink =
  | (SessionLinkBase & { tier: 'active-during' })
  | (SessionLinkBase & { tier: 'adjacent'; delta_seconds: number })
  | (SessionLinkBase & { tier: 'same-day' })

/**
 * One `## HH:MM` block parsed out of a daily field-notes markdown file. `time`
 * is the heading's literal `HH:MM`; `body` is the markdown content below the
 * heading; `sessions` is the set of {@link SessionLink}s the linker
 * attached based on the block's time.
 */
export interface FieldNotesBlock {
  time: string // "HH:MM" as written
  body: string // markdown body of this block (no leading heading line)
  sessions: SessionLink[]
}

/**
 * Output of parsing one daily field-notes markdown file — its preamble
 * (everything before the first time block) plus the ordered list of
 * {@link FieldNotesBlock}s. Consumed by the field-notes route to render the
 * entry, and by the linker that attaches sessions to each block.
 */
export interface ParsedFieldNotesEntry {
  /** Content before the first `## HH:MM` heading (typically the `# YYYY-MM-DD` title). */
  preamble: string
  blocks: FieldNotesBlock[]
}

/** Matches a `## HH:MM` time-block heading: group 1 is the time, group 2 is any trailing text on the same line (folded into the block body). */
const HEADING_RE = /^##\s+(\d{2}:\d{2})\b\s*(.*)$/
/** How close (in seconds) a session's start/end must be to a block's time to count as an `adjacent`-tier match — ±5 minutes either side. */
const ADJACENT_WINDOW_SECONDS = 5 * 60

/**
 * Split a field-notes markdown file into preamble + per-`## HH:MM` blocks. Lines
 * before the first heading become the preamble (typically the `# YYYY-MM-DD`
 * title); each subsequent heading starts a new block whose body is everything
 * up to the next heading.
 */
export function parseBlocks(content: string): {
  preamble: string
  blocks: { time: string; body: string }[]
} {
  const lines = content.split('\n')
  const blocks: { time: string; body: string }[] = []
  const preambleLines: string[] = []
  let current: { time: string; bodyLines: string[] } | null = null

  for (const line of lines) {
    const match = line.match(HEADING_RE)
    if (match) {
      const parts = (match[1] ?? '').split(':').map(Number)
      const hh = parts[0] as number
      const mm = parts[1] as number
      if (hh > 23 || mm > 59) continue // drop syntactically legal but impossible times
      if (current)
        blocks.push({
          time: current.time,
          body: current.bodyLines.join('\n').trim(),
        })
      current = { time: match[1] as string, bodyLines: [] }
      const trailing = (match[2] ?? '').trim()
      if (trailing) current.bodyLines.push(trailing)
    } else if (current) {
      current.bodyLines.push(line)
    } else {
      preambleLines.push(line)
    }
  }
  if (current)
    blocks.push({
      time: current.time,
      body: current.bodyLines.join('\n').trim(),
    })

  return { preamble: preambleLines.join('\n').trim(), blocks }
}

/**
 * Compose a local-time `YYYY-MM-DDTHH:MM` string into a UTC ISO timestamp.
 * The field-notes date+time are written in the user's local timezone (matching
 * `todayDateLocal`/`nowHHMM` in the route), but session.started_at /
 * tool_calls.timestamp are stored in UTC. Conversion happens here.
 */
export function localToUtcIso(date: string, hhmm: string): string {
  // Construct as local time (no Z suffix → JS treats as local).
  return new Date(`${date}T${hhmm}:00`).toISOString()
}

/**
 * Field-notes session row plus a derived `effective_end` column — COALESCE of
 * ended_at / last_event_ts computed in SQL — so the active-during overlap test
 * has a single end timestamp to compare against without re-deriving it in JS.
 */
const SessionRowWithEffectiveEndSchema = SessionFieldNotesRowSchema.extend({
  effective_end: z.string().nullable(),
})

/**
 * Find sessions matching a given block timestamp, applying the tier-ranked
 * precedence rules. Same-day fallback only fires when active-during AND
 * adjacent are both empty.
 */
export function findSessionsForTime(
  db: SqliteAdapter,
  date: string,
  hhmm: string,
): SessionLink[] {
  const tIso = localToUtcIso(date, hhmm)
  const tMs = Date.parse(tIso)

  // active-during: started_at <= T <= COALESCE(ended_at, last_tool_ts, T+1day)
  // The COALESCE handles still-running sessions: if ended_at is null, fall
  // back to the most recent tool_calls.timestamp; if even that is null (rare —
  // brand-new session with no tool calls yet), use a 24h grace window so
  // we still catch the just-started case.
  const findActiveDuringSessions = defineQuery({
    db,
    params: z.object({ at_iso: z.string() }),
    result: SessionFieldNotesRowSchema,
    sql: `SELECT s.session_id, s.cwd, s.title, s.started_at, s.ended_at, s.last_event_ts
          FROM sessions s
          WHERE s.started_at IS NOT NULL
            AND datetime(s.started_at) <= datetime($at_iso)
            AND datetime($at_iso) <= datetime(
              COALESCE(
                s.ended_at,
                (SELECT MAX(timestamp) FROM tool_calls WHERE session_id = s.session_id),
                datetime(s.started_at, '+1 day')
              )
            )`,
  })
  const active = findActiveDuringSessions.all({ at_iso: tIso })

  const activeIds = new Set(active.map((session) => session.session_id))

  // adjacent: |T - started| < 5min OR |T - (ended | last_tool | started)| < 5min,
  // excluding sessions already in active. Compute delta_seconds as the
  // smaller of the two boundary distances.
  const listSessionsWithEffectiveEnd = defineQuery({
    db,
    params: z.object({}),
    result: SessionRowWithEffectiveEndSchema,
    sql: `SELECT s.session_id, s.cwd, s.title, s.started_at, s.ended_at, s.last_event_ts,
                 COALESCE(
                   s.ended_at,
                   (SELECT MAX(timestamp) FROM tool_calls WHERE session_id = s.session_id),
                   s.started_at
                 ) AS effective_end
          FROM sessions s
          WHERE s.started_at IS NOT NULL`,
  })
  const adjacentRows = listSessionsWithEffectiveEnd.all({})

  type AdjacentLink = SessionLinkBase & {
    tier: 'adjacent'
    delta_seconds: number
  }
  const adjacent: AdjacentLink[] = []
  for (const row of adjacentRows) {
    if (activeIds.has(row.session_id)) continue
    if (!row.started_at) continue
    const startMs = Date.parse(row.started_at)
    if (Number.isNaN(startMs)) continue // skip rows with malformed started_at
    const endMs = row.effective_end ? Date.parse(row.effective_end) : startMs
    const startDelta = Math.abs(tMs - startMs) / 1000
    const endDelta = Math.abs(tMs - endMs) / 1000
    const delta = Math.min(startDelta, endDelta)
    if (delta < ADJACENT_WINDOW_SECONDS) {
      adjacent.push({
        session_id: row.session_id,
        cwd: row.cwd,
        title: row.title,
        started_at: row.started_at,
        ended_at: row.ended_at,
        last_event_ts: row.last_event_ts,
        tier: 'adjacent',
        delta_seconds: Math.round(delta),
      })
    }
  }

  if (active.length > 0 || adjacent.length > 0) {
    return [
      ...active.map<SessionLink>((session) => ({
        ...session,
        tier: 'active-during',
      })),
      ...adjacent.sort(
        (first, second) => first.delta_seconds - second.delta_seconds,
      ),
    ]
  }

  // same-day fallback: only when active + adjacent are both empty
  const findSessionsForLocalDay = defineQuery({
    db,
    params: z.object({ local_day: z.string() }),
    result: SessionFieldNotesRowSchema,
    sql: `SELECT session_id, cwd, title, started_at, ended_at, last_event_ts
          FROM sessions
          WHERE started_at IS NOT NULL
            AND DATE(started_at, 'localtime') = DATE($local_day)
          ORDER BY started_at DESC`,
  })
  const sameDay = findSessionsForLocalDay.all({ local_day: date })

  return sameDay.map<SessionLink>((session) => ({
    ...session,
    tier: 'same-day',
  }))
}

/**
 * Parse an entry's content and resolve session links for every block.
 * The end-to-end function consumed by the field-notes route.
 */
export function resolveEntry(
  db: SqliteAdapter,
  date: string,
  content: string,
): ParsedFieldNotesEntry {
  const { preamble, blocks } = parseBlocks(content)
  return {
    preamble,
    blocks: blocks.map((block) => ({
      ...block,
      sessions: findSessionsForTime(db, date, block.time),
    })),
  }
}
