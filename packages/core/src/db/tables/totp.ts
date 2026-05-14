import { z } from 'zod'
import { createInsertSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `totp_sessions` table. Short-lived TOTP tokens used for
 * dashboard authentication. Pruned periodically based on `expires_at`.
 */
export const TotpSessionRowSchema = z.object({
  token: z.string(),
  created_at: z.iso.datetime(),
  expires_at: z.iso.datetime(),
})

export type TotpSessionRow = z.infer<typeof TotpSessionRowSchema>

export const TotpSessionRowInsertSchema =
  createInsertSchema(TotpSessionRowSchema)

export const CREATE_TOTP_SESSIONS_DDL = zodToSqliteDDL({
  table: 'totp_sessions',
  schema: TotpSessionRowSchema,
  primaryKey: ['token'],
})

export const TOTP_SESSIONS_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_totp_sessions_expires ON totp_sessions(expires_at)',
]
