/**
 * Filesystem facade — the single import point for every filesystem
 * operation in this codebase.
 *
 * **Why this exists.** Migrations proved the cost of letting runtime
 * filesystem APIs sprawl across every caller: the `node:fs` → Bun-native
 * pass (#215) had to touch 12 files, and a future swap (Bun deprecates an
 * API, we move off Bun, etc.) would have to touch them again. This module
 * is the single seam so the next swap touches one file instead of N. See
 * the `feedback_isolate_dependency_boundaries` memory and
 * [#220](https://github.com/brewpirate/magpie/issues/220).
 *
 * **Coverage policy.** Anything filesystem-related goes through this
 * module. `node:fs` and `node:fs/promises` are not to be imported in
 * production code; the `biome:noRestrictedImports` gate (follow-up to
 * this expansion) will enforce that, allow-listing only this file and
 * build/script paths.
 *
 * **Async + sync variants.** Most ops have both forms. Sync-context
 * callers (`db.ts` at module init, `index.ts` startup checks, atomic
 * append paths like `appendFileSync` whose atomicity is a sync-syscall
 * property) use the `*Sync` variants. Everything else uses the async
 * form. The sync variants delegate to `node:fs.*Sync` directly — when
 * Bun ships sync filesystem APIs, only this file changes.
 *
 * **Atomicity note.** {@link appendFileSync} is the sync form on
 * purpose: the atomicity that hot-path concurrent appenders rely on
 * (`O_APPEND` single-syscall semantics) requires the sync form. There
 * is also an async {@link appendFile} for non-concurrent appenders;
 * callers needing concurrent-safe append must use the sync form. The
 * async form internally writes-then-flushes and is NOT safe under
 * concurrent writers.
 *
 * **API shape.** Text content is UTF-8 strings; binary content is
 * `Uint8Array` (Buffer-like operations `indexOf(byte)` and
 * `subarray(a, b)` work; `toString('utf8', a, b)` does not — use
 * `new TextDecoder().decode(bytes.subarray(a, b))`). Errors propagate
 * unless a return value documents an alternative (e.g. {@link stat}
 * returns `null` on ENOENT to give callers a 404 vs 5xx discriminator).
 *
 * **Op map.**
 *
 * Reads:
 * - {@link readFile} / {@link readFileSync} — UTF-8 text
 * - {@link readBytes} / {@link readBytesSync} — raw bytes
 * - {@link readBytesRange} / {@link readBytesRangeSync} — partial-byte
 *   read at offset (tail reads, fork-backfill head reads)
 *
 * Writes:
 * - {@link writeFile} / {@link writeFileSync} — string write (overwrite)
 * - {@link writeBytes} / {@link writeBytesSync} — binary write (overwrite)
 * - {@link appendFile} / {@link appendFileSync} — append (sync form is
 *   atomic; async form is not — see the atomicity note above)
 * - {@link copyFile} — copy with overwrite
 * - {@link renameFile} / {@link renameFileSync} — atomic POSIX rename
 * - {@link chmodFile} — set file mode
 * - {@link unlink} — delete
 *
 * Metadata:
 * - {@link exists} / {@link existsSync} — existence check
 * - {@link fileSize} — size in bytes
 * - {@link lastModifiedMs} — mtime as ms since epoch
 * - {@link stat} / {@link statSync} — combined mtime/size/isDirectory,
 *   `null` on ENOENT
 *
 * Directories:
 * - {@link ensureDir} / {@link ensureDirSync} — idempotent recursive mkdir
 * - {@link globFiles} — glob scan (files only, recursive patterns supported)
 * - {@link listEntries} / {@link listEntriesSync} — shallow list with
 *   `{name, isDirectory}` per entry (use when you need both files and
 *   subdirectories; `globFiles` is files-only)
 */

