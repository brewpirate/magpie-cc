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

/**
 * Upper bound on retained settings snapshots; {@link pruneBackups} deletes the
 * oldest beyond this so a frequently-edited config doesn't fill the directory.
 */
const MAX_BACKUPS = 10

/**
 * Indirection over `config.claudeSettingsPath` so tests can point the
 * read/write routes at a temp file instead of the real `~/.claude/settings.json`.
 */
function settingsPath(): string {
  return config.claudeSettingsPath
}

/**
 * Backups live alongside the settings file in a sibling `settings_backups`
 * directory. Derived from {@link settingsPath} so test redirection of the
 * settings location carries the backups along with it.
 */
function backupDir(): string {
  return join(dirname(settingsPath()), 'settings_backups')
}

/**
 * Snapshots the current settings file into the backups directory under a
 * timestamped name before it is overwritten or restored over. No-op when the
 * source file doesn't exist yet (first write). Prunes afterward so the
 * directory stays bounded.
 */
async function saveBackup(currentPath: string): Promise<void> {
  if (!(await exists(currentPath))) return
  const directory = backupDir()
  await ensureDir(directory)
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  await copyFile(currentPath, join(directory, `settings.${timestamp}.json`))
  await pruneBackups(directory)
}

/**
 * Caps the backups directory at {@link MAX_BACKUPS} entries by deleting the
 * oldest snapshots (by mtime). Runs after every save so the directory can't
 * grow without bound. Swallows errors — a missing/unreadable directory just
 * means there's nothing to prune, not a failure worth surfacing.
 */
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

/**
 * Guards the restore/delete routes against path traversal: a request-supplied
 * filename is only acted on if it matches the exact `settings.<ts>.json`
 * backup shape and contains no path separator, so a crafted `filename` can't
 * escape the backups directory.
 */
function safeFilename(filename: string): boolean {
  return (
    /^settings\.[0-9A-Z-]+\.json$/.test(filename) && !filename.includes('/')
  )
}

// ---- Schemas ----

const ClaudeSettingsSchema = z.record(z.string(), z.unknown())

/**
 * Response for {@link getSettings}. `parseError` is optional and only set when
 * the file exists but failed to parse — its presence lets the UI distinguish
 * "no settings yet" (empty object, no flag) from "settings are corrupt".
 */
const GetSettingsResponse = z.object({
  settings: ClaudeSettingsSchema,
  parseError: z.boolean().optional(),
})

/**
 * One row in the backup-list response: the on-disk filename, its timestamp
 * recovered from that filename, and the file size for the UI to display.
 */
const BackupEntry = z.object({
  filename: z.string(),
  timestamp: z.iso.datetime(),
  size_bytes: z.number(),
})
/**
 * Wrapper response for {@link listBackups} — the backups array under a key so
 * the shape can grow (pagination, etc.) without breaking clients.
 */
const ListBackupsResponse = z.object({ backups: z.array(BackupEntry) })

// ---- Routes ----

/**
 * GET / — returns the parsed contents of `~/.claude/settings.json` for the
 * Config page editor. Returns an empty object when the file is absent, and
 * sets `parseError: true` (rather than failing) when the file is present but
 * unparseable, so the UI can warn instead of silently masking corruption.
 */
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

/**
 * PUT / — replaces the entire `~/.claude/settings.json` with the posted JSON
 * object. Backs up the current file before writing (see {@link saveBackup}) so
 * a bad edit from the Config page can always be rolled back.
 */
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

/**
 * GET /backups — lists the timestamped settings snapshots on disk (filename,
 * parsed timestamp, byte size) so the Config page can show a restore history.
 */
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

/**
 * Shared path param for the restore/delete backup routes — both address a
 * single backup by its on-disk filename.
 */
const BackupFilenameParam = z.object({ filename: z.string() })

/**
 * POST /backups/{filename}/restore — overwrites the live settings file with a
 * named backup. Snapshots the current file first (so the restore is itself
 * reversible) and refuses to proceed if the chosen backup contains invalid
 * JSON, so a corrupt snapshot can't clobber working settings.
 */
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

/**
 * DELETE /backups/{filename} — permanently removes a single settings backup
 * from the backups directory. Used by the Config page's backup list when the
 * operator prunes an old snapshot by hand. Unlike a restore, this never
 * touches the live settings file.
 */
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
      const backups: {
        filename: string
        timestamp: string
        size_bytes: number
      }[] = []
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
          timestamp,
          size_bytes: await fileSize(fullPath),
        })
      }
      backups.sort((first, second) =>
        second.timestamp.localeCompare(first.timestamp),
      )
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
