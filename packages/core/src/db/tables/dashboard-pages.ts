import { z } from 'zod'
import { createInsertSchema, createUpdateSchema, zodToSqliteDDL } from 'zqlite'
import { RangePresetSchema } from '../../schemas/common'

/**
 * The `dashboard_pages` table: user-created, server-persisted dashboard pages
 * (#338 Slice 3+4). Each row is one composable page — the layout the user
 * assembled from the card library, rendered at `/pages/$pageId`. This is what
 * moves page layouts off per-browser localStorage and makes "user-created
 * pages" real (multiple named pages, persisted, surviving a storage wipe).
 *
 * `manifest` and `page_defaults` are stored as JSON TEXT and validated through
 * {@link PageManifestEntrySchema} / {@link PageDefaultsSchema} at the API
 * boundary (parse on read, `.parse()` before write) — a JSON column read and
 * written whole per page, not a junction table (we never query inside it).
 */

/**
 * Column span (1–12) for a card on a page. A `z.literal([...])` union (not
 * `z.number().int().min(1).max(12)`) so the inferred type is the literal union
 * `1 | … | 12`, matching the dashboard's `MagpieCardColSpan` exactly — the
 * parsed manifest then stays assignable to `MagpieCardManifestEntry` without a
 * cast.
 */
const ColumnSpanSchema = z.literal([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])

/**
 * Row span (1–8); literal union matching the dashboard's `MagpieCardSpan`.
 * Widened from 1–4 when the row unit was halved (240px → 120px) to double the
 * available height steps. Stored page manifests with a `rowSpan` in the old
 * 1–4 range stay valid (they're a subset of 1–8); they render at half their
 * former height until the card is re-sized, since the manifest is persisted
 * server-side (the `dashboard_pages` table) and has no localStorage-prefix
 * reset to fall back on, unlike the per-route grids.
 */
const RowSpanSchema = z.literal([1, 2, 3, 4, 5, 6, 7, 8])

/**
 * One card placement in a page's layout. This is a **deliberate Zod mirror** of
 * the dashboard's hand-written `MagpieCardManifestEntry` TS interface
 * (`components/magpie/MagpieCardGrid.tsx`). It is NOT a `derive-don't-parallel`
 * violation: the source of truth there is a TypeScript interface, not a Zod
 * schema, so there is nothing in core to `.pick()`/`.extend()` from — the
 * manifest must be validated as JSON at the server boundary, so the schema
 * lives here.
 *
 * **All ten grid fields are enumerated on purpose.** The grid WRITES `colSpan`
 * + `pinned` (width resize), `rowSpan` (height resize), `collapsed`/`hidden`
 * (chrome) back into the manifest; omitting any field would make `.parse()`
 * silently strip it, so a user's resize/pin would survive in memory but vanish
 * on the next reload. If a field is added to `MagpieCardManifestEntry`, add it
 * here too.
 *
 * `minColSpan` / `minRowSpan` are the resize floors: the grid clamps a width /
 * height resize so the card can't shrink below the span its body stays legible
 * at. They round-trip through the manifest so a per-card floor survives a
 * reload alongside the resized span.
 *
 * `id` is the registry `cardKey` in v1 (the grid looks cards up by
 * `CARD_REGISTRY[entry.id]`). A separate instance-`id` / `cardKey` split and
 * per-instance `params` can be added later with no migration (this is a JSON
 * column), so they are intentionally omitted now rather than carried unused.
 */
export const PageManifestEntrySchema = z.object({
  id: z.string(),
  colSpan: ColumnSpanSchema.optional(),
  rowSpan: RowSpanSchema.optional(),
  colStart: ColumnSpanSchema.optional(),
  rowStart: RowSpanSchema.optional(),
  hidden: z.boolean().optional(),
  collapsed: z.boolean().optional(),
  minColSpan: ColumnSpanSchema.optional(),
  minRowSpan: RowSpanSchema.optional(),
  pinned: z.boolean().optional(),
})

export type PageManifestEntry = z.infer<typeof PageManifestEntrySchema>

/**
 * Page-level shared inputs the cards on a page consume (mirrors what
 * `PageProvider` supplies). v1 carries only `range`; `'all'` is excluded
 * because range-aware cards take a `StandardRange`. Stored as JSON in the
 * `page_defaults` column. Future inputs (account, project filters) extend here.
 */
export const PageDefaultsSchema = z.object({
  range: RangePresetSchema.exclude(['all']).optional(),
})

export type PageDefaults = z.infer<typeof PageDefaultsSchema>

/**
 * Row shape for `dashboard_pages`. `manifest` and `page_defaults` are JSON TEXT
 * (validated via the schemas above at the boundary); timestamps use
 * `z.iso.datetime()` per the timestamp-field convention.
 */
export const DashboardPageRowSchema = z.object({
  page_id: z.string(),
  name: z.string(),
  icon: z.string().nullable(),
  position: z.number().int(),
  manifest: z.string(),
  page_defaults: z.string(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
})

export type DashboardPageRow = z.infer<typeof DashboardPageRowSchema>

/**
 * Page metadata WITHOUT the heavy `manifest` / `page_defaults` JSON — the shape
 * the nav list and the pages index render. Keeps the list payload cheap when
 * only ids/names/positions are needed.
 */
export const DashboardPageMetaSchema = DashboardPageRowSchema.omit({
  manifest: true,
  page_defaults: true,
})

export type DashboardPageMeta = z.infer<typeof DashboardPageMetaSchema>

/** The list response: page metadata in sidebar/index order. */
export const DashboardPagesListResponseSchema = z.array(DashboardPageMetaSchema)

export type DashboardPagesListResponse = z.infer<
  typeof DashboardPagesListResponseSchema
>

/**
 * A single page with its JSON columns PARSED into typed structures — the shape
 * the dynamic `/pages/$pageId` route consumes. The `omit().extend()` IS the
 * derivation from {@link DashboardPageRowSchema} (it replaces the two TEXT
 * columns with their parsed array/object), so this is not a parallel
 * declaration.
 */
export const DashboardPageResponseSchema = DashboardPageRowSchema.omit({
  manifest: true,
  page_defaults: true,
}).extend({
  manifest: z.array(PageManifestEntrySchema),
  page_defaults: PageDefaultsSchema,
})

export type DashboardPageResponse = z.infer<typeof DashboardPageResponseSchema>

export const DashboardPageRowInsertSchema = createInsertSchema(
  DashboardPageRowSchema,
)
export const DashboardPageRowUpdateSchema = createUpdateSchema(
  DashboardPageRowSchema,
).extend({
  page_id: z.string(),
})

/** Generated `CREATE TABLE` DDL for `dashboard_pages`. */
export const CREATE_DASHBOARD_PAGES_DDL = zodToSqliteDDL({
  table: 'dashboard_pages',
  schema: DashboardPageRowSchema,
  primaryKey: ['page_id'],
})

/** Index DDL — the nav/index lists pages ordered by `position`. */
export const DASHBOARD_PAGES_INDEX_DDL = [
  'CREATE INDEX IF NOT EXISTS idx_dashboard_pages_position ON dashboard_pages(position)',
]