import {
  appendFileSync as nodeAppendFileSync,
  closeSync as nodeCloseSync,
  existsSync as nodeExistsSync,
  mkdirSync as nodeMkdirSync,
  openSync as nodeOpenSync,
  readdirSync as nodeReaddirSync,
  readFileSync as nodeReadFileSync,
  chmodSync as nodeChmodSync,
  readSync as nodeReadSync,
  renameSync as nodeRenameSync,
  statSync as nodeStatSync,
  writeFileSync as nodeWriteFileSync,
} from 'node:fs'
import {
  access,
  appendFile as fsPromisesAppendFile,
  chmod as fsPromisesChmod,
  rename as fsPromisesRename,
  mkdir,
  readdir,
} from 'node:fs/promises'
import { type BunFile, Glob } from 'bun'

/**
 * Opaque handle that satisfies `Bun.spawn`'s `stdin`/`stdout`/`stderr`
 * stream-sink contract. Today this is a `BunFile`; on a runtime swap
 * (Bun → Deno → Node) this type alias gets re-pointed in this file
 * and every caller continues to compile unchanged — that's the seam.
 *
 * Re-exported from `'bun'` so consumers don't reach past the facade.
 */
export type FsSink = BunFile

/**
 * Subprocess handle returned by {@link spawnSubprocess}. Re-exported from
 * Bun so callers don't reach past the facade. On a runtime swap this type
 * alias re-points and call sites recompile unchanged.
 */
export type Subprocess = ReturnType<typeof Bun.spawn>

/**
 * Options accepted by {@link spawnSubprocess}. Re-exported from Bun so
 * callers don't reach past the facade — see the {@link Subprocess} note
 * for the seam rationale.
 */
export type SpawnSubprocessOptions = Parameters<typeof Bun.spawn>[1]

/**
 * Create a file-shaped stream sink suitable for redirecting a spawned
 * subprocess's stdout/stderr into. The returned handle has the shape
 * `Bun.spawn` expects today; future runtime swaps adapt the impl
 * here so callers never touch `Bun.file` directly.
 *
 * The path is opened lazily by the consuming subprocess — no I/O
 * happens at the call site. Errors (permission, ENOENT on the parent
 * dir, etc.) surface when the subprocess actually writes.
 *
 * Note: `Bun.file()` is also the underlying primitive for reads
 * (`readFile`, `readBytes`, …) but those return values, not stream
 * sinks. `fileSink` is the *only* op in this module that's intended
 * to flow into `Bun.spawn`-shaped consumers.
 */
export function fileSink(path: string): FsSink {
  return Bun.file(path)
}

/**
 * Spawn a subprocess. Wraps `Bun.spawn` so callers don't import it
 * directly — same seam principle as the file primitives. On a runtime
 * swap (Bun → Deno → Node), only this function's body and the
 * {@link Subprocess} / {@link SpawnSubprocessOptions} type aliases
 * change; callers recompile unchanged.
 *
 * Use cases supported today via Bun.spawn's options shape:
 * - Managed pipeline subprocesses (`stdin: 'pipe'`, `stdout: 'pipe'`,
 *   `stderr` = a {@link FsSink} from {@link fileSink}).
 * - Detached fire-and-forget launches (`stdio: ['ignore','ignore','ignore']`
 *   followed by `subprocess.unref()`).
 *
 * Argument-validation failures (empty args array, etc.) throw
 * synchronously. exec failures (binary doesn't exist on PATH) surface
 * asynchronously via the returned subprocess's `exited` promise — pair
 * with {@link whichBinary} when the existence of the binary needs to
 * gate further work synchronously (e.g., the field-notes xdg-open/open
 * fallback chain).
 */
export function spawnSubprocess(
  args: string[],
  opts?: SpawnSubprocessOptions,
): Subprocess {
  return Bun.spawn(args, opts)
}

/**
 * Resolve a command name to its absolute path on `PATH`, or `null` if
 * the binary isn't found. Wraps `Bun.which` so callers don't reach
 * past the facade.
 *
 * Used to gate the fallback chain in detached-launch flows where
 * "did the binary exec succeed?" needs a synchronous answer (Bun.spawn
 * itself surfaces exec failures asynchronously, so checking PATH
 * presence first is the synchronous signal).
 */
