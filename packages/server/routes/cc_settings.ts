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
  const directory = backupDir()
  await ensureDir(directory)
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  await copyFile(currentPath, join(directory, `settings.${timestamp}.json`))
  await pruneBackups(directory)
}

async function pruneBackups(directory: string): Promise<void> {
  try {
    const entries: { name: string; mtime: number }[] = []
    for await (const name of globFiles(directory, 'settings.*.json')) {
      entries.push({ name, mtime: await lastModifiedMs(join(directory, name)) })
    }
    entries.sort((first, second) => second.mtime - first.mtime)
    for (const entry of entries.slice(MAX_BACKUPS)) {
      await unlink(join(directory, entry.name)).catch(() => {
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

/**
 * HTTP route group for `/api/cc-settings` — reads and writes
 * `~/.claude/settings.json` directly (no DB), with timestamped backups
 * pruned to {@link MAX_BACKUPS}. Powers the Config page's Claude Code
 * settings editor.
 */
export function ccSettingsRouter(): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(getSettings, async (context) => {
    const path = settingsPath()
    if (!(await exists(path))) return context.json({ settings: {} }, 200)
    try {
      const raw = await readFile(path)
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return context.json({ settings: parsed }, 200)
    } catch {
      // Return a flag instead of silently masking corruption — UI can warn the user.
      return context.json({ settings: {}, parseError: true }, 200)
    }
  })

  app.openapi(putSettings, async (context) => {
    const body = context.req.valid('json')
    const path = settingsPath()
    try {
      await ensureDir(dirname(path))
      await saveBackup(path)
      await writeFile(path, `${JSON.stringify(body, null, 2)}\n`)
      return context.json({ ok: true as const }, 200)
    } catch (error) {
      return context.json({ error: String(error) }, 500)
    }
  })

  app.openapi(listBackups, async (context) => {
    const directory = backupDir()
    if (!(await exists(directory))) return context.json({ backups: [] }, 200)
    try {
      const backups: { filename: string; ts: string; size_bytes: number }[] = []
      for await (const filename of globFiles(directory, 'settings.*.json')) {
        const fullPath = join(directory, filename)
        // filename format: settings.2026-01-02T12-34-56-789Z.json
        const timestamp = filename
          .replace(/^settings\./, '')
          .replace(/\.json$/, '')
          .replace(/-(\d{3})Z$/, '.$1Z')
          .replace(/T(\d{2})-(\d{2})-(\d{2})/, 'T$1:$2:$3')
        backups.push({
          filename,
          ts: timestamp,
          size_bytes: await fileSize(fullPath),
        })
      }
      backups.sort((first, second) => second.ts.localeCompare(first.ts))
      return context.json({ backups }, 200)
    } catch {
      return context.json({ backups: [] }, 200)
    }
  })

  app.openapi(restoreBackup, async (context) => {
    const { filename } = context.req.valid('param')
    const directory = backupDir()
    const source = join(directory, filename)
    if (!safeFilename(filename))
      return context.json({ error: 'invalid filename' }, 404)
    if (!(await exists(source)))
      return context.json({ error: 'backup not found' }, 404)
    // Reject corrupted backups before overwriting current settings.
    try {
      JSON.parse(await readFile(source))
    } catch {
      return context.json({ error: 'backup file contains invalid JSON' }, 500)
    }
    const path = settingsPath()
    try {
      await ensureDir(dirname(path))
      await saveBackup(path)
      await copyFile(source, path)
      return context.json({ ok: true as const }, 200)
    } catch (error) {
      return context.json({ error: String(error) }, 500)
    }
  })

  app.openapi(deleteBackup, async (context) => {
    const { filename } = context.req.valid('param')
    const directory = backupDir()
    const target = join(directory, filename)
    if (!safeFilename(filename))
      return context.json({ error: 'invalid filename' }, 404)
    if (!(await exists(target)))
      return context.json({ error: 'backup not found' }, 404)
    try {
      await unlink(target)
      return context.json({ ok: true as const }, 200)
    } catch (error) {
      return context.json({ error: String(error) }, 500)
    }
  })

  return app
}

/**
 * Test-only re-export of file-local helpers. Lets unit tests assert on
 * `pruneBackups` without making it part of the module's public API
 * surface. The `_` prefix marks it as not-for-production-consumer use.
 */
export const _internals: { pruneBackups: typeof pruneBackups } = {
  pruneBackups,
}
