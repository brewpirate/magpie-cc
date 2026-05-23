/**
 * Thin filesystem facade for the common 80% of file ops.
 *
 * **Why this exists.** Two recent migrations proved the cost of letting
 * runtime filesystem APIs sprawl across every caller: the `node:fs` →
 * Bun-native pass (#215) had to touch 12 files, and a future swap (Bun
 * deprecates an API, we move off Bun, etc.) would have to touch them
 * again. This module is the single import point so the next swap
 * touches one file instead of N. See the
 * `feedback_isolate_dependency_boundaries` memory and
 * [#220](https://github.com/brewpirate/helios/issues/220).
 *
 * **What's covered.** Async ops that map cleanly onto Bun's `Bun.file` API
 * and (where Bun has no equivalent) `node:fs/promises`:
 *
 * - {@link readFile} — UTF-8 text read
 * - {@link readBytes} — raw-bytes read (binary content, byte-level parsing)
 * - {@link writeFile} — string-content write
 * - {@link exists} — file-existence check
 * - {@link unlink} — delete a file (rejects if missing — pair with
 *   {@link exists} or `.catch(() => {})` if missing-is-fine)
 * - {@link copyFile} — copy a file (overwrites destination)
 * - {@link fileSize} — size in bytes
 * - {@link lastModifiedMs} — mtime as ms since epoch
 * - {@link stat} — combined mtime/size/directory-ness, distinguishes
 *   missing (returns null) from other errors (throws)
 * - {@link globFiles} — directory scan against a glob pattern (files only)
 * - {@link listEntries} — shallow directory list with entry-type metadata
 *   (use when you need to distinguish files from subdirectories;
 *   {@link globFiles} is files-only)
 * - {@link ensureDir} — idempotent recursive mkdir
 *
 * **What's NOT covered** (carve-outs — the call site keeps `node:fs`
 * directly, documented with a comment naming the carve-out reason):
 *
 * - `appendFileSync` — atomic single-syscall append under O_APPEND.
 *   Bun.write is read-then-write, which loses atomicity under concurrent
 *   writers. See `lib/dispatcher.ts` and `routes/diary.ts`.
 * - Low-level FD ops (`openSync`/`readSync`/`closeSync`) — partial reads
 *   from a byte offset. Bun has no equivalent. See `routes/diary.ts`
 *   `readTailBytes` and `lib/sync_sessions.ts`.
 * - `chmod` — Bun.write has no `mode` option. Some callers need 0o600
 *   after write (e.g. credentials files).
 * - Sync variants — Bun is async-first by design. Sync-context callers
 *   (`db.ts`, `index.ts` startup checks) stay on `node:fs` directly.
 *
 * Each carve-out keeps its `node:fs` import + a comment naming why.
 * The eventual `biome:noRestrictedImports` rule will allow-list those
 * files and ban `node:fs` everywhere else.
 *
 * **API shape.** All ops are async. Text content is UTF-8 strings;
 * binary content is `Uint8Array` (see {@link readBytes}). Errors
 * propagate — callers catch and translate to their domain (e.g. 404 vs
 * 500) rather than the facade deciding.
 */

import { Glob } from 'bun'
import {
  access,
  mkdir,
  readdir,
  stat as fsPromisesStat,
} from 'node:fs/promises'

/**
 * Read a UTF-8 text file. Throws if the file doesn't exist; callers
 * that want graceful-missing-file semantics should pair with {@link exists}
 * or catch the error themselves.
 *
 * @param path - Filesystem path (absolute or relative to cwd)
 * @returns File contents decoded as UTF-8
 */
export async function readFile(path: string): Promise<string> {
  return await Bun.file(path).text()
}

