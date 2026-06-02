/**
 * Field Notes — user-authored markdown notes at ~/.claude/field-notes/YYYY-MM-DD.md
 *
 * Filesystem-first: the markdown files on disk are canonical. The dashboard
 * is a renderer + capture surface, not the owner. No DB tables. No indexing.
 * Search is grep. Cross-links are computed on demand against `sessions`.
 *
 * Slice 1: list/read/append/open-in-editor.
 * Slice 2: GET /entries/:date returns parsed `## HH:MM` blocks with
 *   tier-ranked session matches per block (active-during, adjacent ±5min,
 *   same-day fallback). See lib/field-notes-links.ts for the matching algorithm.
 */

import type { Database } from 'bun:sqlite'
import { join, sep as pathSep, resolve } from 'node:path'
import {
  ErrorSchema,
  FieldNotesEntrySchema,
  FieldNotesEntrySummarySchema,
} from '@magpie/core'
import {
  appendFileSync,
  ensureDir,
  exists,
  fileSize,
  globFiles,
  readBytesRangeSync,
  readFile,
  spawnSubprocess,
  stat,
  statSync,
  whichBinary,
} from '@magpie/core/fs'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { config } from '../config'
import { resolveEntry } from '../lib/field-notes-links'

/** Reused decoder for byte-range → UTF-8 conversion in {@link readTailBytes}. */
const utf8Decoder = new TextDecoder()

/** Validates the `YYYY-MM-DD` field-notes date shape — also the path-traversal guard's first line of defense. */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Where field-notes files live. Reads HOME at call time so tests can redirect
 * via a temp HOME without import-order gymnastics. The MAGPIE_FIELD_NOTES_DIR
 * override takes precedence — tests use it to skip touching the real
 * ~/.claude tree.
 */
function fieldNotesDir(): string {
  return config.magpieFieldNotesDir
}

/**
 * Resolve a date filename inside fieldNotesDir() with path-traversal guards.
 * Returns null if the date is malformed or the resolved path escapes.
 *
 * Uses `path.sep` so the prefix check works on both POSIX and Windows. The
 * regex on its own already prevents `..`, `/`, `\\` from reaching us; this
 * is defense in depth, not the primary guard.
 */
function safeFilePath(date: string): string | null {
  if (!DATE_RE.test(date)) return null
  const candidate = resolve(fieldNotesDir(), `${date}.md`)
  if (!candidate.startsWith(resolve(fieldNotesDir()) + pathSep)) return null
  return candidate
}

/**
 * Read up to `n` bytes from the end of a file without slurping the whole
 * thing. Used to decide whether to inject a separator before appending.
 * Returns "" if the file is shorter than n bytes or unreadable.
 */
function readTailBytes(path: string, byteCount: number): string {
  try {
    const fileStat = statSync(path)
    if (!fileStat) return '' // file doesn't exist yet
    const start = Math.max(0, fileStat.size - byteCount)
    const length = Math.min(byteCount, fileStat.size)
    const buf = readBytesRangeSync(path, start, length)
    return utf8Decoder.decode(buf)
  } catch {
    return ''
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
): { command: string; preArgs: string[] } | null {
  const tokens = editor.trim().split(/\s+/).filter(Boolean)
  const command = tokens[0]
  if (!command) return null
  return { command, preArgs: tokens.slice(1) }
}

/**
 * Spawn a detached process and return whether it launched. Bun.spawn surfaces
 * exec failures asynchronously (via the returned subprocess's `exited`
 * promise), so to gate the xdg-open/open/Start-Process fallback chain on
 * "did this launcher actually exist?" we check {@link whichBinary} first —
 * a synchronous PATH lookup — and only then spawn.
 *
 * **Caveat**: post-`whichBinary` exec failures (EACCES, ENOENT race,
 * kernel resource limits) surface via the subprocess's `exited` promise,
 * NOT synchronously. We `unref()` and forget the subprocess, so we don't
 * await `exited`. Result: if the binary is on PATH but can't exec, this
 * function returns `true` and the fallback chain stops, but no editor
 * opens. The `try/catch` only fires on Bun.spawn argument-validation
 * errors (empty args array, etc.); it does NOT catch exec failures.
 *
 * For dev-machine system binaries (xdg-open, open, vim) this race is
 * extremely unlikely. If a tighter guarantee is ever needed, await
 * `child.exited` with a short timeout before returning `true`.
 */
function trySpawnDetached(command: string, args: string[]): boolean {
  const resolvedPath = whichBinary(command)
  if (!resolvedPath) return false
  try {
    const child = spawnSubprocess([resolvedPath, ...args], {
      stdio: ['ignore', 'ignore', 'ignore'],
    })
    child.unref()
    return true
  } catch {
    return false
  }
}

/** Today's date as a local-timezone `YYYY-MM-DD` string — the filename for the append target so a new entry lands in the operator's wall-clock day. */
function todayDateLocal(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Current local time as `HH:MM` — used as the `## HH:MM` heading for an appended Quick-Capture block. */
function nowHHMM(): string {
  const now = new Date()
  const hour = String(now.getHours()).padStart(2, '0')
  const minute = String(now.getMinutes()).padStart(2, '0')
  return `${hour}:${minute}`
}

/** Count `## HH:MM` headings as a proxy for entry count. */
function countEntries(content: string): number {
  const matches = content.match(/^##\s+\d{2}:\d{2}\b/gm)
  return matches ? matches.length : 0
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
    const trimmedLine = (lines[i] ?? '').trim()
    if (trimmedLine)
      return trimmedLine.length > maxLen
        ? `${trimmedLine.slice(0, maxLen - 1)}…`
        : trimmedLine
  }
  return ''
}

/**
 * GET /entries — lists every field-notes file (newest date first) with a
 * per-file summary (entry count, preview snippet, size, mtime) for the
 * field-notes page's index. Unreadable / non-date files are skipped rather
 * than failing the list.
 */
const listEntries = createRoute({
  method: 'get',
  path: '/entries',
  tags: ['Field Notes'],
  summary: 'List all field-notes entry files, newest first',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ entries: z.array(FieldNotesEntrySummarySchema) }),
        },
      },
      description: 'OK',
    },
  },
})

