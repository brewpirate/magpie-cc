import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  statSync as nodeStatSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  appendFile,
  appendFileSync,
  chmodFile,
  copyFile,
  ensureDir,
  ensureDirSync,
  exists,
  existsSync,
  fileSize,
  globFiles,
  lastModifiedMs,
  listEntries,
  listEntriesSync,
  readBytes,
  readBytesRange,
  readBytesRangeSync,
  readBytesSync,
  readFile,
  readFileSync,
  renameFile,
  renameFileSync,
  stat,
  type StatResult,
  statSync,
  unlink,
  writeBytes,
  writeBytesSync,
  writeFile,
  writeFileSync,
} from '../src/fs'

// The three EACCES cases in this file assert permission-denied behaviour by
// chmod-ing a directory to 0o000 and expecting the next access to fail with
// EACCES. Root (uid 0) bypasses Unix permission bits entirely, so that
// barrier never produces EACCES when the suite runs as root — e.g. inside a
// root CI or dev container. We skip exactly those three cases in that
// situation rather than weaken them: they stay fully active and continue to
// assert the real EACCES path for any unprivileged user, which is the only
// context where the permission semantics they pin can actually occur.
const isRunningAsRoot: boolean =
  typeof process.getuid === 'function' && process.getuid() === 0

/**
 * Asserts that a stat result describes a regular file of the given byte size.
 *
 * Replaces the identical six-line assertion block that the async `stat` and
 * sync `statSync` "regular file" tests each carried (the grandfathered
 * structural clone removed in #380 Phase 5). Both tests pin the same
 * {@link StatResult} contract — non-null, exact size, not a directory, a
 * positive mtime — so the contract lives in one place and a future field
 * change updates both call sites together. The `null` narrowing stays inside
 * the helper so each caller keeps a clean `StatResult | null` at its boundary.
 *
 * @param result - The value returned by `stat` / `statSync` (may be null).
 * @param expectedSizeInBytes - The exact file size the caller wrote.
 */
function assertRegularFileStat(
  result: StatResult | null,
  expectedSizeInBytes: number,
): void {
  expect(result).not.toBeNull()
  // Narrow for the field assertions below; the not-null expect above already
  // failed the test if this is hit, so the early return only satisfies the
  // type-checker.
  if (result === null) return
  expect(result.size).toBe(expectedSizeInBytes)
  expect(result.isDirectory).toBe(false)
  expect(result.mtimeMs).toBeGreaterThan(0)
}

/**
 * The facade is an integration boundary — it has no logic of its own
 * beyond delegating to Bun.file/Bun.write/Glob/mkdir. These tests pin
 * the *contract* the consuming code relies on (e.g. "writeFile creates
 * the file", "exists returns false for missing"), so a future swap of
 * the underlying implementation has a behavioural anchor.
 */