/**
 * Read a file's raw bytes. Use for binary content (compressed data,
 * byte-level parsing of newline-delimited streams, etc.) — for UTF-8 text,
 * prefer {@link readFile} which decodes for you. Throws if the file is
 * missing; pair with {@link exists} or `.catch(...)` if missing-is-fine.
 *
 * Returns `Uint8Array` rather than Node's `Buffer`. `indexOf(byte)` and
 * `subarray(start, end)` work on both, but Buffer-specific APIs
 * (`toString('utf8', start, end)`, slice-with-encoding) are not on
 * `Uint8Array` — decode with `new TextDecoder().decode(bytes.subarray(a, b))`,
 * or `Buffer.from(result)` at the call site if the Buffer API is required.
 */
export async function readBytes(path: string): Promise<Uint8Array> {
  return await Bun.file(path).bytes()
}

/**
 * Write a string to a file. Creates the file if it doesn't exist;
 * overwrites if it does. Does NOT create parent directories — use
 * {@link ensureDir} first if needed.
 *
 * Does NOT set a file mode. If a caller needs `0o600` (e.g. credentials
 * files), follow this with `chmod` from `node:fs/promises` — see the
 * "What's NOT covered" section of this module's header.
 */
export async function writeFile(path: string, content: string): Promise<void> {
  await Bun.write(path, content)
}

/**
 * Returns `true` if the path exists — file *or* directory — `false`
 * otherwise. Matches `fs.existsSync` semantics so callers migrating
 * from `node:fs` get the same behaviour without rethinking each
 * `existsSync(dir)` check.
 *
 * Implementation note: this is `fs/promises.access(path, F_OK)` rather
 * than `Bun.file(path).exists()`. Bun's variant returns `false` for
 * directories (it asks "is this a readable file?"), which would break
 * the most common existsSync use case — checking whether a backup or
 * memory dir exists before scanning it. Does not throw on permission
 * errors — those also return `false`.
 */
export async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

/**
 * Delete a file. Resolves on success, rejects on permission errors.
 * Returns a no-op-style rejection if the file doesn't exist — pair with
 * {@link exists} for "delete if present" semantics, or `.catch(() => {})`
 * if missing-is-fine.
 */
export async function unlink(path: string): Promise<void> {
  await Bun.file(path).delete()
}

/**
 * Copy a file from `source` to `destination`, overwriting `destination`
 * if it exists. Does NOT create parent directories — use {@link ensureDir}
 * first if `destination`'s parent might not exist.
 *
 * Implementation note: under the hood this is
 * `Bun.write(destination, Bun.file(source))`, which reads the source and
 * writes it to the destination. Differs from POSIX `sendfile(2)` (the
 * underlying syscall for `fs.copyFileSync`) in that the content passes
 * through user-space rather than being copied kernel-to-kernel. Acceptable
 * for small files (settings, credentials, backups); a future swap might
 * add a `streaming: true` option for large-file callers.
 */
export async function copyFile(
  source: string,
  destination: string,
): Promise<void> {
  await Bun.write(destination, Bun.file(source))
}

/**
 * File size in bytes. Returns 0 for missing files (consistent with
 * `Bun.file` semantics — does not throw).
 *
 * Returns `Promise<number>` rather than `number` so future swaps to a
 * stat-based implementation can be truly async without breaking
 * callers. The Bun implementation today is a sync property accessor;
 * we wrap with `Promise.resolve` to keep the contract.
 */
export function fileSize(path: string): Promise<number> {
  return Promise.resolve(Bun.file(path).size)
}

/**
 * Last-modified timestamp as milliseconds since epoch, matching
 * `fs.stat.mtimeMs`. Returns 0 for missing files (Bun.file semantics).
 *
 * Returns `Promise<number>` for the same reason as {@link fileSize} —
 * keep room for an async implementation behind a stable contract.
 *
 * To convert to ISO: `new Date(await lastModifiedMs(path)).toISOString()`.
 */
export function lastModifiedMs(path: string): Promise<number> {
  return Promise.resolve(Bun.file(path).lastModified)
}

