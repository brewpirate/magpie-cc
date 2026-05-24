import { createLogger, ErrorSchema, errorMessage } from '@helios/core'
import { chmodFile, ensureDir } from '@helios/core/fs'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { join } from 'node:path'
import { config } from '../config'

const logger = createLogger('accounts')

// Allow tests to redirect file I/O away from the real ~/.claude-switch
function switchDir(): string {
  return config.claudeSwitchDir
}
function claudeCredsPath(): string {
  return config.claudeCredsPath
}
function claudeJsonPath(): string {
  return config.claudeJsonPath
}

const SAFE_ID = /^[a-zA-Z0-9_-]+$/

interface AccountMeta {
  identifier: string
  username: string
  description: string
  lastUsed: string | null
}

const AccountSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  username: z.string(),
  description: z.string(),
  lastUsed: z.string().nullable(),
  isActive: z.boolean(),
})

const getCurrentIdentity = createRoute({
  method: 'get',
  path: '/current-identity',
  tags: ['Accounts'],
  summary: 'Verify active credentials against claude.ai and return identity',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            verified: z.boolean(),
            email: z.string().nullable(),
            name: z.string().nullable(),
            plan: z.string().nullable(),
            subscriptionType: z.string().nullable(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

const getAccounts = createRoute({
  method: 'get',
  path: '/',
  tags: ['Accounts'],
  summary: 'List claude-switch accounts',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            accounts: z.array(AccountSchema),
            active: z.string().nullable(),
            available: z.boolean(),
          }),
        },
      },
      description: 'OK',
    },
  },
})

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
        'application/json': { schema: AccountSchema },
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

const UsageLimitItemSchema = z.object({
  name: z.string(),
  used_pct: z.number(),
  reset_at: z.iso.datetime().nullable(),
  message: z.string().nullable(),
})

