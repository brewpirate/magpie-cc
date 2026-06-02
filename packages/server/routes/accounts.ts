import { join } from 'node:path'
import {
  type AccountRow,
  AccountsResponseSchema,
  AccountTimelineResponseSchema,
  ClaudeAccountSchema,
  CurrentIdentitySchema,
  ErrorSchema,
  errorMessage,
  nowIso,
  UsageHistoryResponseSchema,
  UsageLimitsSchema,
} from '@magpie/core'
import { chmodFile, exists, readFile, unlink, writeFile } from '@magpie/core/fs'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import type { SqliteAdapter } from 'zqlite'
import { config } from '../config'
import type { AnthropicClient } from '../lib/anthropic/client'
import {
  type AccountCatalog,
  createAccountCatalog,
} from '../lib/accounts/catalog'
import {
  type AccountSwitchLog,
  createAccountSwitchLog,
} from '../lib/accounts/switch-log'
import {
  formatRateLimitTier,
  loadUsageHistory,
  readActiveUsageContext,
  resolveUsageLimits,
  unavailableUsageResult,
  USAGE_NOTICE_UPSTREAM_ERROR,
} from '../lib/accounts/usage'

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
 * Account-id allowlist. Ids appear in URLs and historically named the per-slot
 * credentials files; restricted to safe characters to block path traversal /
 * injection across both surfaces.
 */
const SAFE_ID = /^[a-zA-Z0-9_-]+$/

/** One OpenAPI response entry whose body is the shared {@link ErrorSchema} envelope. */
type ErrorResponseDefinition = {
  content: { 'application/json': { schema: typeof ErrorSchema } }
  description: string
}

/**
 * Shared 400/404/500 OpenAPI response definitions for the account-mutation
 * routes (delete / patch / switch). All three take a `:id` param, validate it
 * against {@link SAFE_ID}, look the account up in the catalog, and surface
 * filesystem failures the same way — so the error half of each route's
 * `responses` is declared once here and spread in, leaving each route to
 * declare only its distinct 200 shape. The status codes are kept as literal
 * keys (not widened to `number`) so `@hono/zod-openapi` still infers each
 * handler's permitted `context.json(..., status)` returns from the spread.
 */
const ACCOUNT_MUTATION_ERROR_RESPONSES: {
  400: ErrorResponseDefinition
  404: ErrorResponseDefinition
  500: ErrorResponseDefinition
} = {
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
 * GET / — list every account from the SQLite catalog (issue #306, Phase 1)
 * with its active flag, for the dashboard's account switcher. Returns an
 * empty `available: false` response when the catalog holds no non-deleted
 * rows so the dashboard can render its "not configured" state.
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
 * session: stores both metadata and the supplied credentials JSON in the
 * SQLite catalog (issue #306, Phase 1 — no per-slot file is written). Rejects
 * ids that aren't filename-safe or that already exist in the catalog.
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
 * DELETE /:id — remove an account: soft-delete the catalog row (the tombstone
 * keeps Phase 2/3 history references resolvable; the `credentials` column is
 * scrubbed in the same UPDATE) and clear the `active` pointer if this was the
 * active account. The live `~/.claude/.credentials.json` is intentionally left
 * as-is — deleting the active account doesn't log the CLI out mid-session.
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
    ...ACCOUNT_MUTATION_ERROR_RESPONSES,
  },
})

/**
 * PATCH /:id — update an account's editable metadata (identifier, username,
 * description) in the catalog. Does not touch credentials or the active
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
    ...ACCOUNT_MUTATION_ERROR_RESPONSES,
  },
})

/**
 * POST /:id/switch — make the named account the active Claude login by
 * writing its stored credentials (from the catalog) into the live
 * `~/.claude/.credentials.json` after saving the outgoing account's
 * freshly-refreshed live creds back to ITS catalog row, then updating the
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
    ...ACCOUNT_MUTATION_ERROR_RESPONSES,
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
 * GET /version — monotonic counter (`MAX(id) FROM account_switches`) the
 * dashboard polls to detect a switch and refetch without a full reload.
 * Tradeoff: bumps on switch only, not on add/rename/delete — those refresh
 * via the dashboard mutation's own query invalidation (issue #306, Phase 2;
 * acceptable now that the claude-switch CLI is sunset).
 */
