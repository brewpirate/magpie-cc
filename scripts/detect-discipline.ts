/**
 * Grep-gate for the un-lintable rules in `.claude/rules/`.
 *
 * Biome 2.4.14 doesn't ship `noTodoComments`, `useTsdoc`, or any rule that
 * recognises commented-out code, so the project rules around no-TODO,
 * no-`@ts-ignore`, and no-commented-out-code can't be lint-gated. This
 * scanner is the cheapest possible substitute: scan committed source for the
 * exact tokens we forbid, and fail the build if any are present.
 *
 * Tracked patterns:
 *
 * - `// TODO` / `// FIXME` / `// HACK` (and block-comment variants) — per
 *   `agent-discipline.md` "No TODOs in Delivered Code". If the work isn't
 *   done, file a follow-up issue, don't leave a breadcrumb.
 *
 * - `@ts-ignore` — per `typescript-patterns.md`. Use `@ts-expect-error` with
 *   a justification instead; that form fails the build when the underlying
 *   error is fixed, which is exactly the closure we want.
 *
 * Out of scope: commented-out code. The heuristic for "this comment is dead
 * code" (versus "this comment explains code") is too fuzzy to gate on. The
 * project rule remains review-only.
 *
 * Exit codes:
 *   0 — clean
 *   1 — at least one match (each match is printed with file:line)
 */

import { Glob } from 'bun'

const TARGET_DIR = 'packages'
const FILE_GLOB = `${TARGET_DIR}/**/*.{ts,tsx}`

interface Pattern {
  label: string
  /** Regex compiled per-line. Match anywhere; report first match per line. */
  regex: RegExp
  /** Recommended replacement / action for the next contributor. */
  guidance: string
  /**
   * Optional file-path filter. If set, the pattern only fires on files
   * whose path matches this regex. Used for rules that only apply within
   * a single package's source (e.g. the `@/` alias rule in `dashboard/src/`).
   */
  appliesTo?: RegExp
}

const PATTERNS: Pattern[] = [
  {
    label: 'TODO/FIXME/HACK comment',
    // Three comment-marker forms:
    //   `// TODO`                  — single-line
    //   `/* TODO`                  — block-comment opener
    //   `^   * TODO`               — block-comment continuation (anchored to
    //                                start-of-line so `multiply * TODO` doesn't
    //                                false-positive)
    regex: /(?:^\s*\*|\/\/|\/\*)\s*(?:TODO|FIXME|HACK)\b/,
    guidance:
      'File a follow-up issue with the unfinished work. See agent-discipline.md.',
  },
  {
    label: '@ts-ignore directive',
    regex: /@ts-ignore\b/,
    guidance:
      'Use `@ts-expect-error <reason>` instead — it fails when the underlying error is fixed. See typescript-patterns.md.',
  },
  {
    label: 'cross-directory relative import in dashboard/src — use @/ alias',
    // Two forms covered:
    //   Single-line:  `import { X } from '../path'`  or  `import '../styles.css'`
    //   Multi-line continuation:  `} from '../path'`  (when the import statement
    //     spans multiple lines with each named symbol on its own line — Biome
    //     formats long named-import lists this way)
    // Same-directory `'./sibling'` is fine (only the `..` form is banned).
    regex: /^\s*(?:import\b[^'"]*|\}\s*from\s+)['"]\.\.\//,
    guidance:
      "Replace `../path/to/X` with `@/path/to/X`. The dashboard package configures the `@/` alias for `packages/dashboard/src/`. See imports-and-modules.md.",
    appliesTo: /^packages\/dashboard\/src\//,
  },
]

interface Match {
  file: string
  line: number
  text: string
  pattern: Pattern
}

async function scan(): Promise<Match[]> {
  const matches: Match[] = []
  const glob = new Glob(FILE_GLOB)
  for await (const filePath of glob.scan('.')) {
    if (
      filePath.includes('node_modules') ||
      filePath.includes('.test.') ||
      // Scripts dir is tooling — same exemption as detect-duplication.ts.
      filePath.includes('/scripts/') ||
      // Generated files are rewritten by tooling each build.
      filePath.endsWith('.gen.ts') ||
      filePath.endsWith('.gen.tsx')
    )
      continue

    const content = await Bun.file(filePath).text()
    const lines = content.split('\n')
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]
      for (const pattern of PATTERNS) {
        if (pattern.appliesTo && !pattern.appliesTo.test(filePath)) continue
        if (pattern.regex.test(line)) {
          matches.push({
            file: filePath,
            line: index + 1,
            text: line.trim(),
            pattern,
          })
          break
        }
      }
    }
  }
  return matches
}

async function main(): Promise<void> {
  const matches = await scan()

  if (matches.length === 0) {
    console.log('\x1b[32mNo discipline violations.\x1b[0m')
    return
  }

  const byLabel = new Map<string, Match[]>()
  for (const match of matches) {
    const bucket = byLabel.get(match.pattern.label) ?? []
    bucket.push(match)
    byLabel.set(match.pattern.label, bucket)
  }

  for (const [label, hits] of byLabel) {
    const pattern = hits[0].pattern
    console.log(
      `\x1b[33m[${hits.length} ${hits.length === 1 ? 'hit' : 'hits'}]\x1b[0m ${label}`,
    )
    for (const hit of hits.slice(0, 8)) {
      console.log(`  ${hit.file}:${hit.line}  ${hit.text}`)
    }
    if (hits.length > 8) {
      console.log(`  ... and ${hits.length - 8} more`)
    }
    console.log(`  → ${pattern.guidance}`)
    console.log()
  }

  process.exit(1)
}

main()