/**
 * Shape returned by {@link stat}. Mirrors the subset of `node:fs.Stats`
 * that callers in this codebase actually consume — mtime in milliseconds,
 * size in bytes, and a `isDirectory` flag for entries returned by
 * directory scans.
 */
export interface StatResult {
  mtimeMs: number
  size: number
  isDirectory: boolean
}

/**
 * Combined-syscall stat. Returns `null` if the path does not exist
 * (`ENOENT`); throws on other errors (permission denied, IO failure).
 * The null-vs-throw split lets callers distinguish "missing → 404" from
 * "broken → 5xx" without inspecting `errno` themselves.
 *
 * Use this when you need ≥2 of `{mtime, size, isDirectory}` from the
 * same inode snapshot, or when ENOENT must be distinguishable from
 * other failures. For single-metric lookups, {@link lastModifiedMs} and
 * {@link fileSize} remain lighter (they swallow errors and return 0 for
 * missing).
 *
 * Implementation note: uses `node:fs/promises.stat`. `Bun.file().stat()`
 * does not surface the same `errno` codes through its catch path, so the
 * 404 vs 5xx discriminator would be lost.
 */
export async function stat(path: string): Promise<StatResult | null> {
  try {
    const result = await fsPromisesStat(path)
    return {
      mtimeMs: result.mtimeMs,
      size: result.size,
      isDirectory: result.isDirectory(),
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

/**
 * Walk a directory matching a glob pattern. Returns an async iterable
 * of relative names (not full paths) — callers must `join(dir, name)`
 * if they need absolute paths.
 *
 * Pattern syntax is Bun's `Glob` (compatible with most shell globs):
 * `*.md` matches single-segment, `** /*.ts` matches recursively.
 * (See https://bun.sh/docs/api/glob.)
 *
 * @param dir - Directory to scan
 * @param pattern - Glob pattern, e.g. `'*.md'`
 */
export function globFiles(dir: string, pattern: string): AsyncIterable<string> {
  return new Glob(pattern).scan(dir)
}

/**
 * A single entry returned by {@link listEntries}. Mirrors `node:fs.Dirent`
 * for the fields callers reach for — name and entry-type — without
 * exposing the full Dirent interface that brings the `node:fs` surface
 * into consumers.
 */
export interface DirEntry {
  name: string
  isDirectory: boolean
}

/**
 * Shallow list of a directory's immediate children with entry-type
 * metadata. Use this when {@link globFiles} is not enough — specifically
 * when you need to distinguish files from subdirectories in a single
 * scan. Bun's `Glob.scan()` yields files only and never directories, so
 * directory-walking code (skill registries, project scans) that needs
 * both has to call this op instead.
 *
 * Returns an empty array if `dir` does not exist. Other errors
 * (permission denied, IO failure) propagate — callers handle them or
 * translate to their domain (e.g. 404 vs 500).
 *
 * Uses `node:fs/promises.readdir({ withFileTypes: true })` under the
 * hood because Bun has no equivalent shallow-list-with-types as of this
 * writing. Documented carve-out — see the module header.
 *
 * @param dir - Directory to list (must be a directory, not a file)
 * @returns Entries with `{ name, isDirectory }`. Empty if `dir` is missing.
 */
export async function listEntries(dir: string): Promise<DirEntry[]> {
  try {
    // encoding pin keeps the overload selection on string-named Dirents
    // rather than the Buffer-named variant tsc would otherwise pick.
    const entries = await readdir(dir, {
      withFileTypes: true,
      encoding: 'utf-8',
    })
    return entries.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
    }))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
}

/**
 * Idempotent recursive directory creation. Equivalent to
 * `mkdir -p <path>` — succeeds whether the directory exists or not,
 * creates any missing parents along the way.
 *
 * Uses `node:fs/promises.mkdir` under the hood because Bun has no
 * native mkdir as of this writing. Documented carve-out — see the
 * module header.
 */
export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}
