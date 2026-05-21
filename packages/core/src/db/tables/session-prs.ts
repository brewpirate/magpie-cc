import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for `session_prs` — one row per unique pull request referenced
 * by a session's JSONL `pr-link` events. Issue #179.
 *
 * PR state (merged / open / draft / closed) is intentionally NOT stored: it
 * changes server-side over time, so caching it here would go stale. The UI
 * renders state-less `#NNN` pills linking to `pr_url`; state enrichment via
 * the GitHub API is a separate future enhancement. Composite PK prevents
 * duplicate (session, repo, number) rows.
 */
export const SessionPrRowSchema = z.object({
  session_id: z.string(),
  pr_repository: z.string(),
  pr_number: z.number().int(),
  // Plain string at the storage layer — `zodToSqliteDDL` maps ZodString
  // → TEXT and doesn't understand `z.url()`. The http(s) protocol guard
  // lives on the API projection (`SessionPrSchema`), which is what feeds
  // the rendered anchor href.
  pr_url: z.string(),
  first_seen_at: z.iso.datetime(),
})

export type SessionPrRow = z.infer<typeof SessionPrRowSchema>

export const SessionPrRowInsertSchema = createInsertSchema(SessionPrRowSchema)

export const CREATE_SESSION_PRS_DDL = zodToSqliteDDL({
  table: 'session_prs',
  schema: SessionPrRowSchema,
  primaryKey: ['session_id', 'pr_repository', 'pr_number'],
})

export const SESSION_PRS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_session_prs_session ON session_prs(session_id)',
]
