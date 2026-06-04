/**
 * Shared DB seeders for server route/lib tests. Each seeder INSERTs fixture
 * rows into a caller-supplied in-memory `db` (the dependency-injection seam —
 * `db` is the primary injectable per `dependency-injection.md`). These replace
 * the hand-rolled `db.prepare(...).run(...)` INSERT blocks that were
 * copy-pasted verbatim across the route tests; the table shape is the shared
 * knowledge, so a column rename or default change lands in one place here
 * instead of every test that seeds the table.
 *
 * Raw `db.prepare(...)` is intentional and allowed in tests
 * (per `database-access.md`'s test carve-out) — these mirror the existing
 * in-test insert style rather than introducing a zqlite write handle.
 */

import type { Database } from 'bun:sqlite'
import { randomUUID } from 'node:crypto'
import { statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execWrite } from 'zqlite'
import { syncSessions } from '../lib/sync_sessions'


// The default model id used in synthetic assistant JSONL events across the
// sync_sessions tests. Centralised so a model rename touches one line.
const DEFAULT_ASSISTANT_MODEL = 'claude-opus-4-7'

// The synced_at timestamp stamped on a pre-seeded ("already synced") session
// row. Any value works as long as it's a valid ISO timestamp; the sync tests
// only assert on the columns they backfill, not on synced_at.
const STALE_SESSION_SYNCED_AT = '2024-01-01T10:00:02.000Z'


/**
 * Insert a single valid `ops_tasks` row and return its `task_id`. Replaces the
 * `INSERT INTO ops_tasks (...) VALUES (...)` block repeated across the tasks
 * route tests for the cancel / delete / status fixtures.
 *
 * @param opts.db - The in-memory database to seed.
 * @param opts.status - The task status (e.g. `'completed'`, `'running'`).
 * @param opts.title - Row title; defaults to `'Task'`.
 * @param opts.prompt - Row prompt; defaults to `'x'`.
 * @param opts.taskId - Explicit task id; defaults to a fresh UUID.
 * @returns The `task_id` of the inserted row.
 */
