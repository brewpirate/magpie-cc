import { z } from 'zod'
import {
  createInsertSchema,
  createUpdateSchema,
  zodToSqliteDDL,
  zSqliteBool,
} from 'zqlite'
import { PageDefaultsSchema, PageManifestEntrySchema } from './dashboard-pages'

/**
 * The `page_templates` table: named, reusable layout bundles (#338 Slice 5).
 * A template is "a page layout that isn't bound to a `page_id`" — it captures
 * a `manifest` + `page_defaults` so a new page can be stamped out from it.
 *
 * Two tiers, both in this one table:
 * - **Built-in** (`is_builtin: 1`) — presets seeded by migration (a useful
 *   starting point for a new page).
 * - **User-saved** (`is_builtin: 0`) — "Save this page as a template" snapshots
 *   the current page's layout into a new row.
 *
 * A template's `manifest` is the SAME {@link PageManifestEntrySchema} a page
 * stores (`dashboard_pages`) — the single layout schema reused, not a parallel
 * one. Creating a page from a template COPIES these columns into the new page
 * row (a snapshot, not a live link).
 */
export const PageTemplateRowSchema = z.object({
  template_id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  // 0/1 INTEGER in SQLite; true for shipped presets, false for user-saved.
  is_builtin: zSqliteBool(0),
  manifest: z.string(),
  page_defaults: z.string(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
})

export type PageTemplateRow = z.infer<typeof PageTemplateRowSchema>

/**
 * Template metadata WITHOUT the heavy JSON columns — the shape the
 * "new page from template" picker lists. Includes `is_builtin` so the UI can
 * group built-in presets vs the user's saved templates.
 */
export const PageTemplateMetaSchema = PageTemplateRowSchema.omit({
  manifest: true,
  page_defaults: true,
})

export type PageTemplateMeta = z.infer<typeof PageTemplateMetaSchema>

/** List response: template metadata. */
export const PageTemplatesListResponseSchema = z.array(PageTemplateMetaSchema)

export type PageTemplatesListResponse = z.infer<
  typeof PageTemplatesListResponseSchema
>

/**
 * A single template with its JSON columns PARSED. The `omit().extend()` IS the
 * derivation from {@link PageTemplateRowSchema} (replacing the TEXT columns with
 * their parsed structures) — not a parallel declaration.
 */
export const PageTemplateResponseSchema = PageTemplateRowSchema.omit({
  manifest: true,
  page_defaults: true,
}).extend({
  manifest: z.array(PageManifestEntrySchema),
  page_defaults: PageDefaultsSchema,
})

export type PageTemplateResponse = z.infer<typeof PageTemplateResponseSchema>

export const PageTemplateRowInsertSchema = createInsertSchema(
  PageTemplateRowSchema,
)
export const PageTemplateRowUpdateSchema = createUpdateSchema(
  PageTemplateRowSchema,
).extend({
  template_id: z.string(),
})

/** Generated `CREATE TABLE` DDL for `page_templates`. */
export const CREATE_PAGE_TEMPLATES_DDL = zodToSqliteDDL({
  table: 'page_templates',
  schema: PageTemplateRowSchema,
  primaryKey: ['template_id'],
})

/** Index DDL — list built-ins and user templates by recency within each tier. */
export const PAGE_TEMPLATES_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_page_templates_builtin ON page_templates(is_builtin, created_at DESC)',
]
