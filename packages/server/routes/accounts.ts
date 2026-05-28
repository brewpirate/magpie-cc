import { join } from 'node:path'
import {
  AccountsResponseSchema,
  ClaudeAccountSchema,
  createLogger,
  CurrentIdentitySchema,
  ErrorSchema,
  errorMessage,
  type UsageLimits,
  UsageLimitsSchema,
  type UsageStatus,
} from '@helios/core'
import {
  chmodFile,
  ensureDir,
  exists,
  lastModifiedMs,
  readFile,
  unlink,
  writeFile,
} from '@helios/core/fs'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { config } from '../config'

/** Structured logger for this router (account import / switch / usage-fetch events). */
const logger = createLogger('accounts')

/**
 * Indirection over `config.claudeSwitchDir` (the claude-switch accounts
 * directory) so tests can redirect file I/O away from the real
 * `~/.claude-switch`.
 */
function switchDir(): string {
  return config.claudeSwitchDir
}
/**
 * Indirection over `config.claudeCredsPath` (the live
 * `~/.claude/.credentials.json`) — same test-redirection rationale as
 * {@link switchDir}.
 */
function claudeCredsPath(): string {
  return config.claudeCredsPath
}
/**
 * Indirection over `config.claudeJsonPath` (`~/.claude.json`, source of the
 * current identity / plan tier) — same test-redirection rationale as
 * {@link switchDir}.
 */
function claudeJsonPath(): string {
  return config.claudeJsonPath
}

/**
 * Account-id allowlist. Ids become filename fragments (`account<id>.credentials.json`),
 * so they're restricted to safe characters to block path traversal / injection.
 */
const SAFE_ID = /^[a-zA-Z0-9_-]+$/

/**
 * The per-account record as stored (keyed by id) in claude-switch's
 * `accounts.json`. This is the on-disk shape this router reads and writes; the
 * id itself is the map key, not a field here.
 */
interface AccountMeta {
  identifier: string
  username: string
  description: string
  lastUsed: string | null
}

/**
 * GET /current-identity — the email / display name / plan of the currently
 * active Claude login, read locally from `~/.claude.json`'s `oauthAccount`
 * block (no API call). Returns an unverified placeholder when no identity is
 * on disk, so the sidebar always has something to render.
 */
const getCurrentIdentity = createRoute({
  method: 'get',
  path: '/current-identity',
  tags: ['Accounts'],
  summary: 'Verify active credentials against claude.ai and return identity',
  responses: {
    200: {
      content: {
        'application/json': { schema: CurrentIdentitySchema },
      },
      description: 'OK',
    },
  },
})

/**
 * GET / — list every claude-switch account from accounts.json with its active
 * flag, for the dashboard's account switcher. Degrades to an empty,
 * `available: false` response when the accounts file is absent or unparseable.
 */
const getAccounts = createRoute({
  method: 'get',
  path: '/',
  tags: ['Accounts'],
  summary: 'List claude-switch accounts',
  responses: {
    200: {
      content: {
        'application/json': { schema: AccountsResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * POST /import — register a new claude-switch account from a captured Claude
 * session: writes the supplied credentials JSON to a per-account slot (mode
 * 0600) and records its metadata in accounts.json. Rejects ids that aren't
 * filename-safe or that already exist.
 */
const importAccount = createRoute({
  method: 'post',
  path: '/import',
  tags: ['Accounts'],
  summary: 'Import a Claude session as a new account',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            id: z.string(),
            identifier: z.string(),
            username: z.string(),
            description: z.string(),
            credentials: z.string(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), id: z.string() }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid id or id already taken',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'File I/O error',
    },
  },
})

/**
 * DELETE /:id — remove an account: drop its entry from accounts.json, delete
 * its credentials file, and clear the `active` pointer if it was the active
 * account. Credentials-file deletion is non-fatal when the file is missing.
 */
const deleteAccount = createRoute({
  method: 'delete',
  path: '/:id',
  tags: ['Accounts'],
  summary: 'Delete an account',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true) }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid account id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Account not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'File I/O error',
    },
  },
})