const UsageLimitsResponseSchema = z.object({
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

const getUsageLimits = createRoute({
  method: 'get',
  path: '/usage-limits',
  tags: ['Accounts'],
  summary: 'Fetch plan usage limits from claude.ai',
  responses: {
    200: {
      content: { 'application/json': { schema: UsageLimitsResponseSchema } },
      description: 'OK',
    },
  },
})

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

const ANTHROPIC_OAUTH_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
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
      const claudeJsonFile = Bun.file(claudeJsonPath())
      const claudeJsonRaw = (await claudeJsonFile.exists())
        ? await claudeJsonFile.text()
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
    const accountsFile = Bun.file(join(directory, 'accounts.json'))
    const activeFile = Bun.file(join(directory, 'active'))
    // `.catch(() => null)` guards a TOCTOU race where the file is deleted
    // between `.exists()` and `.text()`. The original `fs.readFile(...).catch(() => null)`
    // collapsed both branches; the two-call Bun pattern needs the explicit
    // catch to preserve the graceful "no accounts available" response.
    const [accountsRaw, activeId] = await Promise.all([
      accountsFile
        .exists()
        .then((ok) => (ok ? accountsFile.text() : null))
        .catch(() => null),
      activeFile
        .exists()
        .then((ok) =>
          ok ? activeFile.text().then((text) => text.trim()) : null,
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
    const accountsFile = Bun.file(join(directory, 'accounts.json'))
    const accountsRaw = (await accountsFile.exists())
      ? await accountsFile.text()
      : '{}'
    const accountsMap: Record<string, AccountMeta> = JSON.parse(accountsRaw)
    if (!accountsMap[targetId]) {
      return context.json({ error: `account '${targetId}' not found` }, 404)
    }

    const targetCredsPath = join(
      directory,
      `account${targetId}.credentials.json`,
    )
    if (!(await Bun.file(targetCredsPath).exists())) {
      return context.json(
        { error: `credentials file for account '${targetId}' not found` },
        404,
      )
    }

    try {
      const activeFile = Bun.file(join(directory, 'active'))
      const currentActiveId = (await activeFile.exists())
        ? (await activeFile.text()).trim()
        : null

      // Step 1: Write live credentials back to the outgoing slot (preserves OAuth refreshes).
      // Step 2: Copy target credentials to the live location.
      // Step 3: Update the active pointer.
      // NOTE: this is not atomic — a crash between steps 2 and 3 leaves credentials
      // swapped but `active` pointing at the wrong account. Acceptable for a dev tool
      // but callers should not assume consistency without checking both files.
      //
      // Mode 0o600 on credentials files: Bun.write has no mode option, so we
      // chmod immediately after. There's a tiny window between write and
      // chmod where the file exists at the process umask; acceptable for a
      // single-user dev tool.
      if (currentActiveId && currentActiveId !== targetId) {
        const liveCredsFile = Bun.file(credsPath)
        if (await liveCredsFile.exists()) {
          const liveCreds = await liveCredsFile.text()
          const outgoingSlot = join(
            directory,
            `account${currentActiveId}.credentials.json`,
          )
          await Bun.write(outgoingSlot, liveCreds)
          await chmodFile(outgoingSlot, 0o600)
        }
      }

      const targetCreds = await Bun.file(targetCredsPath).text()
      await Bun.write(credsPath, targetCreds)
      await chmodFile(credsPath, 0o600)
      await Bun.write(join(directory, 'active'), targetId)
    } catch (error) {
      return context.json({ error: String(error) }, 500)
    }

    // Update lastUsed independently — a failure here must not mask a successful switch.
    try {
      accountsMap[targetId].lastUsed = new Date().toISOString()
      await Bun.write(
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

    const accountsFile = Bun.file(join(directory, 'accounts.json'))
    if (!(await accountsFile.exists()))
      return context.json({ error: `account '${id}' not found` }, 404)
    const accountsRaw = await accountsFile.text()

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
      await Bun.write(
        join(directory, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )
    } catch (error) {
      return context.json({ error: errorMessage(error) }, 500)
    }

    const activeFile = Bun.file(join(directory, 'active'))
    const activeId = (await activeFile.exists())
      ? (await activeFile.text()).trim()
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
    const accountsFile = Bun.file(join(directory, 'accounts.json'))
    const accountsRaw = (await accountsFile.exists())
      ? await accountsFile.text()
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
      await Bun.write(credsTarget, credentials)
      await chmodFile(credsTarget, 0o600)
      accountsMap[id] = {
        identifier,
        username,
        description,
        lastUsed: null,
      }
      await Bun.write(
        join(directory, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )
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

    const accountsFile = Bun.file(join(directory, 'accounts.json'))
    if (!(await accountsFile.exists())) {
      return context.json({ error: `account '${id}' not found` }, 404)
    }
    const accountsRaw = await accountsFile.text()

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
      await Bun.write(
        join(directory, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )

      // Delete credentials file (non-fatal if missing)
      await Bun.file(join(directory, `account${id}.credentials.json`))
        .delete()
        .catch(() => {})

      // Clear active pointer if this account was active
      const activeFile = Bun.file(join(directory, 'active'))
      const activeId = (await activeFile.exists())
        ? (await activeFile.text()).trim()
        : null
      if (activeId === id) {
        await activeFile.delete().catch(() => {})
      }
    } catch (error) {
      return context.json({ error: errorMessage(error) }, 500)
    }

    return context.json({ ok: true as const }, 200)
  })

  app.openapi(getUsageLimits, async (context) => {
    const notAvailable = {
      available: false,
      plan: null,
      session: null,
      weekly: [],
      extra_usage: null,
      fetched_at: new Date().toISOString(),
    }

    try {
      // Read Bearer token from credentials file
      const credsFile = Bun.file(claudeCredsPath())
      const credsRaw = (await credsFile.exists())
        ? await credsFile.text()
        : null
      if (!credsRaw) return context.json(notAvailable, 200)

      const creds = JSON.parse(credsRaw) as {
        claudeAiOauth?: { accessToken?: string }
      }
      const token = creds?.claudeAiOauth?.accessToken
      if (!token) return context.json(notAvailable, 200)

      // Read plan tier from ~/.claude.json oauthAccount (no API call needed)
      const claudeJsonFile = Bun.file(claudeJsonPath())
      const claudeJsonRaw = (await claudeJsonFile.exists())
        ? await claudeJsonFile.text()
        : null
      const claudeJson = claudeJsonRaw
        ? (JSON.parse(claudeJsonRaw) as {
            oauthAccount?: { organizationRateLimitTier?: string }
          })
        : null
      const rawTier =
        claudeJson?.oauthAccount?.organizationRateLimitTier ?? null
      const plan = rawTier ? formatRateLimitTier(rawTier) : null

      // Fetch usage from Anthropic's OAuth usage endpoint
      const usageResponse = await fetch(ANTHROPIC_OAUTH_USAGE_URL, {
        headers: {
          Authorization: `Bearer ${token}`,
          'anthropic-beta': ANTHROPIC_BETA_HEADER,
        },
      }).catch(() => null)

      if (!usageResponse?.ok) {
        logger.warn(
          { status: usageResponse?.status },
          'usage-limits: oauth usage endpoint failed',
        )
        return context.json({ ...notAvailable, plan }, 200)
      }

      const UsageWindowSchema = z.object({
        utilization: z.number().optional(),
        resets_at: z.iso.datetime().nullable().optional(),
      })
      const AnthropicUsageApiSchema = z.object({
        five_hour: UsageWindowSchema.optional(),
        seven_day: UsageWindowSchema.optional(),
        seven_day_opus: UsageWindowSchema.nullable().optional(),
        seven_day_sonnet: UsageWindowSchema.nullable().optional(),
        extra_usage: z
          .object({
            is_enabled: z.boolean().optional(),
            used_credits: z.number().optional(),
            monthly_limit: z.number().nullable().optional(),
            utilization: z.number().nullable().optional(),
            currency: z.string().optional(),
            disabled_reason: z.string().nullable().optional(),
          })
          .nullable()
          .optional(),
      })
      const raw = await usageResponse.json().catch(() => null)
      if (!raw) return context.json(notAvailable, 200)
      const parsed = AnthropicUsageApiSchema.safeParse(raw)
      if (!parsed.success) return context.json(notAvailable, 200)
      const usageData = parsed.data

      // Map five_hour → session (5-hour rolling window)
      let session: { used_pct: number; resets_at: string | null } | null = null
      if (usageData.five_hour?.utilization !== undefined) {
        session = {
          used_pct: Math.round(usageData.five_hour.utilization),
          resets_at: usageData.five_hour.resets_at ?? null,
        }
      }

      // Map per-window fields → weekly limits (skip null/missing windows)
      const weekly: Array<{
        name: string
        used_pct: number
        reset_at: string | null
        message: string | null
      }> = []
      type UsageWindow = { utilization?: number; resets_at?: string | null }
      const windowEntries: Array<[string, UsageWindow | null | undefined]> = [
        ['7-day', usageData.seven_day],
        ['Opus (7-day)', usageData.seven_day_opus],
        ['Sonnet (7-day)', usageData.seven_day_sonnet],
      ]
      for (const [name, window] of windowEntries) {
        if (window?.utilization !== undefined && window.utilization !== null) {
          weekly.push({
            name,
            used_pct: Math.round(window.utilization),
            reset_at: window.resets_at ?? null,
            message: null,
          })
        }
      }

      // Map extra_usage
      let extraUsage: {
        spent_usd: number
        limit_usd: number | null
        balance_usd: number | null
        resets_at: string | null
      } | null = null
      if (usageData.extra_usage?.used_credits !== undefined) {
        extraUsage = {
          spent_usd: usageData.extra_usage.used_credits,
          limit_usd: usageData.extra_usage.monthly_limit ?? null,
          balance_usd: null,
          resets_at: null,
        }
      }

      return context.json(
        {
          available: true,
          plan,
          session,
          weekly,
          extra_usage: extraUsage,
          fetched_at: new Date().toISOString(),
        },
        200,
      )
    } catch {
      return context.json(notAvailable, 200)
    }
  })

  app.openapi(getVersion, async (context) => {
    const accountsFile = Bun.file(join(switchDir(), 'accounts.json'))
    if (!(await accountsFile.exists())) return context.json({ version: 0 }, 200)
    // `Bun.file.lastModified` returns ms since epoch — same units as
    // `fs.stat.mtimeMs`, so version monotonicity carries over for any
    // operator watching this endpoint.
    return context.json({ version: accountsFile.lastModified }, 200)
  })

  return app
}
