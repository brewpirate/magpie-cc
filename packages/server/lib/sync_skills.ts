import type { Database } from 'bun:sqlite'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { execWrite } from 'zqlite'
import { config } from '../config'
import { getDb } from '../db'

interface SkillEntry {
  name: string
  environment: string
  description: string | null
  path: string
  userInvocable: number
  scriptCount: number
  lastModified: string | null
}

function extractDescription(mdPath: string): string | null {
  try {
    const content = readFileSync(mdPath, 'utf8')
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
      .filter((l) => l.trim().length > 0)
    return lines[0]?.replace(/^#+\s*/, '').trim() ?? null
  } catch {
    return null
  }
}

function scanSkillsDir(dir: string, environment: string): SkillEntry[] {
  const entries: SkillEntry[] = []
  if (!existsSync(dir)) return entries

  let items: string[]
  try {
    items = readdirSync(dir)
  } catch {
    return entries
  }

  for (const item of items) {
    const itemPath = join(dir, item)
    let isDir = false
    let st: ReturnType<typeof statSync> | null = null
    try {
      st = statSync(itemPath)
      isDir = st.isDirectory()
    } catch {
      continue
    }

    if (!isDir) {
      // Flat .md skill file
      if (extname(item) !== '.md') continue
      const name = basename(item, '.md')
      if (name.startsWith('.')) continue
      const desc = extractDescription(itemPath)
      const userInvocable = desc !== null ? 1 : 0 // heuristic: has description
      entries.push({
        name,
        environment,
        description: desc,
        path: itemPath,
        userInvocable,
        scriptCount: 0,
        lastModified: st ? new Date(st.mtimeMs).toISOString() : null,
      })
    } else {
      // Skill directory — look for index.md or <name>.md
      const namedMd = existsSync(join(itemPath, `${item}.md`))
        ? join(itemPath, `${item}.md`)
        : null
      const mdFile = existsSync(join(itemPath, 'index.md'))
        ? join(itemPath, 'index.md')
        : namedMd

      const desc = mdFile ? extractDescription(mdFile) : null
      let scriptCount = 0
      try {
        scriptCount = readdirSync(itemPath).filter(
          (f) =>
            extname(f) === '.ts' ||
            extname(f) === '.py' ||
            extname(f) === '.sh',
        ).length
      } catch {}

      let lastMod: string | null = null
      try {
        const all = readdirSync(itemPath)
          .map((f) => statSync(join(itemPath, f)).mtimeMs)
          .filter((m) => !Number.isNaN(m))
        if (all.length) lastMod = new Date(Math.max(...all)).toISOString()
      } catch {}

      entries.push({
        name: item,
        environment,
        description: desc,
        path: itemPath,
        userInvocable: desc !== null ? 1 : 0,
        scriptCount,
        lastModified: lastMod,
      })
    }
  }
  return entries
}

export function syncSkills(db: Database): number {
  const home = homedir()
  const sources: Array<{ dir: string; env: string }> = [
    { dir: join(home, '.claude', 'skills'), env: 'ide:global' },
  ]

  // Also scan the project's own .claude/skills if CC_PROJECT_ROOT is set
  const projectRoot = config.projectRoot
  if (projectRoot) {
    sources.push({
      dir: join(projectRoot, '.claude', 'skills'),
      env: 'ide:project',
    })
  }

  const all: SkillEntry[] = []
  for (const { dir, env } of sources) {
    all.push(...scanSkillsDir(dir, env))
  }

  execWrite(db, () => {
    db.exec('DELETE FROM skills')
    // autonomy_level is omitted — the column DEFAULT 'review' (from
    // SkillRowSchema's z.enum(...).default('review')) takes over. Hard-coding
    // the literal here would silently drift if the row-schema default ever
    // changes.
    const stmt = db.prepare(`
      INSERT INTO skills (name, environment, description, path, user_invocable, script_count, last_modified)
      VALUES (?,?,?,?,?,?,?)
    `)
    for (const s of all) {
      stmt.run(
        s.name,
        s.environment,
        s.description,
        s.path,
        s.userInvocable,
        s.scriptCount,
        s.lastModified,
      )
    }
  })

  return all.length
}

// CLI entry
if (import.meta.main) {
  const db = getDb()
  const _n = syncSkills(db)

  process.exit(0)
}
