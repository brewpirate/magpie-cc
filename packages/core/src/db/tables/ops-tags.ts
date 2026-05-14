import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'

/**
 * Row schema for the `ops_tags` table. User-defined labels that can be
 * attached to sessions (and conceivably other entities later) via the
 * `ops_session_tags` bridge table.
 *
 * `slug` is the normalised lowercase form of `name` and is the deduplication
 * key — a POST with a duplicate slug returns the existing tag rather than
 * erroring. `color` is reserved for future UI use and is nullable until that
 * lands.
 */
export const OpsTagRowSchema = z.object({
  tag_id: z.string(),
  name: z.string(),
  slug: z.string(),
  color: z.string().nullable(),
  created_at: z.iso.datetime(),
})

export type OpsTagRow = z.infer<typeof OpsTagRowSchema>

export const OpsTagRowInsertSchema = createInsertSchema(OpsTagRowSchema)
export const OpsTagRowUpdateSchema = createUpdateSchema(OpsTagRowSchema).extend(
  {
    tag_id: z.string(),
  },
)

export const CREATE_OPS_TAGS_DDL = zodToSqliteDDL({
  table: 'ops_tags',
  schema: OpsTagRowSchema,
  primaryKey: ['tag_id'],
})

export const OPS_TAGS_INDEX_DDL = [
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_tags_slug ON ops_tags(slug)',
]