/**
 * PATCH /:id — update an account's editable metadata (identifier, username,
 * description) in accounts.json. Does not touch credentials or the active
 * pointer; returns the updated account row for the switcher UI.
 */
const patchAccount = createRoute({
  method: 'patch',
  path: '/:id',
  tags: ['Accounts'],
  summary: 'Update account metadata (identifier, username, description)',
  request: {
    params: z.object({ id: z.string() }),
    body: {
      content: {
        'application/json': {
          schema: z.object({
            identifier: z.string().min(1),
            username: z.string(),
            description: z.string(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: ClaudeAccountSchema },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid account id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Account not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'File I/O error',
    },
  },
})

/**
 * POST /:id/switch — make the named account the active Claude login by swapping
 * its stored credentials into the live `~/.claude/.credentials.json` (after
 * saving the outgoing account's live creds back to its slot) and updating the
 * `active` pointer. See the handler for the non-atomic-swap caveat.
 */
const switchAccount = createRoute({
  method: 'post',
  path: '/:id/switch',
  tags: ['Accounts'],
  summary: 'Switch active Claude account',
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ ok: z.literal(true), switched_to: z.string() }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid account id',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Account not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'File I/O error',
    },
  },
})

/**
 * GET /usage-limits — the active account's plan usage (session + weekly windows
 * + extra-usage spend) fetched from Anthropic, served through the module-level
 * cache + 429 backoff so the dashboard's polling can't itself trigger rate
 * limiting. Always returns 200 with a status field rather than an HTTP error.
 */
const getUsageLimits = createRoute({
  method: 'get',
  path: '/usage-limits',
  tags: ['Accounts'],
  summary: 'Fetch plan usage limits from claude.ai',
  responses: {
    200: {
      content: { 'application/json': { schema: UsageLimitsSchema } },
      description: 'OK',
    },
  },
})

/**
 * GET /version — monotonic counter (accounts.json mtime in ms) the dashboard
 * polls to detect when the account list changed out-of-band (e.g. an external
 * `claude-switch` run) so it can refetch without a full reload.
 */
const getVersion = createRoute({
  method: 'get',
  path: '/version',
  tags: ['Accounts'],
  summary:
    'Monotonic counter incremented whenever accounts.json changes on disk',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ version: z.number() }) },
      },
      description: 'OK',
    },
  },
})

/** Anthropic OAuth usage endpoint — source of the plan limits shown on the account card. */
const ANTHROPIC_OAUTH_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
/** `anthropic-beta` header value the OAuth usage endpoint requires to return data. */
const ANTHROPIC_BETA_HEADER = 'oauth-2025-04-20'

/**
 * Converts the raw `rateLimitTier` from the credentials file into a
 * human-readable plan label. Known format: "default_claude_{tier}".
 * Examples: "default_claude_max_5x" → "Max (5x)", "default_claude_pro" → "Pro".
 */
