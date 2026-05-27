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
 * Response of `/api/accounts/usage-limits` — current session + weekly windows
 * plus any extra-usage (pay-as-you-go) balance. `available: false` means the
 * upstream usage API couldn't be reached.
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