/**
 * GET /entries/:date — returns one day's entry parsed into `## HH:MM` blocks,
 * each annotated with tier-ranked session links (see `lib/field-notes-links.ts`),
 * so the page can render the note alongside the sessions active around it. 400
 * on a malformed date, 404 when no file exists for that date.
 */
const readEntry = createRoute({
  method: 'get',
  path: '/entries/{date}',
  tags: ['Field Notes'],
  summary: 'Read parsed entry for YYYY-MM-DD with per-block session links',
  request: { params: z.object({ date: z.string().regex(DATE_RE) }) },
  responses: {
    200: {
      content: {
        'application/json': { schema: FieldNotesEntrySchema },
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

/**
 * POST /append — appends a Quick-Capture block (`## HH:MM` + text) to today's
 * field-notes file, creating the file with its date header if it's the first
 * entry of the day. Backs the dashboard's quick-capture box. Returns the
 * date/time used and the new file size.
 */
const appendEntry = createRoute({
  method: 'post',
  path: '/append',
  tags: ['Field Notes'],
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

/**
 * POST /open-in-editor — launches the given date's field-notes file in the
 * operator's editor (tries OS opener, then $EDITOR, then vim) on the machine
 * running the server. A local-only convenience for editing notes outside the
 * dashboard. 404 if no file exists, 500 if no launcher could be started.
 */
const openInEditor = createRoute({
  method: 'post',
  path: '/open-in-editor',
  tags: ['Field Notes'],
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

/**
 * HTTP route group for field-notes entries — markdown files stored under
 * `~/.claude/field-notes/`. Lists / reads / writes operator notes; the
 * dashboard's field-notes page reads from this group exclusively.
 */
export function fieldNotesRouter(db: Database): OpenAPIHono {
  const app = new OpenAPIHono()

  app.openapi(listEntries, async (context) => {
    await ensureDir(fieldNotesDir()).catch(() => {
      // If we can't create the dir we likely can't read it either —
      // the scan below will catch that and we'll return an empty list.
    })
    const entries: z.infer<typeof FieldNotesEntrySummarySchema>[] = []
    // `globFiles(dir, '*.md')` is the facade replacement for
    // `readdirSync(dir)` filtered to `.md` extensions. Returns names
    // relative to `dir`.
    try {
      for await (const name of globFiles(fieldNotesDir(), '*.md')) {
        const dateMatch = name.match(/^(\d{4}-\d{2}-\d{2})\.md$/)
        if (!dateMatch?.[1]) continue
        const date = dateMatch[1]
        const fullPath = join(fieldNotesDir(), name)
        try {
          const [content, fileStat] = await Promise.all([
            readFile(fullPath),
            stat(fullPath),
          ])
          if (!fileStat) continue
          entries.push({
            date,
            entry_count: countEntries(content),
            preview: previewSnippet(content),
            size_bytes: fileStat.size,
            modified_at: new Date(fileStat.mtimeMs).toISOString(),
          })
        } catch {
          // Skip unreadable files silently
        }
      }
    } catch {
      // Field-notes dir doesn't exist or is unreadable — return empty.
    }
    entries.sort((first, second) => (first.date < second.date ? 1 : -1))
    return context.json({ entries }, 200)
  })

  app.openapi(readEntry, async (context) => {
    const { date } = context.req.valid('param')
    const path = safeFilePath(date)
    if (!path) return context.json({ error: 'invalid date' }, 400)
    if (!(await exists(path))) {
      return context.json({ error: 'no entry for that date' }, 404)
    }
    let content: string
    try {
      content = await readFile(path)
    } catch {
      // Race or permission error after the `.exists()` check — same
      // user-facing response as a missing file. NB: this is a subtle
      // contract change from the previous `statSync`+`readFileSync`
      // path which re-threw non-ENOENT errors as 500s. Permission
      // failures on an existing file now look the same as "no file"
      // to the client. Acceptable for single-user personal field notes
      // (the operator owns the disk); document the flattening here
      // so a future reader doesn't restore the 500-throw thinking
      // it's a regression.
      return context.json({ error: 'no entry for that date' }, 404)
    }
    let preamble = ''
    let blocks: ReturnType<typeof resolveEntry>['blocks'] = []
    try {
      ;({ preamble, blocks } = resolveEntry(db, date, content))
    } catch {
      // Linking failure must not block returning the content itself.
    }
    const fileStat = await stat(path)
    const sizeBytes = fileStat?.size ?? 0
    const modifiedMs = fileStat?.mtimeMs ?? 0
    return context.json(
      {
        date,
        content,
        entry_count: countEntries(content),
        size_bytes: sizeBytes,
        modified_at: new Date(modifiedMs).toISOString(),
        preamble,
        blocks,
      },
      200,
    )
  })

  app.openapi(appendEntry, async (context) => {
    const { text } = context.req.valid('json')
    const trimmed = text.trim()
    if (!trimmed) return context.json({ error: 'empty text' }, 400)

    await ensureDir(fieldNotesDir())
    const date = todayDateLocal()
    const time = nowHHMM()
    const path = safeFilePath(date) as string

    // existsSync→append has a tiny TOCTOU window: if the file is deleted
    // between the check and the append, we'll re-create it WITHOUT the
    // `# YYYY-MM-DD` header. Self-healing — the next entry that day fixes
    // the header. Acceptable for personal field-notes semantics.
    const isNewFile = !(await exists(path))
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
    // facade.appendFileSync = O_APPEND single-syscall append, atomic across
    // concurrent writers (sync form is the only one with this property —
    // see the facade's atomicity note).
    appendFileSync(path, prefix + block)

    // size_bytes is the new total file size, returned so a caller can detect
    // future writes. NOT a byte offset to the appended block — that would
    // require recording size before the write.
    const sizeBytes = await fileSize(path)
    return context.json({ date, time, size_bytes: sizeBytes }, 200)
  })

  app.openapi(openInEditor, async (context) => {
    const { date } = context.req.valid('json')
    const path = safeFilePath(date)
    if (!path) return context.json({ error: 'invalid date' }, 400)
    if (!(await exists(path)))
      return context.json({ error: 'no file for that date' }, 404)

    // Build an ordered list of launcher attempts. Each entry has the binary
    // and any pre-args (so `EDITOR='vim -O'` works as `vim -O <path>`). Path
    // is appended at spawn time. spawn() is invoked WITHOUT shell:true, so
    // arg-array entries cannot inject — even if path or pre-args contain
    // metacharacters, they're delivered as opaque argv elements.
    const launchers: { command: string; preArgs: string[] }[] = []
    if (process.platform === 'darwin') {
      launchers.push({ command: 'open', preArgs: [] })
    } else if (process.platform === 'linux') {
      launchers.push({ command: 'xdg-open', preArgs: [] })
    }
    const editorEnv = config.editor
    if (editorEnv) {
      const parsed = parseEditor(editorEnv)
      if (parsed) launchers.push(parsed)
    }
    // Issue #17 mentioned `${EDITOR:-vim}` — if neither xdg-open/open nor
    // $EDITOR works, fall through to plain vim before giving up.
    launchers.push({ command: 'vim', preArgs: [] })

    for (const { command, preArgs } of launchers) {
      const ok = trySpawnDetached(command, [...preArgs, path])
      if (ok) return context.json({ ok: true, launcher: command }, 200)
    }
    return context.json(
      {
        error:
          'no editor launcher available — set $EDITOR or install xdg-open/open',
      },
      500,
    )
  })

  return app
}

/**
 * Test-only re-export of file-local helpers. Lets unit tests assert
 * on path resolution / parsing / spawn behaviour without making these
 * part of the module's public API. The `_` prefix marks it
 * not-for-production-consumer use.
 */
export const _internals: {
  safeFilePath: typeof safeFilePath
  countEntries: typeof countEntries
  previewSnippet: typeof previewSnippet
  readTailBytes: typeof readTailBytes
  parseEditor: typeof parseEditor
  trySpawnDetached: typeof trySpawnDetached
  fieldNotesDir: typeof fieldNotesDir
} = {
  safeFilePath,
  countEntries,
  previewSnippet,
  readTailBytes,
  parseEditor,
  trySpawnDetached,
  fieldNotesDir,
}