const getVersion = createRoute({
  method: 'get',
  path: '/version',
  tags: ['Accounts'],
  summary:
    'Monotonic counter — MAX(id) FROM account_switches; bumps on every switch',
  responses: {
    200: {
      content: {
        'application/json': { schema: z.object({ version: z.number() }) },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /usage-history — per-account time series read out of
 * `account_usage_snapshots` (issue #306, Phase 4) for the dashboard
 * UsageHistoryCard. `account_id` defaults to whichever account is currently
 * active; `from`/`to` are optional ISO bounds (omit both for the full series).
 */
const getUsageHistory = createRoute({
  method: 'get',
  path: '/usage-history',
  tags: ['Accounts'],
  summary: 'Time series of session/weekly usage % from account_usage_snapshots',
  request: {
    query: z.object({
      account_id: z.string().optional(),
      from: z.iso.datetime().optional(),
      to: z.iso.datetime().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: UsageHistoryResponseSchema },
      },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'No account specified and no active account',
    },
  },
})

/**
 * GET /timeline — account switches inside a `[from, to]` window plus the
 * account active at `from`, so the session-detail credential-timeline strip
 * (issue #306, Phase 4) can render the leading segment without a separate
 * lookup. Both bounds are optional (omit both for the full log).
 */
const getAccountTimeline = createRoute({
  method: 'get',
  path: '/timeline',
  tags: ['Accounts'],
  summary: 'Account-switch timeline inside a window (Phase 4 credential strip)',
  request: {
    query: z.object({
      from: z.iso.datetime().optional(),
      to: z.iso.datetime().optional(),
    }),
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: AccountTimelineResponseSchema },
      },
      description: 'OK',
    },
  },
})

/**
 * HTTP route group for the Claude Code account / login state. Reads
 * the on-disk OAuth credential file and surfaces the current identity
 * + account switcher to the dashboard sidebar.
 */
export function accountsRouter(
  db: SqliteAdapter,
  anthropic: AnthropicClient,
): OpenAPIHono {
  const app = new OpenAPIHono()
  // Account metadata now lives in SQLite (issue #306). The on-disk credential
  // artifacts (`active`, `account<id>.credentials.json`, the live creds file)
  // are still managed directly below — only the catalog moved.
  const catalog: AccountCatalog = createAccountCatalog(db)
  // Append-only switch log driving per-turn attribution (Phase 2). The
  // dashboard's `/version` poll uses MAX(id) here instead of the legacy mtime.
  const switchLog: AccountSwitchLog = createAccountSwitchLog(db)

  // Map a stored catalog row to the dashboard's ClaudeAccountSchema response
  // shape. `isActive` comes from the on-disk `active` pointer, not the row.
  const toClaudeAccount = (
    account: AccountRow,
    activeId: string | null,
  ): {
    id: string
    identifier: string
    username: string
    description: string
    lastUsed: string | null
    isActive: boolean
  } => ({
    id: account.id,
    identifier: account.identifier,
    username: account.username,
    description: account.description,
    lastUsed: account.last_used_at,
    isActive: account.id === activeId,
  })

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
    const activePath = join(directory, 'active')
    // The active pointer is still a file; the catalog is SQLite. `available`
    // means "there is at least one account to show" — the dashboard renders
    // its "not configured" empty state when false.
    const activeId = await exists(activePath)
      .then((ok) =>
        ok ? readFile(activePath).then((text) => text.trim()) : null,
      )
      .catch(() => null)

    const accounts = catalog
      .list()
      .map((account) => toClaudeAccount(account, activeId))

    return context.json(
      {
        accounts,
        active: activeId ?? null,
        available: accounts.length > 0,
      },
      200,
    )
  })

  app.openapi(switchAccount, async (context) => {
    const { id: targetId } = context.req.valid('param')

    if (!SAFE_ID.test(targetId)) {
      return context.json({ error: 'invalid account id' }, 400)
    }

    const directory = switchDir()
    const credsPath = claudeCredsPath()

    // Verify the target account exists in the catalog AND has stored
    // credentials. (Catalog rows can be metadata-only during a partial backfill
    // when the legacy per-slot file was missing.)
    const target = catalog.get(targetId)
    if (!target) {
      return context.json({ error: `account '${targetId}' not found` }, 404)
    }
    if (!target.credentials) {
      return context.json(
        { error: `credentials for account '${targetId}' not stored` },
        404,
      )
    }

    // Read the prior active account before the swap — needed both for the
    // outgoing-slot write below and for the switch-log row appended after.
    const activePath = join(directory, 'active')
    const previousActiveId = (await exists(activePath))
      ? (await readFile(activePath)).trim()
      : null

    try {
      // Step 1: Preserve the outgoing account's freshly-refreshed live creds by
      //   writing them back to its catalog row (OAuth tokens get refreshed by
      //   the CLI during use, so the live file is the most-current copy).
      // Step 2: Write the target's stored credentials to the live file (where
      //   the Claude CLI reads them).
      // Step 3: Update the active pointer file.
      //
      // NOTE: this is not atomic — a crash between steps 2 and 3 leaves the
      // live creds swapped but `active` pointing at the wrong account.
      // Acceptable for a dev tool but callers should not assume consistency
      // without checking both. Mode 0o600 on the live creds file matches the
      // historical contract of the per-slot files this replaces.
      if (previousActiveId && previousActiveId !== targetId) {
        if (await exists(credsPath)) {
          const liveCreds = await readFile(credsPath)
          catalog.setCredentials({
            id: previousActiveId,
            credentials: liveCreds,
          })
        }
      }

      await writeFile(credsPath, target.credentials)
      await chmodFile(credsPath, 0o600)
      await writeFile(activePath, targetId)
    } catch (error) {
      return context.json({ error: String(error) }, 500)
    }

    // Post-swap metadata: last-used touch + append a switch-log row. Both are
    // non-fatal — the credentials are already swapped, so a failure here is
    // just stale metadata, not a corrupted state.
    try {
      catalog.touchLastUsed(targetId)
      switchLog.appendSwitch({
        account_id: targetId,
        previous_account_id: previousActiveId,
      })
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

    if (!catalog.get(id))
      return context.json({ error: `account '${id}' not found` }, 404)

    try {
      catalog.updateMetadata({ id, identifier, username, description })
    } catch (error) {
      return context.json({ error: errorMessage(error) }, 500)
    }

    const updated = catalog.get(id)
    if (!updated)
      return context.json({ error: `account '${id}' not found` }, 404)

    const activePath = join(directory, 'active')
    const activeId = (await exists(activePath))
      ? (await readFile(activePath)).trim()
      : null

    return context.json(toClaudeAccount(updated, activeId), 200)
  })

  app.openapi(importAccount, (context) => {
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

    // Check id is not already taken in the catalog
    if (catalog.get(id)) {
      return context.json({ error: `account id '${id}' already exists` }, 400)
    }

    try {
      // Credentials are stored in the DB (issue #306) — no per-slot file.
      catalog.insert({
        id,
        identifier,
        username,
        description,
        credentials,
        last_used_at: null,
        created_at: nowIso(),
        deleted_at: null,
      })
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

    if (!catalog.get(id)) {
      return context.json({ error: `account '${id}' not found` }, 404)
    }

    try {
      // Soft-delete the catalog row (tombstone) — this also scrubs the stored
      // `credentials` column so the OAuth secret does not survive the delete,
      // while keeping the row resolvable for history (Phases 2–3).
      catalog.softDelete(id)

      // Clear active pointer if this account was active. (The live creds file
      // is intentionally left as-is — deleting the active account doesn't log
      // you out of the CLI mid-session.)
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
      const usageContext = await readActiveUsageContext()
      if (!usageContext) {
        // No usable token on disk — claude-switch not configured.
        return context.json(
          unavailableUsageResult({
            status: 'not_configured',
            notice: null,
            plan: null,
          }),
          200,
        )
      }
      // Result cache + snapshot-on-fresh-fetch live in the lib, and the seam
      // owns single-flight + rate cap + 429 backoff, so the capture loop shares
      // the exact same policy.
      const result = await resolveUsageLimits({
        db,
        anthropic,
        ...usageContext,
      })
      return context.json(result, 200)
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

  app.openapi(getVersion, (context) => {
    // `MAX(id) FROM account_switches` — monotonic, bumps once per switch.
    // Replaces the legacy mtime-of-accounts.json signal (issue #306, Phase 2).
    // Tradeoff: in-dashboard add/rename/delete don't bump this; they refresh
    // via the mutation's own query invalidation, which suffices now that the
    // claude-switch CLI is sunset and external catalog edits are rare.
    return context.json({ version: switchLog.latestVersion() }, 200)
  })

  app.openapi(getUsageHistory, async (context) => {
    const query = context.req.valid('query')
    // Default the account to whichever is currently active so the dashboard
    // chart "just works" without having to pass an id from the client.
    let accountId = query.account_id ?? null
    if (!accountId) {
      const activePath = join(switchDir(), 'active')
      accountId = (await exists(activePath))
        ? (await readFile(activePath)).trim() || null
        : null
    }
    if (!accountId) {
      return context.json(
        { error: 'no account specified and no active account on disk' },
        404,
      )
    }
    const points = loadUsageHistory({
      db,
      accountId,
      fromIso: query.from ?? null,
      toIso: query.to ?? null,
    })
    return context.json({ account_id: accountId, points }, 200)
  })

  app.openapi(getAccountTimeline, (context) => {
    const query = context.req.valid('query')
    const fromIso = query.from ?? null
    const toIso = query.to ?? null
    const rows = switchLog.switchesInWindow({ fromIso, toIso })
    // `active_at_from` lets the strip render its leading segment without a
    // separate round-trip; null means no switch happened before `from` (or
    // `from` was omitted entirely).
    const activeAtFrom = fromIso ? switchLog.accountAtTime(fromIso) : null
    return context.json(
      {
        active_at_from: activeAtFrom,
        transitions: rows.map((row) => ({
          switched_at: row.switched_at,
          account_id: row.account_id,
          previous_account_id: row.previous_account_id,
        })),
      },
      200,
    )
  })

  return app
}
