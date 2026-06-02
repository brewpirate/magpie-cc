// Single source of truth for converting a range preset (or custom from/to) into
// a SQL WHERE clause + bindings. Replaces the previous duplication across
// window.ts, daybucket.ts, mcp_analyzer.rangeToSql, retention.ts inlined
// templates, and the local dayFilter helpers in observability.ts and
// sessions.ts. A bug in any preset boundary now requires a fix in one place.

import { type RangePreset, RangePresetSchema } from '@magpie/core'
import { z } from '@hono/zod-openapi'

/**
 * Range preset accepted by every date-filtered route. `'all'` disables
 * the date predicate entirely (resolves to a no-op `1=1` clause). The
 * vocabulary itself lives in `@magpie/core` ({@link RangePresetSchema}); this
 * module re-exports the type for its existing consumers and owns the SQL
 * boundary math for each preset.
 */
export type { RangePreset }

/**
 * Bucket granularity for time-series queries. Hourly for windows ≤7d
 * (capped by {@link HOURLY_MAX_SECONDS}); daily for wider windows.
 */
export type Bucket = 'hour' | 'day'

/** Seconds in an hour — base unit for the rolling-window boundary math below. */
const HOUR_SECONDS = 3600
/** Seconds in a day — base unit for preset spans and window clamping below. */
const DAY_SECONDS = 86_400
/**
 * Bucket boundary: hourly for ≤7d, daily for >7d. +60s slack so that
 * "exactly 7d" requests still resolve to hourly (the natural reading of "≤7d").
 */
const HOURLY_MAX_SECONDS: number = 7 * DAY_SECONDS + 60
/**
 * Cap custom windows to a year and change. Without this, an attacker (or a
 * curious user) can type from=1970-01-01 and trigger a full table scan.
 */
const MAX_WINDOW_SECONDS: number = 366 * DAY_SECONDS

/**
 * Query schema accepted by routes that filter by date range. Validates that
 * `from`/`to` are supplied together and that they are not combined with `range`.
 */
export const RangeQuerySchema = z
  .object({
    range: RangePresetSchema.optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
  })
  .refine(
    (query) => !((query.from && !query.to) || (query.to && !query.from)),
    {
      error: 'from and to must be provided together',
    },
  )
  .refine((query) => !(query.range && (query.from || query.to)), {
    error: 'use range OR from/to, not both',
  })
  .refine(
    (query) =>
      !(query.from && query.to) ||
      Date.parse(query.from) < Date.parse(query.to),
    {
      error: 'from must be earlier than to',
    },
  )

export type RangeQueryInput = z.infer<typeof RangeQuerySchema>

/**
 * Lenient adapter for callers that hold a raw string from the wire (e.g. an
 * upstream router validated a narrower enum that doesn't include `'all'`).
 * Returns a valid {@link RangeQueryInput} — falls back to the `'7d'` default
 * if the string isn't a known preset (or is missing).
 */
export function coerceRangeInput(raw: string | undefined): RangeQueryInput {
  if (raw === undefined) return { range: '7d' }
  const parsed = RangeQuerySchema.safeParse({ range: raw })
  if (parsed.success && parsed.data.range !== undefined) return parsed.data
  return { range: '7d' }
}

/**
 * Resolved range descriptor. `fromIso`/`toIso` are null only for the `'all'`
 * preset. `bucket` and `windowSeconds` are derived from the resolved span.
 */
export interface ResolvedRange {
  fromIso: string | null
  toIso: string | null
  bucket: Bucket
  windowSeconds: number
}

/**
 * Resolves a range query into concrete from/to ISO strings plus bucket info.
 * Defaults to `'7d'` when neither `range` nor `from`/`to` is supplied. Custom
 * windows wider than {@link MAX_WINDOW_SECONDS} are clamped by pulling `from`
 * forward — preserves the `to` anchor the caller actually cares about.
 */
