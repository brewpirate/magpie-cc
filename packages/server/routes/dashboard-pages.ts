import {
  DashboardPageMetaSchema,
  DashboardPageResponseSchema,
  DashboardPageRowInsertSchema,
  type DashboardPageRow,
  DashboardPageRowSchema,
  DashboardPagesListResponseSchema,
  errorMessage,
  ErrorSchema,
  nowIso,
  OkSchema,
  PageDefaultsSchema,
  PageManifestEntrySchema,
  PageTemplateRowSchema,
  randomUUIDv7,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'

/** Default range seeded into a freshly-created page's `page_defaults`. */
const DEFAULT_PAGE_RANGE = '7d' as const

/** Default name for a page created with no name supplied. */
const DEFAULT_PAGE_NAME = 'New page'

/** The parsed-manifest schema applied to the stored JSON TEXT column. */
const ManifestArraySchema = z.array(PageManifestEntrySchema)

/** Path-param shape (`{id}`) shared by the per-page routes. */
const PageIdParamSchema = z.object({ id: z.string() })

/**
 * Parses a raw `dashboard_pages` row into the API response shape: the
 * `manifest` / `page_defaults` JSON TEXT columns are `JSON.parse`d and
 * validated through their schemas. Throws if either column is malformed —
 * callers wrap this in a narrow try/catch and surface a 500 (a corrupt stored
 * blob is a server-side data problem, not a client error).
 */
function parsePageRow(
  row: DashboardPageRow,
): z.infer<typeof DashboardPageResponseSchema> {
  return {
    page_id: row.page_id,
    name: row.name,
    icon: row.icon,
    position: row.position,
    created_at: row.created_at,
    updated_at: row.updated_at,
    manifest: ManifestArraySchema.parse(JSON.parse(row.manifest)),
    page_defaults: PageDefaultsSchema.parse(JSON.parse(row.page_defaults)),
  }
}

/** GET / — page metadata for the sidebar "Pages" section + the pages index, position-ordered. */
const listPagesRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['DashboardPages'],
  summary: 'List user dashboard pages (metadata only), in nav/position order',
  responses: {
    200: {
      content: {
        'application/json': { schema: DashboardPagesListResponseSchema },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/** POST / — create a blank page (empty manifest, next position, 7d default). */
const createPageRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['DashboardPages'],
  summary: 'Create a blank page (empty manifest); appended at the end',
  request: {
    body: {
      content: {
        'application/json': {
          // Anonymous inline body (allowed to stay local): an optional name and
          // an optional `templateId`. With a templateId the new page's layout
          // is COPIED from that template (snapshot); otherwise it's blank
          // (empty manifest, next position, 7d range).
          // `name` is `.min(1)` so a present-but-empty `""` is rejected at the
          // boundary rather than creating a blank-titled page — an absent name
          // still falls back to the default (mirrors `createTemplateRoute`).
          schema: z.object({
            name: z.string().min(1).optional(),
            templateId: z.string().optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      content: { 'application/json': { schema: DashboardPageResponseSchema } },
      description: 'Created',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'templateId given but no such template',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Failed to read back created page',
    },
  },
})

/** GET /{id} — one page with its `manifest` / `page_defaults` JSON parsed. */
const getPageRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['DashboardPages'],
  summary: 'Get one page with its parsed manifest + defaults',
  request: { params: PageIdParamSchema },
  responses: {
    200: {
      content: { 'application/json': { schema: DashboardPageResponseSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Stored manifest/defaults JSON is malformed',
    },
  },
})

/** PATCH /{id}/manifest — replace the card layout (the picker/grid mutation sink). */
const updateManifestRoute = createRoute({
  method: 'patch',
  path: '/{id}/manifest',
  tags: ['DashboardPages'],
  summary: 'Replace a page’s card layout (manifest)',
  request: {
    params: PageIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: z.object({ manifest: ManifestArraySchema }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: DashboardPageResponseSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Failed to read back updated page',
    },
  },
})

/** PATCH /{id} — partial metadata update (name / icon / position / defaults). */
const updateMetaRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['DashboardPages'],
  summary: 'Update page metadata (name / icon / position / defaults)',
  request: {
    params: PageIdParamSchema,
    body: {
      content: {
        'application/json': {
          schema: z.object({
            // `.min(1)`: a metadata PATCH can rename a page but not blank its
            // title — an empty `""` would overwrite the name with nothing.
            name: z.string().min(1).optional(),
            icon: z.string().nullable().optional(),
            position: z.number().int().optional(),
            page_defaults: PageDefaultsSchema.optional(),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: DashboardPageResponseSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Failed to read back updated page',
    },
  },
})

/** DELETE /{id} — remove a page. */
const deletePageRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['DashboardPages'],
  summary: 'Delete a page',
  request: { params: PageIdParamSchema },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * HTTP route group for user-created dashboard pages (#338 Slice 3+4). CRUD on
 * `dashboard_pages`; powers the dynamic `/pages/$pageId` route and the sidebar
 * "Pages" section. The `manifest` / `page_defaults` JSON columns are validated
 * through their Zod schemas on the way out ({@link parsePageRow}) and on the
 * way in (the PATCH body schemas), so a corrupt blob can't reach the client
 * unnoticed and an invalid layout can't be persisted.
 */
export function dashboardPagesRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const listPages = defineQuery({
    db,
    params: z.object({}),
    result: DashboardPageMetaSchema,
    sql: 'SELECT page_id, name, icon, position, created_at, updated_at FROM dashboard_pages ORDER BY position ASC',
  })

  const findPageById = defineQuery({
    db,
    params: z.object({ page_id: z.string() }),
    result: DashboardPageRowSchema,
    sql: 'SELECT * FROM dashboard_pages WHERE page_id = $page_id',
  })

  /**
   * Discriminated outcome of {@link readBackUpdatedPage}: either the parsed
   * page response, or the error string for a 500. Both error cases map to a
   * 500 (server-side data problem), so only the message varies — the handler
   * supplies the status. Returns plain data (not a `context.json` response) so
   * each handler keeps its own typed 200/500 and the per-route success shape
   * hono/zod-openapi checks.
   */
  type ReadBackResult =
    | { ok: true; page: z.infer<typeof DashboardPageResponseSchema> }
    | { ok: false; error: string }

  /**
   * Re-read a page after a write and parse it for the response. Replaces the
   * read-back-and-parse-or-500 tail copy-pasted into the manifest and meta
   * update handlers: it re-runs {@link findPageById}, returns the
   * "failed to read back" message when the row vanished, and wraps
   * {@link parsePageRow} (which throws on a malformed stored blob) in the
   * narrow try/catch both handlers had inline. Both update handlers share the
   * same {@link DashboardPageResponseSchema} success shape, so the parse and
   * its error handling live in one place.
   *
   * @param pageId - The page id from `context.req.valid('param')`.
   */
  function readBackUpdatedPage(pageId: string): ReadBackResult {
    const updated = findPageById.one({ page_id: pageId })
    if (!updated) {
      return { ok: false, error: 'failed to read back updated page' }
    }
    try {
      return { ok: true, page: parsePageRow(updated) }
    } catch (err) {
      return {
        ok: false,
        error: `stored page JSON is malformed: ${errorMessage(err)}`,
      }
    }
  }

  // Aggregate: highest existing position so a new page appends at the end.
  // `max_position` is NULL when the table is empty.
  const findMaxPosition = defineQuery({
    db,
    params: z.object({}),
    result: z.object({ max_position: z.number().int().nullable() }),
    sql: 'SELECT MAX(position) AS max_position FROM dashboard_pages',
  })

  const insertPage = defineWrite({
    db,
    params: DashboardPageRowInsertSchema,
    sql: 'INSERT INTO dashboard_pages (page_id, name, icon, position, manifest, page_defaults, created_at, updated_at) VALUES ($page_id, $name, $icon, $position, $manifest, $page_defaults, $created_at, $updated_at)',
  })

  const updatePageManifest = defineWrite({
    db,
    params: z.object({
      page_id: z.string(),
      manifest: z.string(),
      updated_at: z.iso.datetime(),
    }),
    sql: 'UPDATE dashboard_pages SET manifest = $manifest, updated_at = $updated_at WHERE page_id = $page_id',
  })

  // Single handle that writes all four meta columns at once; the route reads
  // the existing row and fills unset fields, so partial PATCHes don't need a
  // handle per field-combination.
  const updatePageMeta = defineWrite({
    db,
    params: z.object({
      page_id: z.string(),
      name: z.string(),
      icon: z.string().nullable(),
      position: z.number().int(),
      page_defaults: z.string(),
      updated_at: z.iso.datetime(),
    }),
    sql: 'UPDATE dashboard_pages SET name = $name, icon = $icon, position = $position, page_defaults = $page_defaults, updated_at = $updated_at WHERE page_id = $page_id',
  })

  const deletePageById = defineWrite({
    db,
    params: z.object({ page_id: z.string() }),
    sql: 'DELETE FROM dashboard_pages WHERE page_id = $page_id',
  })

  // Read a template's copyable layout for "new page from template". The
  // template's manifest/page_defaults are snapshotted into the new page row —
  // editing the page never touches the template.
  const findTemplateForCopy = defineQuery({
    db,
    params: z.object({ template_id: z.string() }),
    result: PageTemplateRowSchema.pick({
      name: true,
      manifest: true,
      page_defaults: true,
    }),
    sql: 'SELECT name, manifest, page_defaults FROM page_templates WHERE template_id = $template_id',
  })

  app.openapi(listPagesRoute, (context) => {
    try {
      return context.json(listPages.all({}), 200)
    } catch (err) {
      return context.json(
        {
          error: `dashboard_pages row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
  })

  app.openapi(createPageRoute, (context) => {
    const { name, templateId } = context.req.valid('json')
    // Resolve the new page's layout: copied from a template when `templateId`
    // is supplied, else blank. The copy is a snapshot — the stored manifest /
    // page_defaults JSON is duplicated verbatim, not linked.
    let seedManifest = '[]'
    let seedPageDefaults = JSON.stringify({ range: DEFAULT_PAGE_RANGE })
    let seedName = name ?? DEFAULT_PAGE_NAME
    if (templateId !== undefined) {
      const template = findTemplateForCopy.one({ template_id: templateId })
      if (!template) return context.json({ error: 'template not found' }, 404)
      seedManifest = template.manifest
      seedPageDefaults = template.page_defaults
      // Fall back to the template's name only when the caller didn't pick one.
      seedName = name ?? template.name
    }
    const pageId = randomUUIDv7()
    const timestamp = nowIso()
    const nextPosition = (findMaxPosition.one({})?.max_position ?? 0) + 1
    insertPage.runInTransaction({
      page_id: pageId,
      name: seedName,
      icon: null,
      position: nextPosition,
      manifest: seedManifest,
      page_defaults: seedPageDefaults,
      created_at: timestamp,
      updated_at: timestamp,
    })
    const created = findPageById.one({ page_id: pageId })
    if (!created) {
      return context.json({ error: 'failed to read back created page' }, 500)
    }
    try {
      return context.json(parsePageRow(created), 201)
    } catch (err) {
      return context.json(
        { error: `stored page JSON is malformed: ${errorMessage(err)}` },
        500,
      )
    }
  })

  app.openapi(getPageRoute, (context) => {
    const { id } = context.req.valid('param')
    const row = findPageById.one({ page_id: id })
    if (!row) return context.json({ error: 'not found' }, 404)
    try {
      return context.json(parsePageRow(row), 200)
    } catch (err) {
      return context.json(
        { error: `stored page JSON is malformed: ${errorMessage(err)}` },
        500,
      )
    }
  })

  app.openapi(updateManifestRoute, (context) => {
    const { id } = context.req.valid('param')
    if (!findPageById.one({ page_id: id }))
      return context.json({ error: 'not found' }, 404)
    const { manifest } = context.req.valid('json')
    updatePageManifest.runInTransaction({
      page_id: id,
      manifest: JSON.stringify(manifest),
      updated_at: nowIso(),
    })
    const readBack = readBackUpdatedPage(id)
    if (!readBack.ok) return context.json({ error: readBack.error }, 500)
    return context.json(readBack.page, 200)
  })

  app.openapi(updateMetaRoute, (context) => {
    const { id } = context.req.valid('param')
    const existing = findPageById.one({ page_id: id })
    if (!existing) return context.json({ error: 'not found' }, 404)
    const patch = context.req.valid('json')
    // Fill unset fields from the existing row so a partial PATCH only changes
    // what the caller sent. `page_defaults` is re-serialised from the patched
    // object or carried forward as the stored string.
    const nextPageDefaults =
      patch.page_defaults !== undefined
        ? JSON.stringify(patch.page_defaults)
        : existing.page_defaults
    updatePageMeta.runInTransaction({
      page_id: id,
      name: patch.name ?? existing.name,
      icon: patch.icon !== undefined ? patch.icon : existing.icon,
      position: patch.position ?? existing.position,
      page_defaults: nextPageDefaults,
      updated_at: nowIso(),
    })
    const readBack = readBackUpdatedPage(id)
    if (!readBack.ok) return context.json({ error: readBack.error }, 500)
    return context.json(readBack.page, 200)
  })

  app.openapi(deletePageRoute, (context) => {
    const { id } = context.req.valid('param')
    if (!findPageById.one({ page_id: id }))
      return context.json({ error: 'not found' }, 404)
    deletePageById.runInTransaction({ page_id: id })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
