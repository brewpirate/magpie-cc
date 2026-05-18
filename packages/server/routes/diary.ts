/**
 * Diary — user-authored markdown notes at ~/.claude/diary/YYYY-MM-DD.md
 *
 * Filesystem-first: the markdown files on disk are canonical. The dashboard
 * is a renderer + capture surface, not the owner. No DB tables. No indexing.
 * Search is grep. Cross-links are computed on demand against `sessions`.
 *
 * Slice 1: list/read/append/open-in-editor.
 * Slice 2: GET /entries/:date returns parsed `## HH:MM` blocks with
 *   tier-ranked session matches per block (active-during, adjacent ±5min,
 *   same-day fallback). See lib/diary_links.ts for the matching algorithm.
 */

import type { Database } from 'bun:sqlite'
import { type ChildProcess, spawn } from 'node:child_process'
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, sep as pathSep, resolve } from 'node:path'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { resolveEntry } from '../lib/diary_links'
import { ErrorSchema } from '@helios/core'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Where diary files live. Reads HOME at call time so tests can redirect via
 * a temp HOME without import-order gymnastics. The HELIOS_DIARY_DIR override
 * takes precedence — tests use it to skip touching the real ~/.claude tree.
 */
function diaryDir(): string {
  return process.env.HELIOS_DIARY_DIR ?? join(homedir(), '.claude', 'diary')
}

function ensureDir(): void {
  if (!existsSync(diaryDir())) mkdirSync(diaryDir(), { recursive: true })
}

/**
 * Resolve a date filename inside diaryDir() with path-traversal guards.
 * Returns null if the date is malformed or the resolved path escapes.
 *
 * Uses `path.sep` so the prefix check works on both POSIX and Windows. The
 * regex on its own already prevents `..`, `/`, `\\` from reaching us; this
 * is defense in depth, not the primary guard.
 */
function safeFilePath(date: string): string | null {
  if (!DATE_RE.test(date)) return null
  const candidate = resolve(diaryDir(), `${date}.md`)
  if (!candidate.startsWith(resolve(diaryDir()) + pathSep)) return null
  return candidate
}

/**
 * Read up to `n` bytes from the end of a file without slurping the whole
 * thing. Used to decide whether to inject a separator before appending.
 * Returns "" if the file is shorter than n bytes or unreadable.
 */
function readTailBytes(path: string, n: number): string {
  let fd = -1
  try {
    fd = openSync(path, 'r')
    const size = statSync(path).size
    const start = Math.max(0, size - n)
    const len = Math.min(n, size)
    const buf = Buffer.alloc(len)
    readSync(fd, buf, 0, len, start)
    return buf.toString('utf8')
  } catch {
    return ''
  } finally {
    if (fd >= 0) {
      try {
        closeSync(fd)
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Parse a shell-ish $EDITOR value into argv. Handles common cases like
 * `vim -O`, `code -n`, `subl -w` by splitting on whitespace. Does NOT handle
 * quoted segments — `EDITOR='subl -w "with spaces"'` falls back to the
 * whitespace-naive split, which works for the dominant use case but breaks
 * quoted args. Documented as a known limitation.
 */
function parseEditor(
  editor: string,
): { cmd: string; preArgs: string[] } | null {
  const tokens = editor.trim().split(/\s+/).filter(Boolean)
  const cmd = tokens[0]
  if (!cmd) return null
  return { cmd, preArgs: tokens.slice(1) }
}

/**
 * Spawn a process and resolve only when Node confirms the binary exec'd.
 * The standard `spawn` failure mode is asynchronous — a missing binary fires
 * the `error` event after the function returns, so a sync try/catch around
 * spawn() is dead code on the unhappy path. We gate success on the `spawn`
 * event (emitted after exec succeeds) and treat `error` as the cue to fall
 * through to the next launcher.
 */
function trySpawnDetached(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((settle) => {
    let resolved = false
    let child: ChildProcess
    try {
      child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
    } catch {
      // spawn() does throw synchronously for some bad-arg cases (non-string cmd, etc.)
      settle(false)
      return
    }
    child.once('error', () => {
      if (!resolved) {
        resolved = true
        settle(false)
      }
    })
    child.once('spawn', () => {
      if (!resolved) {
        resolved = true
        child.unref()
        settle(true)
      }
    })
  })
}

function todayDateLocal(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function nowHHMM(): string {
  const now = new Date()
  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

/** Count `## HH:MM` headings as a proxy for entry count. */
function countEntries(content: string): number {
  const m = content.match(/^##\s+\d{2}:\d{2}\b/gm)
  return m ? m.length : 0
}

/** First non-empty line under the most recent `## HH:MM` heading, trimmed. */
function previewSnippet(content: string, maxLen = 140): string {
  const lines = content.split('\n')
  // Find last `## HH:MM` heading; preview the next non-empty line
  let lastHeading = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^##\s+\d{2}:\d{2}/.test(lines[i] ?? '')) {
      lastHeading = i
      break
    }
  }
  if (lastHeading === -1) return ''
  for (let i = lastHeading + 1; i < lines.length; i++) {
    const t = (lines[i] ?? '').trim()
    if (t) return t.length > maxLen ? `${t.slice(0, maxLen - 1)}…` : t
  }
  return ''
}

const EntrySummary = z.object({
  date: z.string(),
  entry_count: z.number(),
  preview: z.string(),
  size_bytes: z.number(),
  modified_at: z.string(),
})

const listEntries = createRoute({
  method: 'get',
  path: '/entries',
  tags: ['Diary'],
  summary: 'List all diary entry files, newest first',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ entries: z.array(EntrySummary) }),
        },
      },
      description: 'OK',
    },
  },
})