export function parseRangeQuery(query: RangeQueryInput): ResolvedRange {
  const now = new Date()

  if (query.range === 'all') {
    return {
      fromIso: null,
      toIso: null,
      bucket: 'day',
      windowSeconds: 0,
    }
  }

  let fromIso: string
  let toIso: string

  if (query.from && query.to) {
    fromIso = query.from
    toIso = query.to
  } else {
    const preset: Exclude<RangePreset, 'all'> =
      (query.range as Exclude<RangePreset, 'all'> | undefined) ?? '7d'
    toIso = now.toISOString()
    fromIso = computePresetFrom(now, preset)
  }

  let windowSeconds = Math.max(
    1,
    Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 1000),
  )
  if (windowSeconds > MAX_WINDOW_SECONDS) {
    fromIso = new Date(
      Date.parse(toIso) - MAX_WINDOW_SECONDS * 1000,
    ).toISOString()
    windowSeconds = MAX_WINDOW_SECONDS
  }
  const bucket: Bucket = windowSeconds <= HOURLY_MAX_SECONDS ? 'hour' : 'day'
  return { fromIso, toIso, bucket, windowSeconds }
}

/**
 * Computes the `from` ISO timestamp for a named preset relative to `now`.
 * `'today'` anchors to local midnight (via the timezone offset, so it matches
 * SQLite's `DATE('now','localtime')` boundary every other filter uses); the
 * rolling presets subtract a fixed span. Split out of {@link parseRangeQuery}
 * so the per-preset boundary math is exhaustively switched in one place.
 */
function computePresetFrom(
  now: Date,
  preset: Exclude<RangePreset, 'all'>,
): string {
  switch (preset) {
    case 'today': {
      // Local-midnight start. Compute via the timezone offset so the page
      // matches every other "today" filter in the app (which uses SQLite
      // DATE('now','localtime')).
      const offsetMs = now.getTimezoneOffset() * 60_000
      const localMidnight = new Date(now.getTime() - offsetMs)
      localMidnight.setUTCHours(0, 0, 0, 0)
      return new Date(localMidnight.getTime() + offsetMs).toISOString()
    }
    case '24h':
      return new Date(now.getTime() - 24 * HOUR_SECONDS * 1000).toISOString()
    case '7d':
      return new Date(now.getTime() - 7 * DAY_SECONDS * 1000).toISOString()
    case '30d':
      return new Date(now.getTime() - 30 * DAY_SECONDS * 1000).toISOString()
  }
}

/**
 * Options for {@link buildDateFilter}. `column` is the SQL column name to
 * filter on (literal-trusted, not user input); `range` is the resolved
 * descriptor from {@link parseRangeQuery}.
 */
export interface BuildDateFilterOpts {
  column: string
  range: ResolvedRange
}

/**
 * Parameter-bound filter clause + bindings. Caller appends `clause` to its
 * WHERE and spreads `bindings` into the prepared statement.
 *
 * The `'all'` preset returns `{ clause: '1=1', bindings: [] }` — a no-op
 * predicate that's safe in every SQL templating position (`WHERE ${clause}`,
 * `AND ${clause}`, etc.). The slight noise from `AND 1=1` is the price of
 * eliminating a footgun that would surface as a `WHERE ` syntax error if
 * any caller's range enum ever widens to include `'all'`.
 *
 * `column` is interpolated directly into the clause and is never user input —
 * it is always a literal in the route. Same trust model as the previous
 * `windowFilter` helper.
 */
export function buildDateFilter(opts: BuildDateFilterOpts): {
  clause: string
  bindings: string[]
} {
  const { column, range } = opts
  if (range.fromIso === null || range.toIso === null) {
    return { clause: '1=1', bindings: [] }
  }
  return {
    clause: `${column} >= ? AND ${column} < ?`,
    bindings: [range.fromIso, range.toIso],
  }
}

/**
 * Options for {@link bucketExpr}. `column` is the column-text to wrap in
 * the bucket expression; `bucket` selects hour vs day granularity.
 */
