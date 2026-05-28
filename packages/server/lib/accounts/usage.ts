import {
  AccountUsageSnapshotRowSchema,
  createLogger,
  nowIso,
  type UsageHistoryPoint,
  type UsageLimits,
  type UsageStatus,
} from '@helios/core'
import { exists, readFile } from '@helios/core/fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  defineQuery,
  defineWrite,
  type QueryHandle,
  type SqliteAdapter,
  type WriteHandle,
} from 'zqlite'
import { config } from '../../config'

/** Structured logger for the usage cache, fetch, and snapshot paths. */
const logger = createLogger('accounts-usage')

/**
 * Converts the raw `organizationRateLimitTier` (from `~/.claude.json`) into a
 * human-readable plan label. Known format: "default_claude_{tier}". Examples:
 * "default_claude_max_5x" → "Max (5x)", "default_claude_pro" → "Pro".
 */
export function formatRateLimitTier(raw: string): string {
  const stripped = raw.replace(/^default_claude_/, '')
  const maxMatch = stripped.match(/^max_(\d+x)$/)
  if (maxMatch) return `Max (${maxMatch[1]})`
  if (stripped === 'pro') return 'Pro'
  if (stripped === 'free') return 'Free'
  // Generic fallback: replace underscores and title-case
  return stripped
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

// --- Usage-limits caching + rate-limit backoff -----------------------------
//
// Anthropic's OAuth usage endpoint is itself rate-limited. The dashboard polls
// the route, re-fetches on every account switch, and may run in several tabs;
// the server also polls every 5 minutes. Without throttling, a burst of swaps
// produced enough upstream calls to get HTTP 429, which blanked the card. This
// module-level cache bounds outbound calls to at most one per account per TTL,
// and after a 429 it honours a cooldown window (Retry-After) during which it
// serves the last known numbers instead of calling Anthropic again.

/** Anthropic OAuth usage endpoint — source of the plan limits shown on the account card. */
const ANTHROPIC_OAUTH_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
/** `anthropic-beta` header value the OAuth usage endpoint requires to return data. */
const ANTHROPIC_BETA_HEADER = 'oauth-2025-04-20'

/** Cooldown applied after a 429 when Anthropic sends no Retry-After header. */
const USAGE_RATE_LIMIT_BACKOFF_MS = 60_000
/** Upper bound on a honoured Retry-After, so a bad header can't wedge the card. */
const USAGE_BACKOFF_MAX_MS = 300_000
/** Cap on distinct cached accounts; oldest is evicted past this. */
const USAGE_CACHE_MAX_ENTRIES = 16

/** Human message surfaced on the card for a non-429 upstream failure. */
export const USAGE_NOTICE_UPSTREAM_ERROR = 'Usage temporarily unavailable.'

/**
 * Per-token cache slot — holds the last successful result (served dimmed
 * during rate-limit/error windows), the timestamp of that success (for TTL
 * comparison), and a post-429 cooldown deadline before we'll call Anthropic
 * again for this token.
 */
type UsageCacheEntry = {
  // Last successful result (status 'ok'); null if we have never succeeded for
  // this token. Served (dimmed) during a rate-limit/error window.
  result: UsageLimits | null
  // Date.now() of the last successful fetch; 0 when result is null.
  fetchedAt: number
  // 0 normally; a future timestamp during a post-429 cooldown.
  nextAllowedFetchAt: number
}

/**
 * Module-level usage cache keyed by a non-reversible hash of the token (not
 * the raw secret). A token rotation or account switch yields a different key,
 * so the first request after a switch is a clean miss that fetches fresh —
 * no explicit invalidation needed.
 */
const usageCache = new Map<string, UsageCacheEntry>()

/** Insert/replace a cache entry, evicting the oldest if over the size cap. */
function setUsageCacheEntry(cacheKey: string, entry: UsageCacheEntry): void {
  usageCache.set(cacheKey, entry)
  if (usageCache.size > USAGE_CACHE_MAX_ENTRIES) {
    const oldestKey = usageCache.keys().next().value
    if (oldestKey !== undefined) usageCache.delete(oldestKey)
  }
}

/** Parse a Retry-After header (integer seconds) into clamped milliseconds. */
function parseRetryAfterMs(retryAfterHeader: string | null): number {
  const seconds = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : NaN
  if (Number.isNaN(seconds) || seconds <= 0) return USAGE_RATE_LIMIT_BACKOFF_MS
  return Math.min(seconds * 1000, USAGE_BACKOFF_MAX_MS)
}

/** Build the message shown on the card while we are rate-limited. */
function rateLimitedNotice(opts: {
  retrySeconds: number
  hasLastKnown: boolean
}): string {
  const { retrySeconds, hasLastKnown } = opts
  return hasLastKnown
    ? `Rate limited by Anthropic — showing last known usage (retry in ${retrySeconds}s).`
    : `Rate limited by Anthropic — usage unavailable (retry in ${retrySeconds}s).`
}

/** A successful usage result (fresh numbers). */
function okUsageResult(opts: {
  plan: string | null
  session: UsageLimits['session']
  weekly: UsageLimits['weekly']
  extraUsage: UsageLimits['extra_usage']
}): UsageLimits {
  const { plan, session, weekly, extraUsage } = opts
  return {
    available: true,
    plan,
    session,
    weekly,
    extra_usage: extraUsage,
    fetched_at: new Date().toISOString(),
    status: 'ok',
    notice: null,
    stale: false,
  }
}

/** Re-serve a previously successful result through a rate-limit/error window. */
function staleUsageResult(opts: {
  lastKnown: UsageLimits
  status: UsageStatus
  notice: string
}): UsageLimits {
  const { lastKnown, status, notice } = opts
  return { ...lastKnown, status, notice, stale: true }
}

/**
 * No numbers to show — not configured, or an upstream failure with no cache.
 * Exported so the route can return the not-configured / catch-path shapes.
 */
export function unavailableUsageResult(opts: {
  status: UsageStatus
  notice: string | null
  plan: string | null
}): UsageLimits {
  const { status, notice, plan } = opts
  return {
    available: false,
    plan,
    session: null,
    weekly: [],
    extra_usage: null,
    fetched_at: new Date().toISOString(),
    status,
    notice,
    stale: false,
  }
}

// Inbound schema for Anthropic's raw usage payload. Defined at module scope so
// it is compiled once, not per request. See the field comments for why the
// timestamp + extra_usage shapes are as lenient as they are.
const UsageWindowSchema = z.object({
  utilization: z.number().optional(),
  // Anthropic returns timestamps with a numeric offset (e.g.
  // "2026-05-28T01:30:00.012311+00:00"), not the canonical "Z" form. Bare
  // z.iso.datetime() rejects numeric offsets, so accept them with
  // { offset: true }; we normalize to "Z" on the way out so the rest of the
  // app keeps seeing canonical timestamps.
  resets_at: z.iso.datetime({ offset: true }).nullable().optional(),
})
const AnthropicUsageApiSchema = z.object({
  five_hour: UsageWindowSchema.optional(),
  seven_day: UsageWindowSchema.optional(),
  seven_day_opus: UsageWindowSchema.nullable().optional(),
  seven_day_sonnet: UsageWindowSchema.nullable().optional(),
  extra_usage: z
    .object({
      // When extra usage is disabled (is_enabled: false), Anthropic sends null
      // — not just omitting the field — for used_credits and currency. Every
      // field must tolerate null, or the whole parse fails and the card blanks.
      is_enabled: z.boolean().nullable().optional(),
      used_credits: z.number().nullable().optional(),
      monthly_limit: z.number().nullable().optional(),
      utilization: z.number().nullable().optional(),
      currency: z.string().nullable().optional(),
      disabled_reason: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
})

/**
 * Normalize Anthropic's offset-form timestamps (e.g. "+00:00") to the canonical
 * "Z" ISO form that core's UsageLimitsSchema expects. Returns null for
 * null/missing input. The toISOString() round-trip also drops sub-millisecond
 * precision (".012311" → ".012Z"), which is fine — this value is only used for
 * relative wall-clock display in the card.
 */
function normalizeResetTimestamp(
  resetTimestamp: string | null | undefined,
): string | null {
  return resetTimestamp ? new Date(resetTimestamp).toISOString() : null
}

/** Outcome of a single call to Anthropic's usage endpoint. */
type UsageFetchOutcome =
  | { kind: 'ok'; result: UsageLimits }
  | { kind: 'rate_limited'; retryAfterMs: number }
  | { kind: 'error' }

/**
 * Call Anthropic's OAuth usage endpoint once and map the response into a
 * {@link UsageLimits} result. Distinguishes a 429 (so the caller can apply a
 * backoff) from other upstream failures. Performs no caching itself.
 */
async function fetchUsageFromAnthropic(
  token: string,
  plan: string | null,
): Promise<UsageFetchOutcome> {
  const usageResponse = await fetch(ANTHROPIC_OAUTH_USAGE_URL, {
    headers: {
      Authorization: `Bearer ${token}`,
      'anthropic-beta': ANTHROPIC_BETA_HEADER,
    },
  }).catch(() => null)

  if (!usageResponse) return { kind: 'error' }
  if (usageResponse.status === 429) {
    logger.warn({ status: 429 }, 'usage-limits: rate limited by anthropic')
    return {
      kind: 'rate_limited',
      retryAfterMs: parseRetryAfterMs(usageResponse.headers.get('retry-after')),
    }
  }
  if (!usageResponse.ok) {
    logger.warn(
      { status: usageResponse.status },
      'usage-limits: oauth usage endpoint failed',
    )
    return { kind: 'error' }
  }

  const raw = await usageResponse.json().catch(() => null)
  if (!raw) return { kind: 'error' }
  const parsed = AnthropicUsageApiSchema.safeParse(raw)
  if (!parsed.success) return { kind: 'error' }
  const usageData = parsed.data

  // Map five_hour → session (5-hour rolling window)
  let session: UsageLimits['session'] = null
  if (usageData.five_hour?.utilization !== undefined) {
    session = {
      used_pct: Math.round(usageData.five_hour.utilization),
      resets_at: normalizeResetTimestamp(usageData.five_hour.resets_at),
    }
  }

  // Map per-window fields → weekly limits (skip null/missing windows)
  const weekly: UsageLimits['weekly'] = []
  type UsageWindow = { utilization?: number; resets_at?: string | null }
  const windowEntries: Array<[string, UsageWindow | null | undefined]> = [
    ['7-day', usageData.seven_day],
    ['Opus (7-day)', usageData.seven_day_opus],
    ['Sonnet (7-day)', usageData.seven_day_sonnet],
  ]
  for (const [windowName, usageWindow] of windowEntries) {
    if (
      usageWindow?.utilization !== undefined &&
      usageWindow.utilization !== null
    ) {
      weekly.push({
        name: windowName,
        used_pct: Math.round(usageWindow.utilization),
        reset_at: normalizeResetTimestamp(usageWindow.resets_at),
        message: null,
      })
    }
  }

  // Map extra_usage. `!= null` (not `!== undefined`): when extra usage is
  // disabled used_credits arrives as null, and a null spent_usd would violate
  // the schema's `spent_usd: number`. Treat null like missing.
  let extraUsage: UsageLimits['extra_usage'] = null
  if (usageData.extra_usage?.used_credits != null) {
    extraUsage = {
      spent_usd: usageData.extra_usage.used_credits,
      limit_usd: usageData.extra_usage.monthly_limit ?? null,
      balance_usd: null,
      resets_at: null,
    }
  }

  return {
    kind: 'ok',
    result: okUsageResult({ plan, session, weekly, extraUsage }),
  }
}

/**
 * Insert-shape for `account_usage_snapshots`: the row schema minus the
 * autoincrement `id`. Defined once so both the `defineWrite` params and the
 * cached {@link WriteHandle} share the same generic.
 */
const SnapshotInsertSchema = AccountUsageSnapshotRowSchema.omit({ id: true })

/**
 * Per-db memo of the snapshot INSERT handle (mirrors the other accounts lib
 * files' compile-handles-once factories). `WeakMap` keying lets short-lived
 * in-memory test DBs be garbage-collected with their handle instead of
 * accumulating prepared statements across the suite.
 */
const snapshotWriters = new WeakMap<
  SqliteAdapter,
  WriteHandle<typeof SnapshotInsertSchema>
>()

/**
 * Lazy per-db memo of the snapshot INSERT handle. `defineWrite` compiles a
 * prepared statement; without this memo every snapshot call would recompile,
 * which is inconsistent with the rest of this codebase (catalog / switch-log
 * factories compile-once and close over the handle). The `WeakMap` keying lets
 * short-lived in-memory test DBs be garbage-collected with their handle.
 */
function getSnapshotWriter(
  db: SqliteAdapter,
): WriteHandle<typeof SnapshotInsertSchema> {
  const existing = snapshotWriters.get(db)
  if (existing) return existing
  const writer = defineWrite({
    db,
    params: SnapshotInsertSchema,
    sql: `INSERT INTO account_usage_snapshots
            (account_id, captured_at, plan, session_used_pct, session_resets_at, weekly_data, extra_usage, raw_response)
          VALUES
            ($account_id, $captured_at, $plan, $session_used_pct, $session_resets_at, $weekly_data, $extra_usage, $raw_response)`,
  })
  snapshotWriters.set(db, writer)
  return writer
}

/**
 * Append a usage snapshot row for `accountId` from a successful result
 * (issue #306, Phase 3). Best-effort: a snapshot write must never break the
 * usage response, so failures are logged and swallowed. The prepared statement
 * is memoized per db via {@link getSnapshotWriter}.
 */
export function captureUsageSnapshot(opts: {
  db: SqliteAdapter
  accountId: string
  result: UsageLimits
}): void {
  const { db, accountId, result } = opts
  try {
    getSnapshotWriter(db).runInTransaction({
      account_id: accountId,
      captured_at: nowIso(),
      plan: result.plan,
      session_used_pct: result.session?.used_pct ?? null,
      session_resets_at: result.session?.resets_at ?? null,
      weekly_data: JSON.stringify(result.weekly),
      extra_usage: result.extra_usage
        ? JSON.stringify(result.extra_usage)
        : null,
      raw_response: JSON.stringify(result),
    })
  } catch (error) {
    logger.warn(
      {
        accountId,
        error: error instanceof Error ? error.message : String(error),
      },
      'usage snapshot write failed',
    )
  }
}

/**
 * Resolve the usage limits for a token, applying the cache + 429 backoff and —
 * on a fresh successful fetch — recording a snapshot for `accountId`. This is
 * the single orchestration point shared by the HTTP route and the server's
 * 5-minute capture loop, so both honour the same cache and snapshot policy.
 *
 * @param opts.db - Catalog database (snapshot target).
 * @param opts.token - The active account's OAuth bearer token.
 * @param opts.plan - Human-readable plan label (from `~/.claude.json`), or null.
 * @param opts.accountId - Active account id for snapshot attribution; when null
 *   (no active pointer), the fetch still happens but no snapshot is written.
 */
export async function resolveUsageLimits(opts: {
  db: SqliteAdapter
  token: string
  plan: string | null
  accountId: string | null
}): Promise<UsageLimits> {
  const { db, token, plan, accountId } = opts
  const cacheKey = Bun.hash(token).toString()
  const cacheEntry = usageCache.get(cacheKey)
  const now = Date.now()

  // 1. Fresh cache hit — serve without calling Anthropic.
  if (
    cacheEntry?.result &&
    now < cacheEntry.fetchedAt + config.usageCacheTtlMs
  ) {
    return cacheEntry.result
  }

  // 2. Inside a post-429 cooldown — serve last known (dimmed) if we have it.
  if (cacheEntry && now < cacheEntry.nextAllowedFetchAt) {
    const retrySeconds = Math.ceil((cacheEntry.nextAllowedFetchAt - now) / 1000)
    const notice = rateLimitedNotice({
      retrySeconds,
      hasLastKnown: cacheEntry.result !== null,
    })
    return cacheEntry.result
      ? staleUsageResult({
          lastKnown: cacheEntry.result,
          status: 'rate_limited',
          notice,
        })
      : unavailableUsageResult({ status: 'rate_limited', notice, plan })
  }

  // 3. Cache miss or expired — call Anthropic.
  const outcome = await fetchUsageFromAnthropic(token, plan)

  if (outcome.kind === 'ok') {
    setUsageCacheEntry(cacheKey, {
      result: outcome.result,
      fetchedAt: now,
      nextAllowedFetchAt: 0,
    })
    // Snapshot only on a real successful fetch (not cache hits), and only when
    // we know which account it belongs to.
    if (accountId)
      captureUsageSnapshot({ db, accountId, result: outcome.result })
    return outcome.result
  }

  if (outcome.kind === 'rate_limited') {
    const nextAllowedFetchAt = now + outcome.retryAfterMs
    const lastKnown = cacheEntry?.result ?? null
    setUsageCacheEntry(cacheKey, {
      result: lastKnown,
      fetchedAt: cacheEntry?.fetchedAt ?? 0,
      nextAllowedFetchAt,
    })
    const retrySeconds = Math.ceil(outcome.retryAfterMs / 1000)
    const notice = rateLimitedNotice({
      retrySeconds,
      hasLastKnown: lastKnown !== null,
    })
    return lastKnown
      ? staleUsageResult({ lastKnown, status: 'rate_limited', notice })
      : unavailableUsageResult({ status: 'rate_limited', notice, plan })
  }

  // outcome.kind === 'error' — serve last known (dimmed) if available.
  const lastKnown = cacheEntry?.result ?? null
  return lastKnown
    ? staleUsageResult({
        lastKnown,
        status: 'error',
        notice: USAGE_NOTICE_UPSTREAM_ERROR,
      })
    : unavailableUsageResult({
        status: 'error',
        notice: USAGE_NOTICE_UPSTREAM_ERROR,
        plan,
      })
}

/** The active account's token + plan + id, read from the on-disk artifacts. */
export type ActiveUsageContext = {
  token: string
  plan: string | null
  accountId: string | null
}

/**
 * Read the inputs {@link resolveUsageLimits} needs from disk: the live OAuth
 * token (`~/.claude/.credentials.json`), the plan tier (`~/.claude.json`), and
 * the active account id (the `active` pointer). Shared by the HTTP route and
 * the capture loop so both resolve usage identically. Returns null when there
 * is no usable token (not configured) — the caller maps that to the
 * "not_configured" response or skips the capture tick.
 */
export async function readActiveUsageContext(): Promise<ActiveUsageContext | null> {
  const credsRaw = (await exists(config.claudeCredsPath))
    ? await readFile(config.claudeCredsPath)
    : null
  const token = credsRaw
    ? (JSON.parse(credsRaw) as { claudeAiOauth?: { accessToken?: string } })
        ?.claudeAiOauth?.accessToken
    : undefined
  if (!token) return null

  const claudeJsonRaw = (await exists(config.claudeJsonPath))
    ? await readFile(config.claudeJsonPath)
    : null
  const rawTier = claudeJsonRaw
    ? ((
        JSON.parse(claudeJsonRaw) as {
          oauthAccount?: { organizationRateLimitTier?: string }
        }
      )?.oauthAccount?.organizationRateLimitTier ?? null)
    : null
  const plan = rawTier ? formatRateLimitTier(rawTier) : null

  const activePath = join(config.claudeSwitchDir, 'active')
  const accountId = (await exists(activePath))
    ? (await readFile(activePath)).trim() || null
    : null

  return { token, plan, accountId }
}

/**
 * Capture-loop entry point: read the active account context and resolve usage
 * (which records a snapshot on a fresh fetch). No-op when not configured or
 * when no account is active. Best-effort — never throws into the interval.
 *
 * @returns true if a fetch/snapshot path ran, false on a skip.
 */
export async function captureActiveAccountUsage(
  db: SqliteAdapter,
): Promise<boolean> {
  const context = await readActiveUsageContext()
  if (!context?.accountId) return false
  await resolveUsageLimits({ db, ...context })
  return true
}

/** Param schema for the per-db cached snapshot reader. Defined once so the
 * cached {@link QueryHandle} generic has a stable reference. */
const SnapshotReadParamsSchema = z.object({
  accountId: z.string(),
  fromIso: z.iso.datetime().nullable(),
  toIso: z.iso.datetime().nullable(),
})

/**
 * Per-db memo of the snapshot reader (compile-handles-once pattern, mirrors
 * {@link getSnapshotWriter}). Reads rows oldest-first so the chart can plot
 * left-to-right without re-sorting on the client.
 */
const snapshotReaders = new WeakMap<
  SqliteAdapter,
  QueryHandle<
    typeof SnapshotReadParamsSchema,
    typeof AccountUsageSnapshotRowSchema
  >
>()

/**
 * Lazy per-db memo of the snapshot SELECT handle — mirrors
 * {@link getSnapshotWriter}. Without this, every call to {@link loadUsageHistory}
 * would re-prepare the statement, which is out of step with the catalog /
 * switch-log factories' compile-handles-once pattern.
 */
function getSnapshotReader(
  db: SqliteAdapter,
): QueryHandle<
  typeof SnapshotReadParamsSchema,
  typeof AccountUsageSnapshotRowSchema
> {
  const existing = snapshotReaders.get(db)
  if (existing) return existing
  const reader = defineQuery({
    db,
    params: SnapshotReadParamsSchema,
    result: AccountUsageSnapshotRowSchema,
    // `id ASC` tiebreaker keeps the order deterministic when two snapshots
    // share a `captured_at` (the route + capture loop can both fire in the
    // same millisecond under contention; the insert order from
    // `id AUTOINCREMENT` is the real chronological signal).
    sql: `SELECT * FROM account_usage_snapshots
          WHERE account_id = $accountId
            AND ($fromIso IS NULL OR captured_at >= $fromIso)
            AND ($toIso IS NULL OR captured_at <= $toIso)
          ORDER BY captured_at ASC, id ASC`,
  })
  snapshotReaders.set(db, reader)
  return reader
}

/**
 * Read snapshots for `accountId` between `fromIso`/`toIso` (either nullable
 * for an unbounded end) and reshape them into the dashboard's
 * {@link UsageHistoryPoint} shape — `weekly_data` JSON gets fanned out into
 * a flat `{ [windowName]: pct | null }` so the chart can render one series
 * per weekly window without re-parsing on the client.
 */
export function loadUsageHistory(opts: {
  db: SqliteAdapter
  accountId: string
  fromIso: string | null
  toIso: string | null
}): UsageHistoryPoint[] {
  const { db, accountId, fromIso, toIso } = opts
  const rows = getSnapshotReader(db).all({ accountId, fromIso, toIso })
  return rows.map((row): UsageHistoryPoint => {
    const weekly: Record<string, number | null> = {}
    try {
      const parsed = JSON.parse(row.weekly_data) as Array<{
        name: string
        used_pct: number | null
      }>
      for (const weeklyWindow of parsed) {
        weekly[weeklyWindow.name] = weeklyWindow.used_pct
      }
    } catch {
      // Malformed weekly_data on an older row — degrade to empty rather than
      // failing the whole series read. The snapshot was still useful for the
      // session window % which we read out as a column.
    }
    return {
      ts: row.captured_at,
      session_used_pct: row.session_used_pct,
      weekly,
    }
  })
}