export function seedTask(opts: {
  db: Database
  status: string
  title?: string
  prompt?: string
  taskId?: string
}): string {
  const { db, status } = opts
  const title = opts.title ?? 'Task'
  const prompt = opts.prompt ?? 'x'
  const taskId = opts.taskId ?? randomUUID()
  db.prepare(`
    INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(taskId, title, prompt, status, new Date().toISOString())
  return taskId
}


/**
 * Insert an `ops_tasks` row whose `status` is NOT in the TaskSchema enum,
 * suspending CHECK enforcement so the insert succeeds. Mirrors a stale row
 * left over from a renamed enum on a pre-CHECK-constraint deployment, which the
 * route's Zod parse must still reject at read time. Replaces the
 * PRAGMA-suspend + bad-INSERT block duplicated between the two "GET 500 when a
 * row violates the schema" tests.
 *
 * @param opts.db - The in-memory database to seed.
 * @param opts.taskId - Explicit task id; defaults to a fresh UUID.
 * @returns The `task_id` of the inserted invalid row.
 */
export function seedInvalidTaskRow(opts: {
  db: Database
  taskId?: string
}): string {
  const { db } = opts
  const taskId = opts.taskId ?? randomUUID()
  db.prepare('PRAGMA ignore_check_constraints = 1').run()
  db.prepare(`
    INSERT INTO ops_tasks (task_id, title, prompt, status, created_at)
    VALUES (?, 'Bad', 'x', 'totally_not_a_real_status', ?)
  `).run(taskId, new Date().toISOString())
  db.prepare('PRAGMA ignore_check_constraints = 0').run()
  return taskId
}


/**
 * Build the JSON string for a single synthetic `assistant` JSONL event with a
 * `message.usage` block. Replaces the verbatim
 * `JSON.stringify({ type: "assistant", timestamp, message: { model, usage: {...} } })`
 * object that recurs throughout the sync_sessions tests — the assistant event
 * *shape* (which usage keys the parser reads) is the shared knowledge.
 *
 * @param opts.timestamp - The event ISO timestamp.
 * @param opts.inputTokens - `usage.input_tokens`; defaults to 1.
 * @param opts.outputTokens - `usage.output_tokens`; defaults to 0.
 * @param opts.gitBranch - Optional `gitBranch` field to include.
 * @param opts.cwd - Optional `cwd` field to include.
 * @returns The `JSON.stringify`-ed event line.
 */
export function assistantUsageLine(opts: {
  timestamp: string
  inputTokens?: number
  outputTokens?: number
  gitBranch?: string
  cwd?: string
}): string {
  const { timestamp, gitBranch, cwd } = opts
  const inputTokens = opts.inputTokens ?? 1
  const outputTokens = opts.outputTokens ?? 0
  const event: {
    type: 'assistant'
    timestamp: string
    gitBranch?: string
    cwd?: string
    message: {
      model: string
      usage: {
        input_tokens: number
        output_tokens: number
        cache_read_input_tokens: number
        cache_creation_input_tokens: number
      }
    }
  } = {
    type: 'assistant',
    timestamp,
    message: {
      model: DEFAULT_ASSISTANT_MODEL,
      usage: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    },
  }
  if (gitBranch !== undefined) {
    event.gitBranch = gitBranch
  }
  if (cwd !== undefined) {
    event.cwd = cwd
  }
  return JSON.stringify(event)
}


/**
 * Write the given JSONL event lines to `<projDir>/<sessionId>.jsonl` (joined by
 * newlines) and then run a full `syncSessions(db)` pass. Replaces the
 * `writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n")); await syncSessions(db);`
 * idiom that opens nearly every end-to-end sync test — the on-disk filename
 * convention (`<sessionId>.jsonl` under the projects dir) is the shared
 * knowledge.
 *
 * @param opts.db - The database `syncSessions` writes into.
 * @param opts.projDir - The project directory that holds the session's JSONL.
 * @param opts.sessionId - The session id; also the JSONL file's basename.
 * @param opts.lines - The JSONL event lines, written joined by newlines.
 */
export async function writeJsonlAndSync(opts: {
  db: Database
  projDir: string
  sessionId: string
  lines: string[]
}): Promise<void> {
  const { db, projDir, sessionId, lines } = opts
  writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join('\n'))
  await syncSessions(db)
}


/**
 * Read the `session_git_branches` rows for a session, ordered by branch name.
 * Replaces the
 * `db.prepare("SELECT git_branch, is_last_active FROM session_git_branches ... ORDER BY git_branch").all(...) as Array<{...}>`
 * read-and-cast block duplicated across the git-branch sync tests.
 *
 * @param opts.db - The database to read from.
 * @param opts.sessionId - The session whose branch rows to read.
 * @returns The branch rows ordered by `git_branch`.
 */
export function readGitBranchActivity(opts: {
  db: Database
  sessionId: string
}): Array<{ git_branch: string; is_last_active: number }> {
  const { db, sessionId } = opts
  return db
    .prepare(
      'SELECT git_branch, is_last_active FROM session_git_branches WHERE session_id = ? ORDER BY git_branch',
    )
    .all(sessionId) as Array<{ git_branch: string; is_last_active: number }>
}


/**
 * Read the four lifecycle counters off a `sessions` row. Replaces the
 * `db.prepare("SELECT resume_count, compact_count, clear_count, lifecycle_scanned ...").get(...) as {...}`
 * read-and-cast block duplicated across the lifecycle-count sync tests — the
 * column set and its row shape are the shared knowledge.
 *
 * @param opts.db - The database to read from.
 * @param opts.sessionId - The session whose counters to read.
 * @returns The four lifecycle counters as a typed row.
 */
export function readLifecycleCounts(opts: {
  db: Database
  sessionId: string
}): {
  resume_count: number
  compact_count: number
  clear_count: number
  lifecycle_scanned: number
} {
  const { db, sessionId } = opts
  return db
    .prepare(
      'SELECT resume_count, compact_count, clear_count, lifecycle_scanned FROM sessions WHERE session_id = ?',
    )
    .get(sessionId) as {
    resume_count: number
    compact_count: number
    clear_count: number
    lifecycle_scanned: number
  }
}


/**
 * Build the JSON string for a single synthetic `attachment` JSONL event
 * carrying a `SessionStart` hook. Replaces the verbatim
 * `JSON.stringify({ type: "attachment", timestamp, attachment: { hookEvent: "SessionStart", hookName } })`
 * object that recurs across the lifecycle-count sync tests — the attachment /
 * hook event *shape* is the shared knowledge.
 *
 * @param opts.timestamp - The event ISO timestamp.
 * @param opts.hookName - The `attachment.hookName` (e.g.
 *   `'SessionStart:resume'`, `'SessionStart:compact'`, `'SessionStart:clear'`).
 * @returns The `JSON.stringify`-ed event line.
 */
export function sessionStartHookLine(opts: {
  timestamp: string
  hookName: string
}): string {
  const { timestamp, hookName } = opts
  return JSON.stringify({
    type: 'attachment',
    timestamp,
    attachment: { hookEvent: 'SessionStart', hookName },
  })
}


/**
 * Pre-seed an "already synced" session: a zero-token `sessions` row plus a
 * `jsonl_offsets` row whose offset points at the current EOF of `jsonlPath`,
 * so a subsequent `syncSessions(db)` treats the file as unchanged (the
 * backfill / self-extinguishing-gate scenarios). Replaces the
 * `statSync` + `execWrite(INSERT sessions ... + INSERT jsonl_offsets ...)`
 * block copy-pasted across the sync_sessions backfill tests — the
 * sessions/jsonl_offsets column shapes are the shared knowledge.
 *
 * Some backfill tests pre-set extra columns on the `sessions` row (e.g. an
 * existing `git_branch`, a populated fork lineage, or `prs_scanned = 1`) to
 * model the specific pre-migration state under test. Pass those through
 * `extraColumns`; they are appended to the base zero-value INSERT so the shared
 * statSync + execWrite + jsonl_offsets skeleton stays in one place while each
 * test still controls its own divergent columns.
 *
 * @param opts.db - The in-memory database to seed.
 * @param opts.sessionId - The session id for both rows.
 * @param opts.jsonlPath - The on-disk JSONL file; `statSync` reads its size and
 *   mtime so the offset row lands at EOF.
 * @param opts.extraColumns - Optional extra `sessions` columns to set on the
 *   seeded row, keyed by column name. The keys are interpolated directly into
 *   the INSERT's column list (SQLite cannot parameterise identifiers), so they
 *   MUST be trusted, hardcoded column-name literals — never user-supplied
 *   input. All current callers pass string literals. Values, by contrast, are
 *   bound as parameters: strings as text, numbers as integers.
 */
export function seedStaleSyncedSession(opts: {
  db: Database
  sessionId: string
  jsonlPath: string
  extraColumns?: Record<string, string | number>
}): void {
  const { db, sessionId, jsonlPath } = opts
  const extraColumns = opts.extraColumns ?? {}
  const stat = statSync(jsonlPath)
  // Build the column + placeholder lists from the fixed base plus any extra
  // columns the test asked for, so the INSERT stays a single parameterised
  // statement regardless of which divergent columns this scenario needs.
  // Note: only the column NAMES are interpolated (SQLite can't parameterise
  // identifiers) — these come from trusted hardcoded literals in the callers,
  // never user input; the column VALUES are always bound as `?` parameters.
  const extraColumnNames = Object.keys(extraColumns)
  const extraColumnList = extraColumnNames.map((columnName) => `, ${columnName}`).join('')
  const extraPlaceholders = extraColumnNames.map(() => ', ?').join('')
  const extraValues = extraColumnNames.map((columnName) => extraColumns[columnName] as string | number)
  execWrite(db, () => {
    db.prepare(
      `INSERT INTO sessions (session_id, source, synced_at, total_tokens, effective_tokens, input_tokens, output_tokens, cache_read_tokens, cache_create_tokens, error_count, rate_limit_hit${extraColumnList})
       VALUES (?, 'ide', '${STALE_SESSION_SYNCED_AT}', 0, 0, 0, 0, 0, 0, 0, 0${extraPlaceholders})`,
    ).run(sessionId, ...extraValues)
    db.prepare(
      'INSERT INTO jsonl_offsets (path, offset, mtime, session_id) VALUES (?, ?, ?, ?)',
    ).run(jsonlPath, stat.size, stat.mtimeMs, sessionId)
  })
}