const sessionLinkBase = {
  session_id: z.string(),
  cwd: z.string().nullable(),
  title: z.string().nullable(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  last_event_ts: z.string().nullable(),
}
const SessionLinkSchema = z.discriminatedUnion('tier', [
  z.object({ ...sessionLinkBase, tier: z.literal('active-during') }),
  z.object({
    ...sessionLinkBase,
    tier: z.literal('adjacent'),
    delta_seconds: z.number(),
  }),
  z.object({ ...sessionLinkBase, tier: z.literal('same-day') }),
])

const DiaryBlockSchema = z.object({
  time: z.string(),
  body: z.string(),
  sessions: z.array(SessionLinkSchema),
})

const readEntry = createRoute({
  method: 'get',
  path: '/entries/{date}',
  tags: ['Diary'],
  summary: 'Read parsed entry for YYYY-MM-DD with per-block session links',
  request: { params: z.object({ date: z.string().regex(DATE_RE) }) },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            date: z.string(),
            content: z.string(),
            entry_count: z.number(),
            size_bytes: z.number(),
            modified_at: z.string(),
            preamble: z.string(),
            blocks: z.array(DiaryBlockSchema),
          }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid date',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'No entry for that date',
    },
  },
})

const appendEntry = createRoute({
  method: 'post',
  path: '/append',
  tags: ['Diary'],
  summary: "Append a Quick-Capture block to today's file",
  request: {
    body: {
      content: {
        'application/json': { schema: z.object({ text: z.string().min(1) }) },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({
            date: z.string(),
            time: z.string(),
            size_bytes: z.number(),
          }),
        },
      },
      description: 'Appended',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Empty text',
    },
  },
})

const openInEditor = createRoute({
  method: 'post',
  path: '/open-in-editor',
  tags: ['Diary'],
  summary: 'Open the file for a given date in the OS default markdown editor',
  request: {
    body: {
      content: {
        'application/json': { schema: z.object({ date: z.string() }) },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ ok: z.boolean(), launcher: z.string() }),
        },
      },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Invalid date',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'No file for that date',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Launcher failed',
    },
  },
})

