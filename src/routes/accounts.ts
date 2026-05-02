import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { promises as fs } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { ErrorSchema } from '../lib/openapi_schemas'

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

export function accountsRouter() {
  const app = new OpenAPIHono()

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

  return app
}

// Exported for unit tests
export const _internals = { switchDir, claudeCredsPath, SAFE_ID }