describe('@magpie/core/fs', () => {
  let tmpRoot: string

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'magpie-fs-test-'))
  })

  afterEach(() => {
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  test('writeFile + readFile round-trip preserves utf-8', async () => {
    const path = join(tmpRoot, 'note.txt')
    const content = 'helló — wörld 🌍'
    await writeFile(path, content)
    expect(await readFile(path)).toBe(content)
  })

  test('writeFile overwrites existing content', async () => {
    const path = join(tmpRoot, 'note.txt')
    await writeFile(path, 'first')
    await writeFile(path, 'second')
    expect(await readFile(path)).toBe('second')
  })

  test('exists returns true after writeFile, false after unlink', async () => {
    const path = join(tmpRoot, 'note.txt')
    expect(await exists(path)).toBe(false)
    await writeFile(path, 'x')
    expect(await exists(path)).toBe(true)
    await unlink(path)
    expect(await exists(path)).toBe(false)
  })

  test('exists returns false for a missing path', async () => {
    expect(await exists(join(tmpRoot, 'nope.txt'))).toBe(false)
  })

  test('exists returns true for a directory (matches existsSync)', async () => {
    const subdir = join(tmpRoot, 'sub')
    await ensureDir(subdir)
    expect(await exists(subdir)).toBe(true)
    // And for the root we created in beforeEach
    expect(await exists(tmpRoot)).toBe(true)
  })

  test('fileSize returns the byte count', async () => {
    const path = join(tmpRoot, 'sized.txt')
    await writeFile(path, 'abcde')
    expect(await fileSize(path)).toBe(5)
  })

  test('lastModifiedMs increases after a re-write', async () => {
    const path = join(tmpRoot, 'mtime.txt')
    await writeFile(path, 'a')
    const first = await lastModifiedMs(path)
    // Sleep 50ms — enough for ms-granularity filesystems (Linux ext4,
    // macOS APFS). Second-granularity filesystems (legacy HFS+, FAT32)
    // would need 1s+ and aren't targets for magpie dev/CI.
    await Bun.sleep(50)
    await writeFile(path, 'b')
    const second = await lastModifiedMs(path)
    expect(second).toBeGreaterThan(first)
  })

  test('globFiles yields matching names (relative, not absolute)', async () => {
    await writeFile(join(tmpRoot, 'a.md'), 'a')
    await writeFile(join(tmpRoot, 'b.md'), 'b')
    await writeFile(join(tmpRoot, 'c.txt'), 'c')
    const found: string[] = []
    for await (const name of globFiles(tmpRoot, '*.md')) {
      found.push(name)
    }
    found.sort()
    expect(found).toEqual(['a.md', 'b.md'])
  })

  test('ensureDir is idempotent — runs twice without throwing', async () => {
    const nested = join(tmpRoot, 'a', 'b', 'c')
    await ensureDir(nested)
    await ensureDir(nested)
    expect(await exists(join(nested, 'sentinel.txt'))).toBe(false)
    await writeFile(join(nested, 'sentinel.txt'), 'ok')
    expect(await exists(join(nested, 'sentinel.txt'))).toBe(true)
  })

  test('ensureDir creates missing parents', async () => {
    const deep = join(tmpRoot, 'x', 'y', 'z')
    await ensureDir(deep)
    // If the parent chain wasn't created, the write would throw ENOENT.
    await writeFile(join(deep, 'file.txt'), 'ok')
    expect(await readFile(join(deep, 'file.txt'))).toBe('ok')
  })

  test('unlink on a missing path rejects (caller can .catch if missing-is-fine)', async () => {
    const path = join(tmpRoot, 'never-existed.txt')
    let rejected = false
    try {
      await unlink(path)
    } catch {
      rejected = true
    }
    expect(rejected).toBe(true)
  })

  test('copyFile duplicates source content to destination', async () => {
    const sourcePath = join(tmpRoot, 'source.txt')
    const destinationPath = join(tmpRoot, 'destination.txt')
    await writeFile(sourcePath, 'snapshot')
    await copyFile(sourcePath, destinationPath)
    expect(await readFile(destinationPath)).toBe('snapshot')
    // Source must still be intact — copy, not move.
    expect(await readFile(sourcePath)).toBe('snapshot')
  })

  test('copyFile overwrites an existing destination', async () => {
    const sourcePath = join(tmpRoot, 'source.txt')
    const destinationPath = join(tmpRoot, 'destination.txt')
    await writeFile(sourcePath, 'new')
    await writeFile(destinationPath, 'old')
    await copyFile(sourcePath, destinationPath)
    expect(await readFile(destinationPath)).toBe('new')
  })

  test('readBytes returns raw bytes for binary content', async () => {
    const path = join(tmpRoot, 'binary.dat')
    // Mix of printable + NUL + high-byte values to confirm no UTF-8 decode
    const expected = new Uint8Array([0x00, 0x01, 0x7f, 0x80, 0xff, 0x0a, 0x41])
    writeBytesSync(path, expected)
    const actual = await readBytes(path)
    expect(actual).toBeInstanceOf(Uint8Array)
    expect(actual.length).toBe(expected.length)
    expect(Array.from(actual)).toEqual(Array.from(expected))
  })

  test('readBytes preserves newline boundaries for JSONL-style parsing', async () => {
    const path = join(tmpRoot, 'lines.jsonl')
    await writeFile(path, '{"a":1}\n{"b":2}\n')
    const bytes = await readBytes(path)
    const firstNewline = bytes.indexOf(0x0a)
    expect(firstNewline).toBe(7)
    const firstLine = new TextDecoder().decode(bytes.subarray(0, firstNewline))
    expect(firstLine).toBe('{"a":1}')
  })

  test('readBytes throws on missing file (caller can .catch)', async () => {
    const path = join(tmpRoot, 'never-existed.dat')
    let thrown = false
    try {
      await readBytes(path)
    } catch {
      thrown = true
    }
    expect(thrown).toBe(true)
  })

  test('stat returns mtimeMs, size, and isDirectory=false for a regular file', async () => {
    const path = join(tmpRoot, 'sized.txt')
    await writeFile(path, 'abcde')
    const result = await stat(path)
    assertRegularFileStat(result, 5)
  })

  test('stat returns isDirectory=true for a directory', async () => {
    const subdir = join(tmpRoot, 'sub')
    await ensureDir(subdir)
    const result = await stat(subdir)
    expect(result).not.toBeNull()
    if (result === null) return
    expect(result.isDirectory).toBe(true)
  })

  test('stat returns null for a missing path (ENOENT discriminator)', async () => {
    const result = await stat(join(tmpRoot, 'nope.txt'))
    expect(result).toBeNull()
  })

  test('listEntries returns files and subdirectories with entry-type flags', async () => {
    await writeFile(join(tmpRoot, 'flat.md'), 'a')
    await writeFile(join(tmpRoot, 'other.txt'), 'b')
    await ensureDir(join(tmpRoot, 'subdir'))
    const entries = await listEntries(tmpRoot)
    entries.sort((a, b) => a.name.localeCompare(b.name))
    expect(entries).toEqual([
      { name: 'flat.md', isDirectory: false },
      { name: 'other.txt', isDirectory: false },
      { name: 'subdir', isDirectory: true },
    ])
  })

  test('listEntries returns empty array for a missing directory', async () => {
    const entries = await listEntries(join(tmpRoot, 'does-not-exist'))
    expect(entries).toEqual([])
  })

  // ─── readBytesRange ────────────────────────────────────────────────

  test('readBytesRange returns the exact slice for a fully-in-range request', async () => {
    const path = join(tmpRoot, 'range.txt')
    await writeFile(path, 'abcdefghij')
    const bytes = await readBytesRange(path, 2, 4)
    expect(new TextDecoder().decode(bytes)).toBe('cdef')
  })

  test('readBytesRange clamps to file size when length exceeds remaining bytes', async () => {
    const path = join(tmpRoot, 'short.txt')
    await writeFile(path, 'abcdefghij')
    // Ask for 50 bytes starting at offset 7; only 3 bytes are available
    const bytes = await readBytesRange(path, 7, 50)
    expect(bytes.length).toBe(3)
    expect(new TextDecoder().decode(bytes)).toBe('hij')
  })

  test('readBytesRange offset past EOF returns empty bytes', async () => {
    const path = join(tmpRoot, 'past-eof.txt')
    await writeFile(path, 'abc')
    const bytes = await readBytesRange(path, 100, 10)
    expect(bytes.length).toBe(0)
  })

  // ─── appendFile (async — NOT atomic) ──────────────────────────────

  test('appendFile creates the file if missing and appends if present', async () => {
    const path = join(tmpRoot, 'log.txt')
    await appendFile(path, 'first\n')
    await appendFile(path, 'second\n')
    expect(await readFile(path)).toBe('first\nsecond\n')
  })

  // ─── writeBytes ───────────────────────────────────────────────────

  test('writeBytes + readBytes round-trip preserves arbitrary bytes', async () => {
    const path = join(tmpRoot, 'arbitrary.bin')
    const payload = new Uint8Array(256)
    for (let byte = 0; byte < 256; byte++) payload[byte] = byte
    await writeBytes(path, payload)
    const readBack = await readBytes(path)
    expect(readBack.length).toBe(256)
    expect(Array.from(readBack)).toEqual(Array.from(payload))
  })

  // ─── chmodFile ────────────────────────────────────────────────────

  test('chmodFile sets the file mode to the requested octal value', async () => {
    const path = join(tmpRoot, 'secret.txt')
    await writeFile(path, 'shh')
    await chmodFile(path, 0o600)
    const result = await stat(path)
    expect(result).not.toBeNull()
    if (result === null) return
    // mode bits include the type bits — mask to permission bits only.
    // Aliased nodeStatSync since the facade exports `statSync` with a
    // different signature (returns mtime/size/isDir, not raw .mode).
    const mode = nodeStatSync(path).mode & 0o777
    expect(mode).toBe(0o600)
  })

  // ─── renameFile ───────────────────────────────────────────────────

  test('renameFile moves source to destination and removes source path', async () => {
    const sourcePath = join(tmpRoot, 'before.txt')
    const destinationPath = join(tmpRoot, 'after.txt')
    await writeFile(sourcePath, 'payload')
    await renameFile(sourcePath, destinationPath)
    expect(await exists(sourcePath)).toBe(false)
    expect(await readFile(destinationPath)).toBe('payload')
  })

  // ─── Edge-case pins for previously-untested documented behavior ───

  test('writeFile auto-creates parent directories (Bun.write does an implicit mkdir -p)', async () => {
    const nestedPath = join(tmpRoot, 'does', 'not', 'exist', 'file.txt')
    await writeFile(nestedPath, 'payload')
    expect(await readFile(nestedPath)).toBe('payload')
  })

  test('fileSize returns 0 for a missing file (does not throw)', async () => {
    const size = await fileSize(join(tmpRoot, 'never-existed.txt'))
    expect(size).toBe(0)
  })

  test('lastModifiedMs returns 0 for a missing file (does not throw)', async () => {
    const mtime = await lastModifiedMs(join(tmpRoot, 'never-existed.txt'))
    expect(mtime).toBe(0)
  })

  test.skipIf(isRunningAsRoot)('exists returns false on EACCES (does not throw)', async () => {
    const restrictedDir = join(tmpRoot, 'no-access')
    await ensureDir(restrictedDir)
    const inside = join(restrictedDir, 'inside.txt')
    await writeFile(inside, 'x')
    chmodSync(restrictedDir, 0o000)
    try {
      const result = await exists(inside)
      expect(result).toBe(false)
    } finally {
      chmodSync(restrictedDir, 0o755)
    }
  })

  test('unlink on a directory rejects (use ensureDir cleanup tooling instead)', async () => {
    const dir = join(tmpRoot, 'a-dir')
    await ensureDir(dir)
    let thrown = false
    try {
      await unlink(dir)
    } catch {
      thrown = true
    }
    expect(thrown).toBe(true)
  })

  test('globFiles with recursive ** pattern yields nested files', async () => {
    await ensureDir(join(tmpRoot, 'a', 'b'))
    await writeFile(join(tmpRoot, 'top.md'), 'x')
    await writeFile(join(tmpRoot, 'a', 'mid.md'), 'y')
    await writeFile(join(tmpRoot, 'a', 'b', 'deep.md'), 'z')
    const found: string[] = []
    for await (const name of globFiles(tmpRoot, '**/*.md')) {
      found.push(name)
    }
    found.sort()
    expect(found).toEqual(['a/b/deep.md', 'a/mid.md', 'top.md'])
  })

  test('globFiles with no matches yields nothing (does not throw)', async () => {
    const found: string[] = []
    for await (const name of globFiles(tmpRoot, '*.nonexistent-extension')) {
      found.push(name)
    }
    expect(found).toEqual([])
  })

  test('globFiles on a missing directory yields nothing (does not throw)', async () => {
    const found: string[] = []
    for await (const name of globFiles(
      join(tmpRoot, 'missing-dir'),
      '*.md',
    )) {
      found.push(name)
    }
    expect(found).toEqual([])
  })

  test('listEntries on a path that is a file (not a dir) throws', async () => {
    const path = join(tmpRoot, 'not-a-dir.txt')
    await writeFile(path, 'x')
    let thrown = false
    try {
      await listEntries(path)
    } catch {
      thrown = true
    }
    expect(thrown).toBe(true)
  })

  test('readFile on an empty file returns the empty string', async () => {
    const path = join(tmpRoot, 'empty.txt')
    await writeFile(path, '')
    expect(await readFile(path)).toBe('')
  })

  // ─── Sync variants ────────────────────────────────────────────────

  test('readFileSync / writeFileSync round-trip', () => {
    const path = join(tmpRoot, 'sync.txt')
    writeFileSync(path, 'sync content')
    expect(readFileSync(path)).toBe('sync content')
  })

  test('readBytesSync returns Uint8Array of raw bytes', () => {
    const path = join(tmpRoot, 'sync.bin')
    writeBytesSync(path, new Uint8Array([1, 2, 3, 0xff]))
    const bytes = readBytesSync(path)
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(Array.from(bytes)).toEqual([1, 2, 3, 0xff])
  })

  test('readBytesRangeSync clamps to available bytes (parity with async form)', () => {
    const path = join(tmpRoot, 'sync-range.txt')
    writeFileSync(path, 'abcdefghij')
    const bytes = readBytesRangeSync(path, 5, 50)
    expect(bytes.length).toBe(5)
    expect(new TextDecoder().decode(bytes)).toBe('fghij')
  })

  test('appendFileSync atomically appends — multiple sequential calls accumulate', () => {
    const path = join(tmpRoot, 'sync-log.txt')
    appendFileSync(path, 'a\n')
    appendFileSync(path, 'b\n')
    appendFileSync(path, 'c\n')
    expect(readFileSync(path)).toBe('a\nb\nc\n')
  })

  test('existsSync returns true for files and directories, false for missing', async () => {
    const dir = join(tmpRoot, 'sync-dir')
    const filePath = join(dir, 'file.txt')
    await ensureDir(dir)
    writeFileSync(filePath, 'x')
    expect(existsSync(filePath)).toBe(true)
    expect(existsSync(dir)).toBe(true)
    expect(existsSync(join(tmpRoot, 'no-such-path'))).toBe(false)
  })

  test.skipIf(isRunningAsRoot)('statSync returns null on ENOENT, throws on other errors', async () => {
    expect(statSync(join(tmpRoot, 'never-existed.txt'))).toBeNull()

    const restrictedDir = join(tmpRoot, 'sync-restricted')
    await ensureDir(restrictedDir)
    const inside = join(restrictedDir, 'inside.txt')
    writeFileSync(inside, 'x')
    chmodSync(restrictedDir, 0o000)
    let thrown = false
    try {
      statSync(inside)
    } catch (err) {
      thrown = true
      expect((err as NodeJS.ErrnoException).code).toBe('EACCES')
    } finally {
      chmodSync(restrictedDir, 0o755)
    }
    expect(thrown).toBe(true)
  })

  test('statSync returns mtimeMs / size / isDirectory for a real entry', () => {
    const path = join(tmpRoot, 'sized-sync.txt')
    writeFileSync(path, 'abcde')
    const result = statSync(path)
    assertRegularFileStat(result, 5)
  })

  test('ensureDirSync is idempotent and creates missing parents', () => {
    const deep = join(tmpRoot, 'sync-x', 'sync-y', 'sync-z')
    ensureDirSync(deep)
    ensureDirSync(deep)
    writeFileSync(join(deep, 'sentinel.txt'), 'ok')
    expect(readFileSync(join(deep, 'sentinel.txt'))).toBe('ok')
  })

  test('listEntriesSync returns files + subdirectories with entry-type flags', () => {
    const dir = join(tmpRoot, 'sync-list')
    ensureDirSync(dir)
    writeFileSync(join(dir, 'flat.md'), 'a')
    ensureDirSync(join(dir, 'subdir'))
    const entries = listEntriesSync(dir)
    entries.sort((a, b) => a.name.localeCompare(b.name))
    expect(entries).toEqual([
      { name: 'flat.md', isDirectory: false },
      { name: 'subdir', isDirectory: true },
    ])
  })

  test('listEntriesSync returns empty array for a missing directory', () => {
    expect(listEntriesSync(join(tmpRoot, 'no-such-dir'))).toEqual([])
  })

  test('renameFileSync moves source to destination', () => {
    const sourcePath = join(tmpRoot, 'sync-before.txt')
    const destinationPath = join(tmpRoot, 'sync-after.txt')
    writeFileSync(sourcePath, 'payload')
    renameFileSync(sourcePath, destinationPath)
    expect(existsSync(sourcePath)).toBe(false)
    expect(readFileSync(destinationPath)).toBe('payload')
  })

  test.skipIf(isRunningAsRoot)('stat propagates non-ENOENT errors (permission denied)', async () => {
    // Make the tmpRoot itself unreadable so stat-ing a child path fails with
    // EACCES rather than ENOENT — proves the discriminator passes through.
    const restricted = join(tmpRoot, 'restricted')
    await ensureDir(restricted)
    await writeFile(join(restricted, 'inside.txt'), 'x')
    chmodSync(restricted, 0o000)
    let thrown = false
    try {
      await stat(join(restricted, 'inside.txt'))
    } catch (err) {
      thrown = true
      expect((err as NodeJS.ErrnoException).code).toBe('EACCES')
    } finally {
      // Restore so afterEach can rm the tmpRoot
      chmodSync(restricted, 0o755)
    }
    expect(thrown).toBe(true)
  })
})
