import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
})
