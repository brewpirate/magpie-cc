import { ErrorSchema, OkSchema } from '@helios/core'
import {
  copyFile,
  ensureDir,
  exists,
  fileSize,
  globFiles,
  lastModifiedMs,
  readFile,
  unlink,
  writeFile,
} from '@helios/core/fs'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { dirname, join } from 'node:path'
import { config } from '../config'

const MAX_BACKUPS = 10

function settingsPath(): string {
  return config.claudeSettingsPath
}

function backupDir(): string {
  return join(dirname(settingsPath()), 'settings_backups')
}

async function saveBackup(currentPath: string): Promise<void> {
  if (!(await exists(currentPath))) return
  const dir = backupDir()
  await ensureDir(dir)
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  await copyFile(currentPath, join(dir, `settings.${ts}.json`))
  await pruneBackups(dir)
}

async function pruneBackups(dir: string): Promise<void> {
  try {
    const entries: { name: string; mtime: number }[] = []
    for await (const name of globFiles(dir, 'settings.*.json')) {
      entries.push({ name, mtime: await lastModifiedMs(join(dir, name)) })
    }
    entries.sort((a, b) => b.mtime - a.mtime)
    for (const entry of entries.slice(MAX_BACKUPS)) {
      await unlink(join(dir, entry.name)).catch(() => {
        // Missing file — already gone, fine.
      })
    }
  } catch {
    // Backup dir doesn't exist or is unreadable — nothing to prune.
  }
}

function safeFilename(filename: string): boolean {
  return (
    /^settings\.[0-9A-Z-]+\.json$/.test(filename) && !filename.includes('/')
  )
}

// ---- Schemas ----

const ClaudeSettingsSchema = z.record(z.string(), z.unknown())

const GetSettingsResponse = z.object({
  settings: ClaudeSettingsSchema,
  parseError: z.boolean().optional(),
})

const BackupEntry = z.object({
  filename: z.string(),
  ts: z.string(),
  size_bytes: z.number(),
})
const ListBackupsResponse = z.object({ backups: z.array(BackupEntry) })

// ---- Routes ----

const getSettings = createRoute({
  method: 'get',
  path: '/',
  tags: ['ClaudeSettings'],
  summary: 'Read ~/.claude/settings.json',
  responses: {
    200: {
      content: { 'application/json': { schema: GetSettingsResponse } },
      description: 'OK',
    },
  },
})

const putSettings = createRoute({
  method: 'put',
  path: '/',
  tags: ['ClaudeSettings'],
  summary: 'Write ~/.claude/settings.json (auto-backups current)',
  request: {
    body: {
      content: { 'application/json': { schema: ClaudeSettingsSchema } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Write failed',
    },
  },
})

const listBackups = createRoute({
  method: 'get',
  path: '/backups',
  tags: ['ClaudeSettings'],
  summary: 'List settings backups',
  responses: {
    200: {
      content: { 'application/json': { schema: ListBackupsResponse } },
      description: 'OK',
    },
  },
})

const BackupFilenameParam = z.object({ filename: z.string() })

const restoreBackup = createRoute({
  method: 'post',
  path: '/backups/{filename}/restore',
  tags: ['ClaudeSettings'],
  summary: 'Restore a backup',
  request: { params: BackupFilenameParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Backup not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Restore failed',
    },
  },
})

const deleteBackup = createRoute({
  method: 'delete',
  path: '/backups/{filename}',
  tags: ['ClaudeSettings'],
  summary: 'Delete a backup',
  request: { params: BackupFilenameParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Backup not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Delete failed',
    },
  },
})

// ---- Router ----

export function ccSettingsRouter(): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getSettings, async (c) => {
    const p = settingsPath()
    if (!(await exists(p))) return c.json({ settings: {} }, 200)
    try {
      const raw = await readFile(p)
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return c.json({ settings: parsed }, 200)
    } catch {
      // Return a flag instead of silently masking corruption — UI can warn the user.
      return c.json({ settings: {}, parseError: true }, 200)
    }
  })

  app.openapi(putSettings, async (c) => {
    const body = c.req.valid('json')
    const p = settingsPath()
    try {
      await ensureDir(dirname(p))
      await saveBackup(p)
      await writeFile(p, `${JSON.stringify(body, null, 2)}\n`)
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  app.openapi(listBackups, async (c) => {
    const dir = backupDir()
    if (!(await exists(dir))) return c.json({ backups: [] }, 200)
    try {
      const backups: { filename: string; ts: string; size_bytes: number }[] = []
      for await (const filename of globFiles(dir, 'settings.*.json')) {
        const fullPath = join(dir, filename)
        // filename format: settings.2026-01-02T12-34-56-789Z.json
        const ts = filename
          .replace(/^settings\./, '')
          .replace(/\.json$/, '')
          .replace(/-(\d{3})Z$/, '.$1Z')
          .replace(/T(\d{2})-(\d{2})-(\d{2})/, 'T$1:$2:$3')
        backups.push({
          filename,
          ts,
          size_bytes: await fileSize(fullPath),
        })
      }
      backups.sort((a, b) => b.ts.localeCompare(a.ts))
      return c.json({ backups }, 200)
    } catch {
      return c.json({ backups: [] }, 200)
    }
  })

  app.openapi(restoreBackup, async (c) => {
    const { filename } = c.req.valid('param')
    const dir = backupDir()
    const src = join(dir, filename)
    if (!safeFilename(filename))
      return c.json({ error: 'invalid filename' }, 404)
    if (!(await exists(src))) return c.json({ error: 'backup not found' }, 404)
    // Reject corrupted backups before overwriting current settings.
    try {
      JSON.parse(await readFile(src))
    } catch {
      return c.json({ error: 'backup file contains invalid JSON' }, 500)
    }
    const p = settingsPath()
    try {
      await ensureDir(dirname(p))
      await saveBackup(p)
      await copyFile(src, p)
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  app.openapi(deleteBackup, async (c) => {
    const { filename } = c.req.valid('param')
    const dir = backupDir()
    const target = join(dir, filename)
    if (!safeFilename(filename))
      return c.json({ error: 'invalid filename' }, 404)
    if (!(await exists(target)))
      return c.json({ error: 'backup not found' }, 404)
    try {
      await unlink(target)
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  return app
}

export const _internals: { pruneBackups: typeof pruneBackups } = {
  pruneBackups,
}