export interface BucketExprOpts {
  column: string
  bucket: Bucket
}

/**
 * SQL bucket expression for grouping. Returns local-time bucketed strings:
 *   hour → 'YYYY-MM-DD HH:00'
 *   day  → 'YYYY-MM-DD'
 */
export function bucketExpr(opts: BucketExprOpts): string {
  const { column, bucket } = opts
  return bucket === 'hour'
    ? `strftime('%Y-%m-%d %H:00', ${column}, 'localtime')`
    : `DATE(${column}, 'localtime')`
}

/**
 * Inlined-SQL filter clause for the calendar-day range presets used by the
 * observability + queries modules. No bindings — the clause is embedded
 * directly in a query template. Use {@link buildDateFilter} when sub-day
 * precision or custom from/to is needed (e.g. tokens.ts hourly buckets).
 *
 * `column` is interpolated directly into SQL — callers must pass only string
 * literals from a controlled set, never user input.
 */
export type Range = Exclude<RangePreset, 'all'>

/**
 * Returns a fully-baked SQL WHERE-clause snippet for a calendar-day range
 * filter on `column`. Unlike {@link buildDateFilter}, this form embeds the
 * cutoff directly in SQL (via `DATE('now', '-N days', 'localtime')`) so the
 * comparison stays in SQLite's timezone — the same TZ the indexed column
 * uses. `column` is interpolated literally and must come from a controlled
 * literal set (never user input).
 */
export function dateFilterFor(
  range: Range,
  column: string = 'timestamp',
): string {
  switch (range) {
    case 'today':
      return `DATE(${column}, 'localtime') = DATE('now', 'localtime')`
    case '24h':
      return `${column} >= DATETIME('now', '-24 hours')`
    case '7d':
      return `DATE(${column}, 'localtime') >= DATE('now', '-6 days', 'localtime')`
    case '30d':
      return `DATE(${column}, 'localtime') >= DATE('now', '-29 days', 'localtime')`
  }
}

/**
 * SQL-evaluated cutoff knobs for `defineQuery` callers. The range maps to
 * one of two flavours and the other field is `null`:
 *
 * - **`offsetDays`** — count of days to subtract from `'now'` in SQLite.
 *   Use for ranges that want day-precision (`'today'`, `'7d'`, `'30d'`):
 *
 *     `WHERE ($offset_days IS NULL OR DATE(col, 'localtime') >= DATE('now', '-' || $offset_days || ' days', 'localtime'))`
 *
 *   `'today'` → `offsetDays = 0`; `>=` is equivalent to `=` because the
 *   filtered columns can't be future-dated.
 *
 * - **`hoursWindow`** — count of hours back from `'now'` (rolling).
 *   Use for `'24h'`:
 *
 *     `WHERE ($hours_window IS NULL OR col >= DATETIME('now', '-' || $hours_window || ' hours'))`
 *
 * Both cutoffs are computed inside SQLite (using `'now'` + `'localtime'`)
 * so the comparison stays in SQLite's timezone — the same zone the
 * compared columns are evaluated under. A JS-side cutoff (via
 * `localDayString(new Date())`) would silently break under runtimes that
 * override `process.env.TZ` independently of the system, notably
 * `bun test` which pins `TZ=UTC` while SQLite still reads the system TZ.
 */
export interface RangeCutoff {
  offsetDays: number | null
  hoursWindow: number | null
}

/**
 * Maps a {@link Range} preset to the {@link RangeCutoff} flavour each
 * `defineQuery` caller should bind. See {@link RangeCutoff} for the full
 * rationale on why we use integer offsets / hour windows rather than
 * pre-computed ISO strings (TZ portability with `bun test`).
 */
export function rangeCutoffFor(range: Range): RangeCutoff {
  switch (range) {
    case 'today':
      return { offsetDays: 0, hoursWindow: null }
    case '24h':
      return { offsetDays: null, hoursWindow: 24 }
    case '7d':
      return { offsetDays: 6, hoursWindow: null }
    case '30d':
      return { offsetDays: 29, hoursWindow: null }
  }
}

