import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { ErrorSchema } from '@helios/core'

// Allow tests to redirect file I/O away from the real ~/.claude-switch
function switchDir(): string {
  return process.env.CLAUDE_SWITCH_DIR ?? join(homedir(), '.claude-switch')
}
function claudeCredsPath(): string {
  return (
    process.env.CLAUDE_CREDS_PATH ??
    join(homedir(), '.claude', '.credentials.json')
  )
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

const CLAUDE_AI_ACCOUNT_URL = 'https://claude.ai/api/account'

export function accountsRouter() {
  const app = new OpenAPIHono()

  app.openapi(getCurrentIdentity, async (c) => {
    const notVerified = { verified: false, email: null, name: null }
    try {
      const credsRaw = await fs
        .readFile(claudeCredsPath(), 'utf-8')
        .catch(() => null)
      if (!credsRaw) return c.json(notVerified, 200)

      const creds = JSON.parse(credsRaw) as {
        claudeAiOauth?: { accessToken?: string }
      }
      const token = creds?.claudeAiOauth?.accessToken
      if (!token) return c.json(notVerified, 200)

      const response = await fetch(CLAUDE_AI_ACCOUNT_URL, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      }).catch(() => null)

      if (!response?.ok) return c.json(notVerified, 200)

      const data = (await response.json().catch(() => null)) as Record<
        string,
        unknown
      > | null
      if (!data) return c.json(notVerified, 200)

      let email: string | null = null
      if (typeof data.email === 'string') email = data.email
      else if (typeof data.email_address === 'string')
        email = data.email_address

      let name: string | null = null
      if (typeof data.name === 'string') name = data.name
      else if (typeof data.full_name === 'string') name = data.full_name
      else if (typeof data.display_name === 'string') name = data.display_name

      return c.json({ verified: true, email, name }, 200)
    } catch {
      return c.json(notVerified, 200)
    }
  })

  app.openapi(getAccounts, async (c) => {
    const dir = switchDir()
    const [accountsRaw, activeId] = await Promise.all([
      fs.readFile(join(dir, 'accounts.json'), 'utf-8').catch(() => null),
      fs
        .readFile(join(dir, 'active'), 'utf-8')
        .then((s) => s.trim())
        .catch(() => null),
    ])
    if (accountsRaw === null) {
      return c.json({ accounts: [], active: null, available: false }, 200)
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
      return c.json(
        { accounts, active: activeId ?? null, available: true },
        200,
      )
    } catch {
      return c.json({ accounts: [], active: null, available: false }, 200)
    }
  })

  app.openapi(switchAccount, async (c) => {
    const { id: targetId } = c.req.valid('param')

    if (!SAFE_ID.test(targetId)) {
      return c.json({ error: 'invalid account id' }, 400)
    }

    const dir = switchDir()
    const credsPath = claudeCredsPath()

    // Verify the target account exists in the metadata map
    const accountsRaw = await fs
      .readFile(join(dir, 'accounts.json'), 'utf-8')
      .catch(() => '{}')
    const accountsMap: Record<string, AccountMeta> = JSON.parse(accountsRaw)
    if (!accountsMap[targetId]) {
      return c.json({ error: `account '${targetId}' not found` }, 404)
    }

    const targetCredsPath = join(dir, `account${targetId}.credentials.json`)
    try {
      await fs.access(targetCredsPath)
    } catch {
      return c.json(
        { error: `credentials file for account '${targetId}' not found` },
        404,
      )
    }

    try {
      const currentActiveId = await fs
        .readFile(join(dir, 'active'), 'utf-8')
        .then((s) => s.trim())
        .catch(() => null)

      // Step 1: Write live credentials back to the outgoing slot (preserves OAuth refreshes).
      // Step 2: Copy target credentials to the live location.
      // Step 3: Update the active pointer.
      // NOTE: this is not atomic — a crash between steps 2 and 3 leaves credentials
      // swapped but `active` pointing at the wrong account. Acceptable for a dev tool
      // but callers should not assume consistency without checking both files.
      if (currentActiveId && currentActiveId !== targetId) {
        const liveCreds = await fs
          .readFile(credsPath, 'utf-8')
          .catch(() => null)
        if (liveCreds) {
          await fs.writeFile(
            join(dir, `account${currentActiveId}.credentials.json`),
            liveCreds,
            { mode: 0o600 },
          )
        }
      }

      const targetCreds = await fs.readFile(targetCredsPath, 'utf-8')
      await fs.writeFile(credsPath, targetCreds, { mode: 0o600 })
      await fs.writeFile(join(dir, 'active'), targetId)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }

    // Update lastUsed independently — a failure here must not mask a successful switch.
    try {
      accountsMap[targetId].lastUsed = new Date().toISOString()
      await fs.writeFile(
        join(dir, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )
    } catch {
      // Non-fatal: metadata is stale but credentials were already swapped.
    }

    return c.json({ ok: true as const, switched_to: targetId }, 200)
  })

  app.openapi(patchAccount, async (c) => {
    const { id } = c.req.valid('param')
    if (!SAFE_ID.test(id)) return c.json({ error: 'invalid account id' }, 400)

    const { identifier, username, description } = c.req.valid('json')
    const dir = switchDir()

    const accountsRaw = await fs
      .readFile(join(dir, 'accounts.json'), 'utf-8')
      .catch(() => null)
    if (accountsRaw === null)
      return c.json({ error: `account '${id}' not found` }, 404)

    let accountsMap: Record<string, AccountMeta>
    try {
      accountsMap = JSON.parse(accountsRaw)
    } catch {
      return c.json({ error: `account '${id}' not found` }, 404)
    }
    if (!accountsMap[id])
      return c.json({ error: `account '${id}' not found` }, 404)

    accountsMap[id] = { ...accountsMap[id], identifier, username, description }

    try {
      await fs.writeFile(
        join(dir, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : String(error) },
        500,
      )
    }

    const activeId = await fs
      .readFile(join(dir, 'active'), 'utf-8')
      .then((s) => s.trim())
      .catch(() => null)

    return c.json(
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

  app.openapi(importAccount, async (c) => {
    const body = c.req.valid('json')
    const { id, identifier, username, description, credentials } = body

    if (!SAFE_ID.test(id)) {
      return c.json({ error: 'invalid account id' }, 400)
    }

    // Validate credentials is parseable JSON
    try {
      JSON.parse(credentials)
    } catch {
      return c.json({ error: 'credentials must be valid JSON' }, 400)
    }

    const dir = switchDir()

    // Ensure accounts dir exists
    try {
      await fs.mkdir(dir, { recursive: true })
    } catch {
      // directory already exists
    }

    // Check id is not already taken
    const accountsRaw = await fs
      .readFile(join(dir, 'accounts.json'), 'utf-8')
      .catch(() => '{}')
    let accountsMap: Record<string, AccountMeta>
    try {
      accountsMap = JSON.parse(accountsRaw)
    } catch {
      accountsMap = {}
    }
    if (accountsMap[id]) {
      return c.json({ error: `account id '${id}' already exists` }, 400)
    }

    try {
      await fs.writeFile(
        join(dir, `account${id}.credentials.json`),
        credentials,
        { mode: 0o600 },
      )
      accountsMap[id] = {
        identifier,
        username,
        description,
        lastUsed: null,
      }
      await fs.writeFile(
        join(dir, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : String(error) },
        500,
      )
    }

    return c.json({ ok: true as const, id }, 200)
  })

  app.openapi(deleteAccount, async (c) => {
    const { id } = c.req.valid('param')

    if (!SAFE_ID.test(id)) {
      return c.json({ error: 'invalid account id' }, 400)
    }

    const dir = switchDir()

    const accountsRaw = await fs
      .readFile(join(dir, 'accounts.json'), 'utf-8')
      .catch(() => null)
    if (accountsRaw === null) {
      return c.json({ error: `account '${id}' not found` }, 404)
    }

    let accountsMap: Record<string, AccountMeta>
    try {
      accountsMap = JSON.parse(accountsRaw)
    } catch {
      return c.json({ error: `account '${id}' not found` }, 404)
    }

    if (!accountsMap[id]) {
      return c.json({ error: `account '${id}' not found` }, 404)
    }

    try {
      delete accountsMap[id]
      await fs.writeFile(
        join(dir, 'accounts.json'),
        JSON.stringify(accountsMap, null, 2),
      )

      // Delete credentials file (non-fatal if missing)
      await fs
        .unlink(join(dir, `account${id}.credentials.json`))
        .catch(() => {})

      // Clear active pointer if this account was active
      const activeId = await fs
        .readFile(join(dir, 'active'), 'utf-8')
        .then((content) => content.trim())
        .catch(() => null)
      if (activeId === id) {
        await fs.unlink(join(dir, 'active')).catch(() => {})
      }
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : String(error) },
        500,
      )
    }

    return c.json({ ok: true as const }, 200)
  })

  return app
}

// Exported for unit tests
export const _internals = { switchDir, claudeCredsPath, SAFE_ID }
