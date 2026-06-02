import { exists, listEntries, readFile, stat } from '@helios/core/fs'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { z } from 'zod'
import { defineWrite, execWrite, type SqliteAdapter } from 'zqlite'
import { config } from '../config'
import { getDb } from '../db'

/**
 * One scanned skill, in the shape the `skills` table upsert expects. This is a
 * scan-intermediate (camelCase) rather than a row schema — {@link syncSkills}
 * maps it to the snake_case insert params before writing.
 */
interface SkillEntry {
  name: string
  environment: string
  description: string | null
  path: string
  userInvocable: number
  scriptCount: number
  lastModified: string | null
}

/**
 * Pulls a one-line description for a skill out of its markdown file. Prefers a
 * `description:` field in YAML frontmatter; falls back to the first non-empty
 * content line (with any leading `#` heading markers stripped). Returns null
 * when the file can't be read or has no usable text — the caller treats a null
 * description as "not user-invocable".
 */
async function extractDescription(mdPath: string): Promise<string | null> {
  let content: string
  try {
    content = await readFile(mdPath)
  } catch {
    return null
  }
  // Look for YAML frontmatter description field
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (fmMatch) {
    const desc = fmMatch[1]?.match(/description:\s*(.+)/)?.[1]?.trim()
    if (desc) return desc
  }
  // Fall back to first non-empty line after any frontmatter
  const lines = content
    .replace(/^---[\s\S]*?---\n/, '')
    .split('\n')
    .filter((line) => line.trim().length > 0)
  return lines[0]?.replace(/^#+\s*/, '').trim() ?? null
}

/**
 * Walks one skills directory (global or per-project) and returns a
 * {@link SkillEntry} per skill it finds. Handles both flat `.md` skill files
 * and skill subdirectories (preferring `index.md`, then `<name>.md`). Returns
 * an empty array for a missing directory so the caller can scan optional
 * sources without an existence pre-check.
 */
async function scanSkillsDir(
  directory: string,
  environment: string,
): Promise<SkillEntry[]> {
  const entries: SkillEntry[] = []
  // listEntries returns [] for a missing dir, so no separate existence
  // check is needed. We don't trust its per-entry `isDirectory` flag
  // here: Dirent.isDirectory() reflects the link-itself's type (false
  // for a symlink-to-dir), and the pre-migration code stat'd through
  // links via `statSync`. Per-entry `stat()` below preserves that.
  const items = await listEntries(directory)

  for (const item of items) {
    const itemPath = join(directory, item.name)
    const itemStat = await stat(itemPath)
    if (!itemStat) continue // broken symlink, removed mid-scan, etc.

    if (!itemStat.isDirectory) {
      // Flat .md skill file
      if (extname(item.name) !== '.md') continue
      const name = basename(item.name, '.md')
      if (name.startsWith('.')) continue
      const description = await extractDescription(itemPath)
      const userInvocable = description !== null ? 1 : 0 // heuristic: has description
      entries.push({
        name,
        environment,
        description,
        path: itemPath,
        userInvocable,
        scriptCount: 0,
        lastModified: new Date(itemStat.mtimeMs).toISOString(),
      })
      continue
    }

    // Skill directory — look for index.md or <name>.md
    const namedMdPath = join(itemPath, `${item.name}.md`)
    const indexMdPath = join(itemPath, 'index.md')
    const namedMdExists = await exists(namedMdPath)
    const indexMdExists = await exists(indexMdPath)
    // Preference order: index.md → <name>.md → none. Flattened from a
    // nested ternary to satisfy biome/noNestedTernary.
    let mdFile: string | null = null
    if (indexMdExists) {
      mdFile = indexMdPath
    } else if (namedMdExists) {
      mdFile = namedMdPath
    }

    const description = mdFile ? await extractDescription(mdFile) : null

    const skillEntries = await listEntries(itemPath)
    let scriptCount = 0
    const mtimes: number[] = []
    for (const entry of skillEntries) {
      const entryStat = await stat(join(itemPath, entry.name))
      if (!entryStat) continue
      if (
        !entryStat.isDirectory &&
        (extname(entry.name) === '.ts' ||
          extname(entry.name) === '.py' ||
          extname(entry.name) === '.sh')
      ) {
        scriptCount++
      }
      if (!Number.isNaN(entryStat.mtimeMs)) {
        mtimes.push(entryStat.mtimeMs)
      }
    }
    const lastModified =
      mtimes.length > 0 ? new Date(Math.max(...mtimes)).toISOString() : null

    entries.push({
      name: item.name,
      environment,
      description,
      path: itemPath,
      userInvocable: description !== null ? 1 : 0,
      scriptCount,
      lastModified,
    })
  }
  return entries
}

const InsertSkillParamsSchema = z.object({
  name: z.string(),
  environment: z.string(),
  description: z.string().nullable(),
  path: z.string(),
  user_invocable: z.number(),
  script_count: z.number(),
  last_modified: z.iso.datetime().nullable(),
})

/**
 * Walks the global + per-project Claude Code skills directories, parses
 * each skill's `SKILL.md` frontmatter, and upserts a row into the
 * `skills` table. Returns the count of skills processed. Called from
 * the background sync loop so the dashboard's Skills page stays in sync
 * with on-disk additions without a server restart.
 */
export async function syncSkills(db: SqliteAdapter): Promise<number> {
  const home = homedir()
  const sources: Array<{ directory: string; env: string }> = [
    { directory: join(home, '.claude', 'skills'), env: 'ide:global' },
  ]

  // Also scan the project's own .claude/skills if CC_PROJECT_ROOT is set
  const projectRoot = config.projectRoot
  if (projectRoot) {
    sources.push({
      directory: join(projectRoot, '.claude', 'skills'),
      env: 'ide:project',
    })
  }

  const all: SkillEntry[] = []
  for (const { directory, env } of sources) {
    all.push(...(await scanSkillsDir(directory, env)))
  }

  const deleteAllSkills = defineWrite({
    db,
    params: z.object({}),
    sql: 'DELETE FROM skills',
  })

  // autonomy_level is omitted from the INSERT — the column DEFAULT 'review'
  // (from SkillRowSchema's z.enum(...).default('review')) takes over.
  // Hard-coding the literal here would silently drift if the row-schema
  // default ever changes.
  const insertSkill = defineWrite({
    db,
    params: InsertSkillParamsSchema,
    sql: `
      INSERT INTO skills (name, environment, description, path, user_invocable, script_count, last_modified)
      VALUES ($name, $environment, $description, $path, $user_invocable, $script_count, $last_modified)
    `,
  })

  execWrite(db, () => {
    deleteAllSkills.run({})
    for (const skill of all) {
      insertSkill.run({
        name: skill.name,
        environment: skill.environment,
        description: skill.description,
        path: skill.path,
        user_invocable: skill.userInvocable,
        script_count: skill.scriptCount,
        last_modified: skill.lastModified,
      })
    }
  })

  return all.length
}

// CLI entry
if (import.meta.main) {
  const db = getDb()
  const _n = await syncSkills(db)

  process.exit(0)
}