/**
 * Days-offset for the token_usage range presets. Pair with a defineQuery
 * binding that computes the cutoff inside SQLite:
 *
 *   WHERE date >= DATE('now', '-' || $offset_days || ' days', 'localtime')
 *
 * Computing the cutoff in SQL keeps the comparison fully inside SQLite's
 * timezone (which is the server's system TZ). A JS-side cutoff (via
 * `localDayString(new Date())`) would disagree with SQLite under any
 * runtime that overrides `process.env.TZ` independently of the system —
 * notably `bun test`, which pins TZ=UTC for determinism while SQLite
 * still reads the system zone.
 */
export function tokenUsageOffsetDays(range: Range): number {
  switch (range) {
    case 'today':
      return 0
    case '24h':
      return 1
    case '7d':
      return 6
    case '30d':
      return 29
  }
}

/**
 * Validate and coerce a query string range param into a {@link Range}.
 * Falls back to `'7d'` if the value isn't a recognised preset.
 */
export function parseRange(raw: unknown): Range {
  if (raw === 'today' || raw === '24h' || raw === '7d' || raw === '30d')
    return raw
  return '7d'
}

/**
 * Format a Date as `YYYY-MM-DD` (ISO 8601 day) in the server's local
 * timezone. Mirrors SQLite's `DATE(col, 'localtime')` output so JS-side
 * cutoffs compare correctly against `DATE(col, 'localtime')` filter
 * clauses without timezone drift.
 *
 * Manual construction rather than `toLocaleDateString('en-CA')` — the
 * locale trick produces the same output but couples the format to ICU
 * locale data. A future change to `en-US` would silently return
 * `1/15/2024` instead of `2024-01-15`, breaking lexicographic SQL
 * comparisons without any obvious symptom.
 */
export function localDayString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Options for {@link buildOlderThanFilter}. `column` is the SQL column to
 * compare (literal-trusted); `olderThanDays` is the retention horizon
 * (rows whose local-calendar day is before today − (N − 1) days are
 * matched). Same JS-side cutoff trick as {@link buildDateFilter} — the
 * bound value is stable for the prepared statement's lifetime.
 */
export interface BuildOlderThanFilterOpts {
  column: string
  olderThanDays: number
}

/**
 * Filter clause for retention-style cutoffs ("rows whose local calendar day is
 * before today − (N − 1) days"). Returns parameterized SQL — the cutoff is
 * computed once in JS so the bound value is stable for the lifetime of the
 * prepared statement. Callers spread `bindings` into `.run(...)`.
 */
export function buildOlderThanFilter(opts: BuildOlderThanFilterOpts): {
  clause: string
  bindings: string[]
} {
  const { column, olderThanDays } = opts
  const cutoffIso = computeCutoffIso(new Date(), olderThanDays)
  return {
    clause: `DATE(${column}, 'localtime') < ?`,
    bindings: [cutoffIso],
  }
}

/**
 * Computes the local-calendar cutoff date (as a bare `YYYY-MM-DD` string) for a
 * retention filter that keeps `olderThanDays` days of data. Factored out of
 * {@link buildOlderThanFilter} so the timezone-offset arithmetic that mirrors
 * SQLite's local-day boundary lives in one place.
 */
function computeCutoffIso(now: Date, olderThanDays: number): string {
  // Match the previous template-literal semantics: keep `olderThanDays`
  // worth of data, so the cutoff is the local-calendar date of
  // (today − (olderThanDays − 1) days). Returns the bare YYYY-MM-DD string
  // so SQLite's DATE() comparison is purely lexical against the bound value.
  const offsetMs = now.getTimezoneOffset() * 60_000
  const localNow = new Date(now.getTime() - offsetMs)
  localNow.setUTCDate(localNow.getUTCDate() - (olderThanDays - 1))
  const yyyy = localNow.getUTCFullYear()
  const mm = String(localNow.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(localNow.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}
