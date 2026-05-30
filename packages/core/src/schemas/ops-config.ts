import { z } from 'zod'

/**
 * Operational-config vocabulary and schemas (issue #339).
 *
 * This module is the single source of truth for the runtime-tunable
 * cadences and rate limits the operator edits on the dashboard config page:
 *
 * - **refresh buckets** — semantic tiers the dashboard's polling hooks share
 *   (15 `refetchInterval` sites collapse to 5 buckets).
 * - **server task intervals** — the cadences of the 5 background loops in the
 *   server's `index.ts` (sync, usage capture, schedule materialize, TOTP
 *   cleanup, retention).
 * - **anthropic** — the proactive per-credential rate cap and the usage-limits
 *   result-cache TTL that together control how often the server calls
 *   Anthropic upstream.
 *
 * It lives in `@helios/core` because both the server (which enforces these
 * values in loops, the rate limiter, and the GET/PUT route) and the dashboard
 * (which renders the editor and falls back to the defaults while the config
 * query loads) need the exact same vocabulary and bounds. Declaring it once
 * here is the `dry-and-reuse.md` cross-boundary-vocabulary rule applied.
 *
 * Every default below equals the literal the code uses today, so adopting this
 * config changes no behaviour until the operator edits a value.
 */

/**
 * Semantic polling tiers. The dashboard's `refetchInterval` hooks are grouped
 * into these buckets by data volatility rather than each carrying its own
 * literal — so the operator tunes ~5 knobs, not ~15. A hook's bucket is a code
 * decision (it expresses how fresh that data must be); only the bucket's
 * millisecond value is user-editable.
 */
export const REFRESH_BUCKETS = [
  'realtime',
  'live',
  'lists',
  'dashboards',
  'usage',
] as const

/** One of the {@link REFRESH_BUCKETS} tier names. */
export type RefreshBucket = (typeof REFRESH_BUCKETS)[number]

/**
 * Default poll cadence (milliseconds) per {@link RefreshBucket}. These are the
 * cadences the dashboard hooks used as inline literals before #339:
 * `realtime` was `useAccountsVersion` (2s), `live` was the 5s live/terminal/
 * task pollers, `lists` was the 10s attention/decisions/inbox lists,
 * `dashboards` was the 30s health/summary/accounts panels, and `usage` was the
 * 5-min usage pollers (matched to the server capture loop).
 */
export const REFRESH_BUCKET_DEFAULTS_MS: Record<RefreshBucket, number> = {
  realtime: 2000,
  live: 5000,
  lists: 10_000,
  dashboards: 30_000,
  usage: 300_000,
}

/**
 * Keys of the server's background task loops. Each is an independent operation
 * with its own natural cadence (60s materialize vs 4h retention), so unlike the
 * client buckets there is nothing to collapse — one knob per loop.
 */
export const SERVER_TASK_KEYS = [
  'sync',
  'usageCapture',
  'scheduleMaterialize',
  'totpCleanup',
  'retention',
] as const

/** One of the {@link SERVER_TASK_KEYS} loop names. */
export type ServerTaskKey = (typeof SERVER_TASK_KEYS)[number]

/**
 * Default interval (milliseconds) per server task loop. These equal the
 * literals in `index.ts` today: `sync` is the `CC_SYNC_INTERVAL` env default
 * (120s), `usageCapture` and `totpCleanup` are 5 min, `scheduleMaterialize` is
 * 60s, and `retention` is 4 hours.
 */
export const SERVER_TASK_DEFAULTS_MS: Record<ServerTaskKey, number> = {
  sync: 120_000,
  usageCapture: 300_000,
  scheduleMaterialize: 60_000,
  totpCleanup: 300_000,
  retention: 14_400_000,
}

/**
 * Default proactive Anthropic rate cap (calls per minute, per credential).
 * This is a burst ceiling, not a normal-path throttle: the steady state is one
 * usage capture every 5 minutes plus polls served from the 60s result cache,
 * so the default of 10/min is never approached in normal use — it exists to
 * stop a runaway loop or a multi-tab burst from hammering the upstream.
 */
