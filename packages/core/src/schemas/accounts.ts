import { z } from 'zod'

/** One claude-switch account entry. `isActive` marks the currently-selected one. */
export const ClaudeAccountSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  username: z.string(),
  description: z.string(),
  lastUsed: z.string().nullable(),
  isActive: z.boolean(),
})
export type ClaudeAccount = z.infer<typeof ClaudeAccountSchema>

/** Response of `/api/accounts`. `available` is false when claude-switch isn't installed. */
export const AccountsResponseSchema = z.object({
  accounts: z.array(ClaudeAccountSchema),
  active: z.string().nullable(),
  available: z.boolean(),
})
export type AccountsResponse = z.infer<typeof AccountsResponseSchema>

/**
 * Response of `/api/accounts/current-identity` — the active credentials
 * verified against claude.ai. `verified: false` with null fields means the
 * check failed (offline / revoked).
 */
export const CurrentIdentitySchema = z.object({
  verified: z.boolean(),
  email: z.string().nullable(),
  name: z.string().nullable(),
  plan: z.string().nullable(),
  subscriptionType: z.string().nullable(),
})
export type CurrentIdentity = z.infer<typeof CurrentIdentitySchema>

/** One weekly usage-limit window inside the usage-limits response. */
export const UsageLimitItemSchema = z.object({
  name: z.string(),
  used_pct: z.number(),
  reset_at: z.iso.datetime().nullable(),
  message: z.string().nullable(),
})
export type UsageLimitItem = z.infer<typeof UsageLimitItemSchema>

/**
 * State of a usage-limits fetch. Lets the dashboard tell apart the several
 * reasons there might be no usable numbers, which would otherwise all look
 * like the same blank card:
 * - `ok` — fresh numbers fetched successfully.
 * - `not_configured` — no claude-switch credentials / OAuth token present.
 * - `rate_limited` — Anthropic's usage endpoint returned 429; we are in a
 *   backoff window and serving the last known numbers (if any).
 * - `error` — any other upstream failure (non-200 or unparseable response).
 */
export const UsageStatusSchema = z.enum([
  'ok',
  'not_configured',
  'rate_limited',
  'error',
])
export type UsageStatus = z.infer<typeof UsageStatusSchema>

/**
 * Response of `/api/accounts/usage-limits` — current session + weekly windows
 * plus any extra-usage (pay-as-you-go) balance.
 *
 * `available` means there are numbers worth rendering (session or weekly
 * present); `status` / `notice` / `stale` describe *why* the data is in the
 * state it is so the card can show a message instead of silently blanking.
 */
export const UsageLimitsSchema = z.object({
  available: z.boolean(),
  plan: z.string().nullable(),
  session: z
    .object({ used_pct: z.number(), resets_at: z.iso.datetime().nullable() })
    .nullable(),
  weekly: z.array(UsageLimitItemSchema),
  extra_usage: z
    .object({
      spent_usd: z.number(),
      limit_usd: z.number().nullable(),
      balance_usd: z.number().nullable(),
      resets_at: z.iso.datetime().nullable(),
    })
    .nullable(),
  fetched_at: z.iso.datetime(),
  // Why the response is in its current state (see UsageStatusSchema).
  status: UsageStatusSchema,
  // Human-readable message for the card to surface; null when status is 'ok'.
  notice: z.string().nullable(),
  // True when session/weekly numbers come from a prior successful fetch and
  // are being served through a rate-limit/error window — the card dims them.
  stale: z.boolean(),
})
export type UsageLimits = z.infer<typeof UsageLimitsSchema>

/** Request body for `/api/accounts/import` — adds an account from raw credentials. */
export const ImportAccountBodySchema = z.object({
  id: z.string(),
  identifier: z.string(),
  username: z.string(),
  description: z.string(),
  credentials: z.string(),
})
export type ImportAccountBody = z.infer<typeof ImportAccountBodySchema>

/**
 * One point in the per-account usage time series (issue #306, Phase 4). One
 * row of `account_usage_snapshots` reshaped for the dashboard chart: the
 * session window's % and a flat map of weekly-window name → %. Captured at
 * `timestamp` (the snapshot's `captured_at`).
 */
export const UsageHistoryPointSchema = z.object({
  timestamp: z.iso.datetime(),
  session_used_pct: z.number().int().nullable(),
  weekly: z.record(z.string(), z.number().nullable()),
})
export type UsageHistoryPoint = z.infer<typeof UsageHistoryPointSchema>

/** Response of `/api/accounts/usage-history` — time series for one account. */
export const UsageHistoryResponseSchema = z.object({
  account_id: z.string(),
  points: z.array(UsageHistoryPointSchema),
})
export type UsageHistoryResponse = z.infer<typeof UsageHistoryResponseSchema>

/**
 * One entry in the account-switch timeline returned by
 * `/api/accounts/timeline` (issue #306, Phase 4) — a single switch row,
 * surfaced for the session-detail credential-timeline strip.
 */
export const AccountTimelineEntrySchema = z.object({
  switched_at: z.iso.datetime(),
  account_id: z.string(),
  previous_account_id: z.string().nullable(),
})
export type AccountTimelineEntry = z.infer<typeof AccountTimelineEntrySchema>

/**
 * Response of `/api/accounts/timeline` — switches inside the `[from, to]`
 * window, plus the account that was already active at `from` (so the consumer
 * can render the leading segment of the strip without a separate lookup).
 */
export const AccountTimelineResponseSchema = z.object({
  active_at_from: z.string().nullable(),
  transitions: z.array(AccountTimelineEntrySchema),
})
export type AccountTimelineResponse = z.infer<
  typeof AccountTimelineResponseSchema
>
