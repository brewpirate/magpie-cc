import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chmodSync, writeFileSync } from 'node:fs'

import {
  copyFile,
  ensureDir,
  exists,
  fileSize,
  globFiles,
  lastModifiedMs,
  listEntries,
  readBytes,
  readFile,
  stat,
  unlink,
  writeFile,
} from '../src/fs'

/**
 * The facade is an integration boundary — it has no logic of its own
 * beyond delegating to Bun.file/Bun.write/Glob/mkdir. These tests pin
 * the *contract* the consuming code relies on (e.g. "writeFile creates
 * the file", "exists returns false for missing"), so a future swap of
 * the underlying implementation has a behavioural anchor.
 */
describe('@helios/core/fs', () => {
  let tmpRoot: string

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'helios-fs-test-'))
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
    // would need 1s+ and aren't targets for helios dev/CI.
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
    writeFileSync(path, expected)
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
    expect(result).not.toBeNull()
    if (result === null) return
    expect(result.size).toBe(5)
    expect(result.isDirectory).toBe(false)
    expect(result.mtimeMs).toBeGreaterThan(0)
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

  test('stat propagates non-ENOENT errors (permission denied)', async () => {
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
