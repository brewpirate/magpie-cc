/**
 * General-purpose inline duplication scanner.
 *
 * Usage:
 *   bun scripts/detect-duplication.ts 'resolve\(\w+, config\.barfDir\)'
 *   bun scripts/detect-duplication.ts 'resolve\(\w+, config\.\w+\)'
 *   bun scripts/detect-duplication.ts                          # runs built-in known patterns
 *
 * Scans all .ts files under packages/ for a regex pattern and reports
 * occurrences grouped by file. Use this to confirm a suspected duplication
 * before extracting a helper.
 *
 * Exit codes:
 *   0 — no duplication above threshold
 *   1 — duplication found
 */

import { Glob } from 'bun'

const THRESHOLD = 3
const TARGET_DIR = 'packages'

const KNOWN_PATTERNS: Array<{ label: string; pattern: string }> = [
  {
    label: 'resolve(cwd, config.*)',
    pattern: 'resolve\\(\\w+,\\s*config\\.\\w+\\)',
  },
  { label: "join(*, 'journals')", pattern: "join\\([^)]*'journals'" },
  { label: "join(*, 'streams')", pattern: "join\\([^)]*'streams'" },
  { label: "join(*, 'sessions')", pattern: "join\\([^)]*'sessions'" },
]

interface Match {
  file: string
  line: number
  text: string
}

async function scanPattern(
  pattern: string,
  label?: string,
): Promise<{ label: string; matches: Match[]; fileCount: number }> {
  const regex = new RegExp(pattern, 'g')
  const displayLabel = label ?? pattern
  const matches: Match[] = []
  const files = new Set<string>()

  const glob = new Glob(`${TARGET_DIR}/**/*.ts`)
  for await (const filePath of glob.scan('.')) {
    if (filePath.includes('node_modules') || filePath.includes('.test.'))
      continue

    const content = await Bun.file(filePath).text()
    const lines = content.split('\n')

    for (let index = 0; index < lines.length; index++) {
      if (regex.test(lines[index])) {
        matches.push({
          file: filePath,
          line: index + 1,
          text: lines[index].trim(),
        })
        files.add(filePath)
      }
      regex.lastIndex = 0
    }
  }

  return { label: displayLabel, matches, fileCount: files.size }
}

async function main(): Promise<void> {
  const userPattern = process.argv[2]
  let foundDuplication = false

  const patterns = userPattern
    ? [{ label: userPattern, pattern: userPattern }]
    : KNOWN_PATTERNS

  for (const { label, pattern } of patterns) {
    const result = await scanPattern(pattern, label)

    if (result.fileCount >= THRESHOLD) {
      foundDuplication = true
      console.log(
        `\x1b[33m[${result.matches.length} hits in ${result.fileCount} files]\x1b[0m ${result.label}`,
      )
      for (const match of result.matches.slice(0, 8)) {
        console.log(`  ${match.file}:${match.line}  ${match.text}`)
      }
      if (result.matches.length > 8) {
        console.log(`  ... and ${result.matches.length - 8} more`)
      }
      console.log()
    }
  }

  if (!foundDuplication) {
    console.log('\x1b[32mNo duplication above threshold.\x1b[0m')
  } else {
    console.log(
      'Patterns appearing in 3+ files should be extracted to a shared helper.',
    )
    process.exit(1)
  }
}

main()