function formatRateLimitTier(raw: string): string {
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
// this route, re-fetches on every account switch, and may run in several tabs
// — without throttling, a burst of swaps produced enough upstream calls to get
// HTTP 429, which blanked the card. This module-level cache bounds outbound
// calls to at most one per account per TTL, and after a 429 it honours a
// cooldown window (Retry-After) during which it serves the last known numbers
// instead of calling Anthropic again.

/** Cooldown applied after a 429 when Anthropic sends no Retry-After header. */
const USAGE_RATE_LIMIT_BACKOFF_MS = 60_000
/** Upper bound on a honoured Retry-After, so a bad header can't wedge the card. */
const USAGE_BACKOFF_MAX_MS = 300_000
/** Cap on distinct cached accounts; oldest is evicted past this. */
const USAGE_CACHE_MAX_ENTRIES = 16

/**
 * One {@link usageCache} entry: the last good usage numbers for a token plus
 * the bookkeeping the rate-limit backoff needs (when it was fetched, and when
 * the next outbound call to Anthropic is allowed after a 429).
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
 * Module-level usage-limits cache. Keyed by a non-reversible hash of the token
 * (not the raw secret). A token rotation or account switch yields a different
 * key, so the first request after a switch is a clean miss that fetches fresh —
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

/** Card message shown when the usage fetch failed and there's no cached value to fall back on. */
const USAGE_NOTICE_UPSTREAM_ERROR = 'Usage temporarily unavailable.'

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

/** No numbers to show — not configured, or an upstream failure with no cache. */
function unavailableUsageResult(opts: {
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
 * HTTP route group for the Claude Code account / login state. Reads
 * the on-disk OAuth credential file and surfaces the current identity
 * + account switcher to the dashboard sidebar.
 */
export function accountsRouter(): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getCurrentIdentity, async (context) => {
    const notVerified = {
      verified: false,
      email: null,
      name: null,
      plan: null,
      subscriptionType: null,
    }
    try {
      // Read identity from ~/.claude.json oauthAccount — no API call needed.
      const claudeJsonFilePath = claudeJsonPath()
      const claudeJsonRaw = (await exists(claudeJsonFilePath))
        ? await readFile(claudeJsonFilePath)
        : null
      if (!claudeJsonRaw) return context.json(notVerified, 200)

      const claudeJson = JSON.parse(claudeJsonRaw) as {
        oauthAccount?: {
          emailAddress?: string
          displayName?: string
          organizationRateLimitTier?: string
          organizationType?: string
        }
      }
      const oauthAccount = claudeJson?.oauthAccount
      if (!oauthAccount) return context.json(notVerified, 200)

      const email = oauthAccount.emailAddress ?? null
      const name = oauthAccount.displayName ?? null
      const rawTier = oauthAccount.organizationRateLimitTier ?? null
      const plan = rawTier ? formatRateLimitTier(rawTier) : null
      const subscriptionType = oauthAccount.organizationType ?? null

      return context.json(
        { verified: true, email, name, plan, subscriptionType },
        200,
      )
    } catch {
      return context.json(notVerified, 200)
    }
  })

  app.openapi(getAccounts, async (context) => {
    const directory = switchDir()
    const accountsPath = join(directory, 'accounts.json')
    const activePath = join(directory, 'active')
    // `.catch(() => null)` guards a TOCTOU race where the file is deleted
    // between `exists()` and `readFile()`. The original `fs.readFile(...).catch(() => null)`
    // collapsed both branches; the two-call facade pattern needs the explicit
    // catch to preserve the graceful "no accounts available" response.
    const [accountsRaw, activeId] = await Promise.all([
      exists(accountsPath)
        .then((ok) => (ok ? readFile(accountsPath) : null))
        .catch(() => null),
      exists(activePath)
        .then((ok) =>
          ok ? readFile(activePath).then((text) => text.trim()) : null,
        )
        .catch(() => null),
    ])
    if (accountsRaw === null) {
      return context.json({ accounts: [], active: null, available: false }, 200)
    }
    try {
      const accountsMap: Record<string, AccountMeta> = JSON.parse(accountsRaw)
      const accounts = Object.entries(accountsMap).map(([id, meta]) => ({
        id,
        identifier: meta.identifier ?? id,
        username: meta.username ?? '',
        description: meta.description ?? '',
        lastUsed: meta.lastUsed ?? null,
        isActive: id === activeId,
      }))
      return context.json(
        { accounts, active: activeId ?? null, available: true },
        200,
      )
    } catch {
      return context.json({ accounts: [], active: null, available: false }, 200)
    }
  })

  app.openapi(switchAccount, async (context) => {
    const { id: targetId } = context.req.valid('param')

    if (!SAFE_ID.test(targetId)) {
      return context.json({ error: 'invalid account id' }, 400)
    }

    const directory = switchDir()
    const credsPath = claudeCredsPath()

    // Verify the target account exists in the metadata map
    const accountsPath = join(directory, 'accounts.json')
    const accountsRaw = (await exists(accountsPath))
      ? await readFile(accountsPath)
      : '{}'
    const accountsMap: Record<string, AccountMeta> = JSON.parse(accountsRaw)
    if (!accountsMap[targetId]) {
      return context.json({ error: `account '${targetId}' not found` }, 404)
    }

    const targetCredsPath = join(
      directory,
      `account${targetId}.credentials.json`,
    )
    if (!(await exists(targetCredsPath))) {
      return context.json(
        { error: `credentials file for account '${targetId}' not found` },
        404,
      )
    }

    try {
      const activePath = join(directory, 'active')
      const currentActiveId = (await exists(activePath))
        ? (await readFile(activePath)).trim()
        : null

      // Step 1: Write live credentials back to the outgoing slot (preserves OAuth refreshes).
      // Step 2: Copy target credentials to the live location.
      // Step 3: Update the active pointer.
      // NOTE: this is not atomic — a crash between steps 2 and 3 leaves credentials
      // swapped but `active` pointing at the wrong account. Acceptable for a dev tool
      // but callers should not assume consistency without checking both files.
      //
      // Mode 0o600 on credentials files: writeFile has no mode option, so we
      // chmod immediately after. There's a tiny window between write and
      // chmod where the file exists at the process umask; acceptable for a
      // single-user dev tool.
      if (currentActiveId && currentActiveId !== targetId) {
        if (await exists(credsPath)) {
          const liveCreds = await readFile(credsPath)
          const outgoingSlot = join(
            directory,
            `account${currentActiveId}.credentials.json`,
          )
          await writeFile(outgoingSlot, liveCreds)
          await chmodFile(outgoingSlot, 0o600)
        }
      }

      const targetCreds = await readFile(targetCredsPath)
      await writeFile(credsPath, targetCreds)
      await chmodFile(credsPath, 0o600)
      await writeFile(activePath, targetId)
    } catch (error) {
      return context.json({ error: String(error) }, 500)
    }

    // Update lastUsed independently — a failure here must not mask a successful switch.
    try {
      accountsMap[targetId].lastUsed = new Date().toISOString()
      await writeFile(
        join(directory, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )
    } catch {
      // Non-fatal: metadata is stale but credentials were already swapped.
    }

    return context.json({ ok: true as const, switched_to: targetId }, 200)
  })

  app.openapi(patchAccount, async (context) => {
    const { id } = context.req.valid('param')
    if (!SAFE_ID.test(id))
      return context.json({ error: 'invalid account id' }, 400)

    const { identifier, username, description } = context.req.valid('json')
    const directory = switchDir()

    const accountsPath = join(directory, 'accounts.json')
    if (!(await exists(accountsPath)))
      return context.json({ error: `account '${id}' not found` }, 404)
    const accountsRaw = await readFile(accountsPath)

    let accountsMap: Record<string, AccountMeta>
    try {
      accountsMap = JSON.parse(accountsRaw)
    } catch {
      return context.json({ error: `account '${id}' not found` }, 404)
    }
    if (!accountsMap[id])
      return context.json({ error: `account '${id}' not found` }, 404)

    accountsMap[id] = { ...accountsMap[id], identifier, username, description }

    try {
      await writeFile(accountsPath, JSON.stringify(accountsMap, null, 2))
    } catch (error) {
      return context.json({ error: errorMessage(error) }, 500)
    }

    const activePath = join(directory, 'active')
    const activeId = (await exists(activePath))
      ? (await readFile(activePath)).trim()
      : null

    return context.json(
      {
        id,
        identifier,
        username,
        description,
        lastUsed: accountsMap[id].lastUsed ?? null,
        isActive: id === activeId,
      },
      200,
    )
  })

  app.openapi(importAccount, async (context) => {
    const body = context.req.valid('json')
    const { id, identifier, username, description, credentials } = body

    if (!SAFE_ID.test(id)) {
      return context.json({ error: 'invalid account id' }, 400)
    }

    // Validate credentials is parseable JSON
    try {
      JSON.parse(credentials)
    } catch {
      return context.json({ error: 'credentials must be valid JSON' }, 400)
    }

    const directory = switchDir()

    // Ensure accounts directory exists. ensureDir is idempotent — the catch
    // covers genuine permission/IO failures, which we let the import
    // continue past since the next steps will surface the real error.
    await ensureDir(directory).catch(() => {})

    // Check id is not already taken
    const accountsPath = join(directory, 'accounts.json')
    const accountsRaw = (await exists(accountsPath))
      ? await readFile(accountsPath)
      : '{}'
    let accountsMap: Record<string, AccountMeta>
    try {
      accountsMap = JSON.parse(accountsRaw)
    } catch {
      accountsMap = {}
    }
    if (accountsMap[id]) {
      return context.json({ error: `account id '${id}' already exists` }, 400)
    }

    try {
      const credsTarget = join(directory, `account${id}.credentials.json`)
      await writeFile(credsTarget, credentials)
      await chmodFile(credsTarget, 0o600)
      accountsMap[id] = {
        identifier,
        username,
        description,
        lastUsed: null,
      }
      await writeFile(accountsPath, JSON.stringify(accountsMap, null, 2))
    } catch (error) {
      return context.json({ error: errorMessage(error) }, 500)
    }

    return context.json({ ok: true as const, id }, 200)
  })

  app.openapi(deleteAccount, async (context) => {
    const { id } = context.req.valid('param')

    if (!SAFE_ID.test(id)) {
      return context.json({ error: 'invalid account id' }, 400)
    }

    const directory = switchDir()

    const accountsPath = join(directory, 'accounts.json')
    if (!(await exists(accountsPath))) {
      return context.json({ error: `account '${id}' not found` }, 404)
    }
    const accountsRaw = await readFile(accountsPath)

    let accountsMap: Record<string, AccountMeta>
    try {
      accountsMap = JSON.parse(accountsRaw)
    } catch {
      return context.json({ error: `account '${id}' not found` }, 404)
    }

    if (!accountsMap[id]) {
      return context.json({ error: `account '${id}' not found` }, 404)
    }

    try {
      delete accountsMap[id]
      await writeFile(accountsPath, JSON.stringify(accountsMap, null, 2))

      // Delete credentials file (non-fatal if missing)
      await unlink(join(directory, `account${id}.credentials.json`)).catch(
        () => {},
      )

      // Clear active pointer if this account was active
      const activePath = join(directory, 'active')
      const activeId = (await exists(activePath))
        ? (await readFile(activePath)).trim()
        : null
      if (activeId === id) {
        await unlink(activePath).catch(() => {})
      }
    } catch (error) {
      return context.json({ error: errorMessage(error) }, 500)
    }

    return context.json({ ok: true as const }, 200)
  })

  app.openapi(getUsageLimits, async (context) => {
    try {
      // Read Bearer token from credentials file
      const credsFilePath = claudeCredsPath()
      const credsRaw = (await exists(credsFilePath))
        ? await readFile(credsFilePath)
        : null
      if (!credsRaw) {
        return context.json(
          unavailableUsageResult({
            status: 'not_configured',
            notice: null,
            plan: null,
          }),
          200,
        )
      }

      const creds = JSON.parse(credsRaw) as {
        claudeAiOauth?: { accessToken?: string }
      }
      const token = creds?.claudeAiOauth?.accessToken
      if (!token) {
        return context.json(
          unavailableUsageResult({
            status: 'not_configured',
            notice: null,
            plan: null,
          }),
          200,
        )
      }

      // Read plan tier from ~/.claude.json oauthAccount (no API call needed)
      const claudeJsonFilePath = claudeJsonPath()
      const claudeJsonRaw = (await exists(claudeJsonFilePath))
        ? await readFile(claudeJsonFilePath)
        : null
      const claudeJson = claudeJsonRaw
        ? (JSON.parse(claudeJsonRaw) as {
            oauthAccount?: { organizationRateLimitTier?: string }
          })
        : null
      const rawTier =
        claudeJson?.oauthAccount?.organizationRateLimitTier ?? null
      const plan = rawTier ? formatRateLimitTier(rawTier) : null

      // Cache key is a non-reversible hash of the token, not the secret itself.
      const cacheKey = Bun.hash(token).toString()
      const cacheEntry = usageCache.get(cacheKey)
      const now = Date.now()

      // 1. Fresh cache hit — serve without calling Anthropic.
      if (
        cacheEntry?.result &&
        now < cacheEntry.fetchedAt + config.usageCacheTtlMs
      ) {
        return context.json(cacheEntry.result, 200)
      }

      // 2. Inside a post-429 cooldown — serve last known (dimmed) if we have it.
      if (cacheEntry && now < cacheEntry.nextAllowedFetchAt) {
        const retrySeconds = Math.ceil(
          (cacheEntry.nextAllowedFetchAt - now) / 1000,
        )
        const notice = rateLimitedNotice({
          retrySeconds,
          hasLastKnown: cacheEntry.result !== null,
        })
        return context.json(
          cacheEntry.result
            ? staleUsageResult({
                lastKnown: cacheEntry.result,
                status: 'rate_limited',
                notice,
              })
            : unavailableUsageResult({ status: 'rate_limited', notice, plan }),
          200,
        )
      }

      // 3. Cache miss or expired — call Anthropic.
      const outcome = await fetchUsageFromAnthropic(token, plan)

      if (outcome.kind === 'ok') {
        setUsageCacheEntry(cacheKey, {
          result: outcome.result,
          fetchedAt: now,
          nextAllowedFetchAt: 0,
        })
        return context.json(outcome.result, 200)
      }

      if (outcome.kind === 'rate_limited') {
        const nextAllowedFetchAt = now + outcome.retryAfterMs
        const lastKnown = cacheEntry?.result ?? null
        // Record the cooldown so subsequent requests don't call Anthropic
        // again until it passes; keep any last-good result to serve dimmed.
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
        return context.json(
          lastKnown
            ? staleUsageResult({
                lastKnown,
                status: 'rate_limited',
                notice,
              })
            : unavailableUsageResult({ status: 'rate_limited', notice, plan }),
          200,
        )
      }

      // outcome.kind === 'error' — serve last known (dimmed) if available.
      const lastKnown = cacheEntry?.result ?? null
      return context.json(
        lastKnown
          ? staleUsageResult({
              lastKnown,
              status: 'error',
              notice: USAGE_NOTICE_UPSTREAM_ERROR,
            })
          : unavailableUsageResult({
              status: 'error',
              notice: USAGE_NOTICE_UPSTREAM_ERROR,
              plan,
            }),
        200,
      )
    } catch {
      return context.json(
        unavailableUsageResult({
          status: 'error',
          notice: USAGE_NOTICE_UPSTREAM_ERROR,
          plan: null,
        }),
        200,
      )
    }
  })

  app.openapi(getVersion, async (context) => {
    const accountsPath = join(switchDir(), 'accounts.json')
    if (!(await exists(accountsPath))) return context.json({ version: 0 }, 200)
    // `lastModifiedMs` returns ms since epoch — same units as
    // `fs.stat.mtimeMs`, so version monotonicity carries over for any
    // operator watching this endpoint.
    return context.json({ version: await lastModifiedMs(accountsPath) }, 200)
  })

  return app
}