export function whichBinary(command: string): string | null {
  return Bun.which(command)
}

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
 * Read `length` bytes starting at `offset` from a file. Returns whatever
 * was actually read — at most `length` bytes, fewer if the file ends
 * before the requested range completes (the caller should check the
 * returned `.length` against the requested `length` if that matters).
 *
 * Use cases: tail-reads ("last N bytes of a log file" — pair with
 * {@link stat} to compute offset = size - N), head-reads ("first N
 * bytes of a JSONL file for fork-backfill"), random-access seeks.
 *
 * Implementation note: `Bun.file(path).slice(start, end)` returns a
 * sub-region Blob whose `.bytes()` call yields only the bytes in that
 * window, clamped to file size (`.size` reports the requested span,
 * `.bytes().length` reports what was actually there). Single Bun call
 * vs the open/read/close trio the sync sibling has to use.
 */
export async function readBytesRange(
  path: string,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  return await Bun.file(path)
    .slice(offset, offset + length)
    .bytes()
}

/**
 * Write a string to a file. Creates the file if it doesn't exist;
 * overwrites if it does. **Auto-creates parent directories** (verified
 * in Bun 1.3.14 — `Bun.write` does an implicit recursive `mkdir -p` of
 * the parent path), so callers no longer need to {@link ensureDir}
 * before writing into a nested path.
 *
 * Does NOT set a file mode. If a caller needs `0o600` (e.g. credentials
 * files), follow this with {@link chmodFile}.
 */
export async function writeFile(path: string, content: string): Promise<void> {
  await Bun.write(path, content)
}

/**
 * Append a string to a file. Creates the file if it doesn't exist.
 *
 * **Not concurrent-safe for multi-writer paths.** Under the hood,
 * `fs/promises.appendFile` opens with `O_APPEND | O_CREAT | O_WRONLY`
 * (same flag set as the sync form). The danger isn't the syscall —
 * it's that multiple in-flight promises can interleave their full
 * `open → write → close` sequences at the event-loop level. O_APPEND
 * atomicity only covers a single `write(2)`, not the full lifecycle
 * of a second concurrent call. For hot-path appenders with concurrent
 * writers (queue files, structured logs), use the sync form
 * {@link appendFileSync} — the sync syscall completes before any other
 * code in this process can interpose. The async form is for
 * single-writer paths where event-loop interleaving can't happen.
 */
export async function appendFile(path: string, content: string): Promise<void> {
  await fsPromisesAppendFile(path, content, 'utf-8')
}

/**
 * Write raw bytes to a file. Creates or overwrites. Mirrors
 * {@link readBytes} so callers can round-trip binary content through
 * the facade without dropping to `node:fs` for one half of the
 * read/write pair.
 */
export async function writeBytes(
  path: string,
  content: Uint8Array,
): Promise<void> {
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
 * Atomic POSIX rename. The kernel guarantees that observers see either
 * the old or the new path — never a partial state — making this the
 * primitive for "write to .tmp, then promote" patterns where a crash
 * mid-write must not leave a corrupt file. Cross-filesystem renames
 * fall back to copy+unlink and lose the atomicity guarantee, so keep
 * `source` and `destination` on the same filesystem.
 *
 * Throws if `source` doesn't exist or `destination`'s parent directory
 * is missing.
 */
export async function renameFile(
  source: string,
  destination: string,
): Promise<void> {
  await fsPromisesRename(source, destination)
}

/**
 * Set the file mode (permission bits). Used after writes where the
 * permission contract matters — credential files at `0o600`, scripts
 * at `0o755`, etc. Pair with {@link writeFile} or {@link copyFile}
 * which don't accept a mode option.
 *
 * @param path - Target file
 * @param mode - Octal permission bits (e.g. `0o600` for owner-read/write only)
 */
export async function chmodFile(path: string, mode: number): Promise<void> {
  await fsPromisesChmod(path, mode)
}

/**
 * Synchronous variant of {@link chmodFile}. Reserved for module-init paths
 * that need to set permission bits before any subsequent code runs — most
 * notably the SQLite database file in {@link getDb} which is created
 * synchronously and stores OAuth credentials at rest.
 *
 * @param path - Target file
 * @param mode - Octal permission bits (e.g. `0o600` for owner-read/write only)
 */
export function chmodFileSync(path: string, mode: number): void {
  nodeChmodSync(path, mode)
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
 * Bun-specific sentinel returned by `Bun.file(missing).lastModified` for
 * paths that don't exist (currently `2^52 - 1`). {@link lastModifiedMs}
 * translates this to `0` so callers can use `mtime > 0` as the
 * "file has been touched" test rather than having to know the sentinel.
 */
const BUN_FILE_MISSING_MTIME_SENTINEL = 2 ** 52 - 1

/**
 * Last-modified timestamp as milliseconds since epoch, matching
 * `fs.stat.mtimeMs`. Returns 0 for missing files — the underlying
 * `Bun.file(missing).lastModified` returns a `2^52 - 1` sentinel; we
 * translate it to 0 so callers can use the more grokkable `mtime > 0`
 * test for "this file has been touched."
 *
 * Returns `Promise<number>` for the same reason as {@link fileSize} —
 * keep room for an async implementation behind a stable contract.
 *
 * To convert to ISO: `new Date(await lastModifiedMs(path)).toISOString()`.
 */
export function lastModifiedMs(path: string): Promise<number> {
  const raw = Bun.file(path).lastModified
  return Promise.resolve(raw === BUN_FILE_MISSING_MTIME_SENTINEL ? 0 : raw)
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
 * Implementation note: uses `Bun.file(path).stat()` — verified in
 * Bun 1.3.14 to surface `ENOENT` through its catch path with a proper
 * `NodeJS.ErrnoException.code`. Earlier facade comments said otherwise;
 * that was stale (probably reflecting an older Bun release).
 */
export async function stat(path: string): Promise<StatResult | null> {
  try {
    const result = await Bun.file(path).stat()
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
 * @param directory - Directory to scan
 * @param pattern - Glob pattern, e.g. `'*.md'`
 */
export function globFiles(
  directory: string,
  pattern: string,
): AsyncIterable<string> {
  // Wrap to yield empty on ENOENT — matches the contract listEntries
  // provides for missing dirs. Without this, `Glob.scan()` throws when
  // consumption starts, which is asymmetric with the rest of the
  // directory-scanning ops.
  const inner = new Glob(pattern).scan(directory)
  return {
    [Symbol.asyncIterator](): AsyncIterator<string> {
      const iterator = inner[Symbol.asyncIterator]()
      return {
        async next(): Promise<IteratorResult<string>> {
          try {
            return await iterator.next()
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
              return { value: undefined, done: true }
            }
            throw err
          }
        },
      }
    },
  }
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
 * Returns an empty array if `directory` does not exist. Other errors
 * (permission denied, IO failure) propagate — callers handle them or
 * translate to their domain (e.g. 404 vs 500).
 *
 * Uses `node:fs/promises.readdir({ withFileTypes: true })` under the
 * hood because Bun has no equivalent shallow-list-with-types as of this
 * writing. Documented carve-out — see the module header.
 *
 * @param directory - Directory to list (must be a directory, not a file)
 * @returns Entries with `{ name, isDirectory }`. Empty if `directory` is missing.
 */
export async function listEntries(directory: string): Promise<DirEntry[]> {
  try {
    // encoding pin keeps the overload selection on string-named Dirents
    // rather than the Buffer-named variant tsc would otherwise pick.
    const entries = await readdir(directory, {
      withFileTypes: true,
      encoding: 'utf-8',
    })
    return entries.map((dirEntry) => ({
      name: dirEntry.name,
      isDirectory: dirEntry.isDirectory(),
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

// ─────────────────────────────────────────────────────────────────────
// Sync variants
//
// For sync-context callers: module-init paths (`db.ts`, `index.ts`
// startup checks), atomic-append hot paths (`appendFileSync` whose
// O_APPEND atomicity is a sync-syscall property), and low-level
// partial-read patterns that have no Bun equivalent today.
//
// These delegate to `node:fs.*Sync` directly. When Bun ships sync
// filesystem APIs, only this section changes — callers don't.
// ─────────────────────────────────────────────────────────────────────

/**
 * Sync variant of {@link readFile}. UTF-8 text only. Throws on missing.
 */
export function readFileSync(path: string): string {
  return nodeReadFileSync(path, 'utf-8')
}

/**
 * Sync variant of {@link readBytes}. Returns raw bytes; throws on missing.
 */
export function readBytesSync(path: string): Uint8Array {
  return new Uint8Array(nodeReadFileSync(path))
}

/**
 * Sync variant of {@link readBytesRange}. Open / read at offset /
 * close, returning at most `length` bytes (fewer if EOF is reached).
 *
 * This is the primitive for the `readTailBytes` and fork-backfill
 * patterns — single sync syscall sequence avoids the async tick cost
 * when the caller is already in sync context.
 */
export function readBytesRangeSync(
  path: string,
  offset: number,
  length: number,
): Uint8Array {
  const fd = nodeOpenSync(path, 'r')
  try {
    const buffer = new Uint8Array(length)
    const bytesRead = nodeReadSync(fd, buffer, 0, length, offset)
    return buffer.subarray(0, bytesRead)
  } finally {
    nodeCloseSync(fd)
  }
}

/**
 * Sync variant of {@link writeFile}. Creates or overwrites; throws if
 * the parent directory does not exist.
 */
export function writeFileSync(path: string, content: string): void {
  nodeWriteFileSync(path, content, 'utf-8')
}

/**
 * Sync variant of {@link writeBytes}. Writes raw bytes; creates or
 * overwrites.
 */
export function writeBytesSync(path: string, content: Uint8Array): void {
  nodeWriteFileSync(path, content)
}

/**
 * Sync atomic append. Under POSIX, `appendFileSync` opens with
 * `O_APPEND` and issues a single `write()` syscall — the kernel
 * guarantees that the entire payload lands contiguously at the
 * file's current end, even under concurrent writers. This is the
 * shape the dispatcher queue, the field-notes append-only log, and the
 * OTEL debug sink all rely on for correctness.
 *
 * Do NOT replace with the async {@link appendFile} for concurrent
 * appenders — see the atomicity note in the module header.
 */
export function appendFileSync(path: string, content: string): void {
  nodeAppendFileSync(path, content, 'utf-8')
}

/**
 * Sync variant of {@link exists}. Returns `true` for files or
 * directories (matches `fs.existsSync` semantics), `false` otherwise
 * (including permission errors).
 */
export function existsSync(path: string): boolean {
  return nodeExistsSync(path)
}

/**
 * Sync variant of {@link stat}. Returns `null` on ENOENT, throws on
 * other errors — same null-vs-throw discriminator as the async form.
 */
export function statSync(path: string): StatResult | null {
  try {
    const result = nodeStatSync(path)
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
 * Sync variant of {@link ensureDir}. Idempotent recursive mkdir.
 */
export function ensureDirSync(path: string): void {
  nodeMkdirSync(path, { recursive: true })
}

/**
 * Sync variant of {@link listEntries}. Returns `[]` if `directory` is
 * missing; throws on other errors.
 */
export function listEntriesSync(directory: string): DirEntry[] {
  try {
    // encoding pin keeps the overload selection on string-named Dirents
    // rather than the Buffer-named variant tsc would otherwise pick.
    const entries = nodeReaddirSync(directory, {
      withFileTypes: true,
      encoding: 'utf-8',
    })
    return entries.map((dirEntry) => ({
      name: dirEntry.name,
      isDirectory: dirEntry.isDirectory(),
    }))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
}

/**
 * Sync variant of {@link renameFile}. Atomic POSIX rename. Same
 * cross-filesystem caveat as the async form — renames across
 * filesystem boundaries fall back to copy+unlink and lose atomicity.
 */
export function renameFileSync(source: string, destination: string): void {
  nodeRenameSync(source, destination)
}
