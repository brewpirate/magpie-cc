import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL, zSqliteBool } from 'zqlite'

/**
 * Row schema for `session_git_branches` — one row per unique `gitBranch`
 * value observed in a session's JSONL events. Issue #178.
 *
 * The existing `sessions.git_branch` column continues to hold the
 * "last-active" branch (matches what the user's terminal showed at session
 * end, drives sorting and filtering); this table is the full multi-branch
 * history. Composite PK prevents duplicate (session, branch) pairs;
 * `is_last_active` is set on the row whose `git_branch` matches
 * `sessions.git_branch` at upsert time.
 */
export const SessionGitBranchRowSchema = z.object({
  session_id: z.string(),
  git_branch: z.string(),
  first_seen_at: z.iso.datetime(),
  last_seen_at: z.iso.datetime(),
  is_last_active: zSqliteBool(0),
})

export type SessionGitBranchRow = z.infer<typeof SessionGitBranchRowSchema>

export const SessionGitBranchRowInsertSchema = createInsertSchema(
  SessionGitBranchRowSchema,
)

export const CREATE_SESSION_GIT_BRANCHES_DDL = zodToSqliteDDL({
  table: 'session_git_branches',
  schema: SessionGitBranchRowSchema,
  primaryKey: ['session_id', 'git_branch'],
})

export const SESSION_GIT_BRANCHES_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_session_git_branches_session ON session_git_branches(session_id)',
]