export function diaryRouter(db: Database) {
  const app = new OpenAPIHono()

  app.openapi(listEntries, (c) => {
    ensureDir()
    let names: string[]
    try {
      names = readdirSync(diaryDir())
    } catch {
      return c.json({ entries: [] }, 200)
    }
    const entries: z.infer<typeof EntrySummary>[] = []
    for (const name of names) {
      const m = name.match(/^(\d{4}-\d{2}-\d{2})\.md$/)
      if (!m?.[1]) continue
      const date = m[1]
      const fullPath = join(diaryDir(), name)
      try {
        const stat = statSync(fullPath)
        const content = readFileSync(fullPath, 'utf8')
        entries.push({
          date,
          entry_count: countEntries(content),
          preview: previewSnippet(content),
          size_bytes: stat.size,
          modified_at: stat.mtime.toISOString(),
        })
      } catch {
        // Skip unreadable files silently
      }
    }
    entries.sort((a, b) => (a.date < b.date ? 1 : -1))
    return c.json({ entries }, 200)
  })

  app.openapi(readEntry, (c) => {
    const { date } = c.req.valid('param')
    const path = safeFilePath(date)
    if (!path) return c.json({ error: 'invalid date' }, 400)
    let content: string
    let stat: ReturnType<typeof statSync>
    try {
      stat = statSync(path)
      content = readFileSync(path, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return c.json({ error: 'no entry for that date' }, 404)
      }
      throw err
    }
    let preamble = ''
    let blocks: ReturnType<typeof resolveEntry>['blocks'] = []
    try {
      ;({ preamble, blocks } = resolveEntry(db, date, content))
    } catch {
      // Linking failure must not block returning the content itself.
    }
    return c.json(
      {
        date,
        content,
        entry_count: countEntries(content),
        size_bytes: stat.size,
        modified_at: stat.mtime.toISOString(),
        preamble,
        blocks,
      },
      200,
    )
  })

  app.openapi(appendEntry, (c) => {
    const { text } = c.req.valid('json')
    const trimmed = text.trim()
    if (!trimmed) return c.json({ error: 'empty text' }, 400)

    ensureDir()
    const date = todayDateLocal()
    const time = nowHHMM()
    const path = safeFilePath(date) as string

    // existsSync→append has a tiny TOCTOU window: if the file is deleted
    // between the check and the append, we'll re-create it WITHOUT the
    // `# YYYY-MM-DD` header. Self-healing — the next entry that day fixes
    // the header. Acceptable for personal-diary semantics.
    const isNewFile = !existsSync(path)
    let prefix = ''
    if (isNewFile) {
      prefix = `# ${date}\n\n`
    } else {
      // Inspect last 2 bytes only — avoids slurping a multi-MB file just to
      // decide whether to inject a separator newline.
      const tail = readTailBytes(path, 2)
      if (tail.endsWith('\n\n')) prefix = ''
      else if (tail.endsWith('\n')) prefix = '\n'
      else prefix = '\n\n'
    }
    const block = `## ${time}\n\n${trimmed}\n`
    // appendFileSync uses O_APPEND under the hood — atomic across concurrent writers
    appendFileSync(path, prefix + block, { encoding: 'utf8' })

    // size_bytes is the new total file size, returned so a caller can detect
    // future writes. NOT a byte offset to the appended block — that would
    // require recording size before the write.
    const sizeBytes = statSync(path).size
    return c.json({ date, time, size_bytes: sizeBytes }, 200)
  })

  app.openapi(openInEditor, async (c) => {
    const { date } = c.req.valid('json')
    const path = safeFilePath(date)
    if (!path) return c.json({ error: 'invalid date' }, 400)
    if (!existsSync(path))
      return c.json({ error: 'no file for that date' }, 404)

    // Build an ordered list of launcher attempts. Each entry has the binary
    // and any pre-args (so `EDITOR='vim -O'` works as `vim -O <path>`). Path
    // is appended at spawn time. spawn() is invoked WITHOUT shell:true, so
    // arg-array entries cannot inject — even if path or pre-args contain
    // metacharacters, they're delivered as opaque argv elements.
    const launchers: { cmd: string; preArgs: string[] }[] = []
    if (process.platform === 'darwin') {
      launchers.push({ cmd: 'open', preArgs: [] })
    } else if (process.platform === 'linux') {
      launchers.push({ cmd: 'xdg-open', preArgs: [] })
    }
    const editorEnv = process.env.EDITOR
    if (editorEnv) {
      const parsed = parseEditor(editorEnv)
      if (parsed) launchers.push(parsed)
    }
    // Issue #17 mentioned `${EDITOR:-vim}` — if neither xdg-open/open nor
    // $EDITOR works, fall through to plain vim before giving up.
    launchers.push({ cmd: 'vim', preArgs: [] })

    for (const { cmd, preArgs } of launchers) {
      const ok = await trySpawnDetached(cmd, [...preArgs, path])
      if (ok) return c.json({ ok: true, launcher: cmd }, 200)
    }
    return c.json(
      {
        error:
          'no editor launcher available — set $EDITOR or install xdg-open/open',
      },
      500,
    )
  })

  return app
}

// Export internals for tests
export const _internals = {
  safeFilePath,
  countEntries,
  previewSnippet,
  readTailBytes,
  parseEditor,
  trySpawnDetached,
  diaryDir,
}
