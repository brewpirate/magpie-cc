import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { ErrorSchema, OkSchema } from '../lib/openapi_schemas'

const MAX_BACKUPS = 10

function settingsPath(): string {
  return (
    process.env.CLAUDE_SETTINGS_PATH ??
    join(homedir(), '.claude', 'settings.json')
  )
}

function backupDir(): string {
  return join(dirname(settingsPath()), 'settings_backups')
}

function saveBackup(currentPath: string): void {
  if (!existsSync(currentPath)) return
  const dir = backupDir()
  mkdirSync(dir, { recursive: true })
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  copyFileSync(currentPath, join(dir, `settings.${ts}.json`))
  pruneBackups(dir)
}

function pruneBackups(dir: string): void {
  try {
    const files = readdirSync(dir)
      .filter((f) => f.startsWith('settings.') && f.endsWith('.json'))
      .map((f) => ({ name: f, mtime: statSync(join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
    for (const f of files.slice(MAX_BACKUPS)) {
      try {
        unlinkSync(join(dir, f.name))
      } catch {}
    }
  } catch {}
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

export function ccSettingsRouter() {
  const app = new OpenAPIHono()

  app.openapi(getSettings, (c) => {
    const p = settingsPath()
    if (!existsSync(p)) return c.json({ settings: {} }, 200)
    try {
      const raw = readFileSync(p, 'utf-8')
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return c.json({ settings: parsed }, 200)
    } catch {
      // Return a flag instead of silently masking corruption — UI can warn the user.
      return c.json({ settings: {}, parseError: true }, 200)
    }
  })

  app.openapi(putSettings, (c) => {
    const body = c.req.valid('json')
    const p = settingsPath()
    try {
      mkdirSync(dirname(p), { recursive: true })
      saveBackup(p)
      writeFileSync(p, `${JSON.stringify(body, null, 2)}\n`, 'utf-8')
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  app.openapi(listBackups, (c) => {
    const dir = backupDir()
    if (!existsSync(dir)) return c.json({ backups: [] }, 200)
    try {
      const backups = readdirSync(dir)
        .filter((f) => f.startsWith('settings.') && f.endsWith('.json'))
        .map((f) => {
          const stat = statSync(join(dir, f))
          // filename format: settings.2026-01-02T12-34-56-789Z.json
          const ts = f
            .replace(/^settings\./, '')
            .replace(/\.json$/, '')
            .replace(/-(\d{3})Z$/, '.$1Z')
            .replace(/T(\d{2})-(\d{2})-(\d{2})/, 'T$1:$2:$3')
          return { filename: f, ts, size_bytes: stat.size }
        })
        .sort((a, b) => b.ts.localeCompare(a.ts))
      return c.json({ backups }, 200)
    } catch {
      return c.json({ backups: [] }, 200)
    }
  })

  app.openapi(restoreBackup, (c) => {
    const { filename } = c.req.valid('param')
    const dir = backupDir()
    const src = join(dir, filename)
    if (!safeFilename(filename))
      return c.json({ error: 'invalid filename' }, 404)
    if (!existsSync(src)) return c.json({ error: 'backup not found' }, 404)
    // Reject corrupted backups before overwriting current settings.
    try {
      JSON.parse(readFileSync(src, 'utf-8'))
    } catch {
      return c.json({ error: 'backup file contains invalid JSON' }, 500)
    }
    const p = settingsPath()
    try {
      mkdirSync(dirname(p), { recursive: true })
      saveBackup(p)
      copyFileSync(src, p)
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  app.openapi(deleteBackup, (c) => {
    const { filename } = c.req.valid('param')
    const dir = backupDir()
    const target = join(dir, filename)
    if (!safeFilename(filename))
      return c.json({ error: 'invalid filename' }, 404)
    if (!existsSync(target)) return c.json({ error: 'backup not found' }, 404)
    try {
      unlinkSync(target)
      return c.json({ ok: true as const }, 200)
    } catch (e) {
      return c.json({ error: String(e) }, 500)
    }
  })

  return app
}

export const _internals = { pruneBackups }
