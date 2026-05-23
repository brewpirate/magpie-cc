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
 * **What's covered.** Eight async ops that map cleanly onto both Bun's
 * `Bun.file` API and (potentially) `node:fs/promises`:
 *
 * - {@link readFile} — UTF-8 text read
 * - {@link writeFile} — string-content write
 * - {@link exists} — file-existence check
 * - {@link unlink} — delete a file (rejects if missing — pair with
 *   {@link exists} or `.catch(() => {})` if missing-is-fine)
 * - {@link copyFile} — copy a file (overwrites destination)
 * - {@link fileSize} — size in bytes
 * - {@link lastModifiedMs} — mtime as ms since epoch
 * - {@link globFiles} — directory scan against a glob pattern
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
 * **API shape.** All ops are async. Strings only (no Buffer/Blob);
 * UTF-8 only. Errors propagate — callers catch and translate to their
 * domain (e.g. 404 vs 500) rather than the facade deciding.
 */

import { Glob } from 'bun'
import { access, mkdir } from 'node:fs/promises'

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