export const ANTHROPIC_RATE_DEFAULT_PER_MIN = 10

/** Default TTL (milliseconds) of the usage-limits result cache (the existing `CC_USAGE_CACHE_TTL_MS` default). */
export const ANTHROPIC_USAGE_CACHE_TTL_DEFAULT_MS = 60_000

/**
 * Floor for any interval value (1 second). The managed-loop scheduler clamps
 * to this so a mistaken tiny value can never turn a loop into a busy-spin, and
 * the PUT body schema rejects anything below it.
 */
export const INTERVAL_MIN_MS = 1000

/** Ceiling for any interval value (24 hours) — well above the 4h retention default. */
export const INTERVAL_MAX_MS = 86_400_000

/** Minimum editable Anthropic rate cap (1 call/min). */
export const ANTHROPIC_RATE_MIN_PER_MIN = 1

/** Maximum editable Anthropic rate cap (600 calls/min = 10/s). */
export const ANTHROPIC_RATE_MAX_PER_MIN = 600

/**
 * Response of `GET /api/config/ops` — the fully resolved operational config
 * (`system_state` overrides merged over env and the defaults above). Every
 * field is a concrete value the consumer can use directly; nothing is
 * optional here because the server always resolves to a default.
 */
export const OpsConfigSchema = z.object({
  refreshBuckets: z.object({
    realtime: z.number().int(),
    live: z.number().int(),
    lists: z.number().int(),
    dashboards: z.number().int(),
    usage: z.number().int(),
  }),
  serverTasks: z.object({
    sync: z.number().int(),
    usageCapture: z.number().int(),
    scheduleMaterialize: z.number().int(),
    totpCleanup: z.number().int(),
    retention: z.number().int(),
  }),
  anthropic: z.object({
    rateLimitPerMin: z.number().int(),
    usageCacheTtlMs: z.number().int(),
  }),
})
export type OpsConfig = z.infer<typeof OpsConfigSchema>

/**
 * Bounded interval field reused across every editable interval in the PUT
 * body. The min/max guard is what makes a footgun value (a 0ms busy-loop, an
 * absurd cadence) a 400 at the boundary rather than a broken running server.
 */
const editableIntervalField = z
  .number()
  .int()
  .min(INTERVAL_MIN_MS)
  .max(INTERVAL_MAX_MS)

/**
 * Request body for `PUT /api/config/ops` — a partial update. Every group and
 * every field is optional so the dashboard can save one section without
 * round-tripping the others; the server upserts only the keys provided. Each
 * interval is bounds-checked; the Anthropic rate cap and cache TTL have their
 * own bounds (TTL may be 0 to disable the cache).
 */
export const OpsConfigBodySchema = z.object({
  refreshBuckets: z
    .object({
      realtime: editableIntervalField.optional(),
      live: editableIntervalField.optional(),
      lists: editableIntervalField.optional(),
      dashboards: editableIntervalField.optional(),
      usage: editableIntervalField.optional(),
    })
    .optional(),
  serverTasks: z
    .object({
      sync: editableIntervalField.optional(),
      usageCapture: editableIntervalField.optional(),
      scheduleMaterialize: editableIntervalField.optional(),
      totpCleanup: editableIntervalField.optional(),
      retention: editableIntervalField.optional(),
    })
    .optional(),
  anthropic: z
    .object({
      rateLimitPerMin: z
        .number()
        .int()
        .min(ANTHROPIC_RATE_MIN_PER_MIN)
        .max(ANTHROPIC_RATE_MAX_PER_MIN)
        .optional(),
      usageCacheTtlMs: z.number().int().min(0).max(INTERVAL_MAX_MS).optional(),
    })
    .optional(),
})
export type OpsConfigBody = z.infer<typeof OpsConfigBodySchema>
