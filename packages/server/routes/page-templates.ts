import {
  errorMessage,
  ErrorSchema,
  nowIso,
  OkSchema,
  PageDefaultsSchema,
  PageManifestEntrySchema,
  type PageTemplateRow,
  PageTemplateMetaSchema,
  PageTemplateResponseSchema,
  PageTemplateRowSchema,
  PageTemplatesListResponseSchema,
  randomUUIDv7,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, type SqliteAdapter } from 'zqlite'

/** Path-param shape (`{id}`) for the per-template routes. */
const TemplateIdParam = z.object({ id: z.string() })

/**
 * Parses a raw `page_templates` row into the response shape — `manifest` /
 * `page_defaults` JSON TEXT columns parsed + validated. Throws on a malformed
 * stored blob (caller surfaces 500).
 */
function parseTemplateRow(
  row: PageTemplateRow,
): z.infer<typeof PageTemplateResponseSchema> {
  return {
    template_id: row.template_id,
    name: row.name,
    description: row.description,
    is_builtin: row.is_builtin,
    created_at: row.created_at,
    updated_at: row.updated_at,
    manifest: z.array(PageManifestEntrySchema).parse(JSON.parse(row.manifest)),
    page_defaults: PageDefaultsSchema.parse(JSON.parse(row.page_defaults)),
  }
}

/** GET / — template metadata, built-ins first then user-saved by recency. */
const listTemplatesRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['PageTemplates'],
  summary: 'List layout templates (built-in + user-saved)',
  responses: {
    200: {
      content: {
        'application/json': { schema: PageTemplatesListResponseSchema },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/** GET /{id} — one template with its parsed manifest + defaults. */
const getTemplateRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['PageTemplates'],
  summary: 'Get one template',
  request: { params: TemplateIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: PageTemplateResponseSchema } },
      description: 'OK',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Stored template JSON is malformed',
    },
  },
})

/** POST / — save a layout as a new user template (is_builtin = false). */
const createTemplateRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['PageTemplates'],
  summary: 'Save a layout as a user template',
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            name: z.string().min(1),
            description: z.string().nullable().optional(),
            manifest: z.array(PageManifestEntrySchema),
            page_defaults: PageDefaultsSchema,
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    201: {
      content: { 'application/json': { schema: PageTemplateResponseSchema } },
      description: 'Created',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Failed to read back created template',
    },
  },
})

/** DELETE /{id} — delete a USER template; built-in presets are protected. */
const deleteTemplateRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['PageTemplates'],
  summary: 'Delete a user template (built-ins cannot be deleted)',
  request: { params: TemplateIdParam },
  responses: {
    200: {
      content: { 'application/json': { schema: OkSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Cannot delete a built-in template',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
  },
})

/**
 * HTTP route group for layout templates (#338 Slice 5). Lists built-in presets
 * + user-saved templates, lets a page be saved as a template, and deletes user
 * templates (built-ins are protected). Creating a PAGE from a template lives on
 * the `dashboard-pages` POST (it copies the template's layout into the new
 * page); this router owns the templates themselves.
 */
export function pageTemplatesRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const listTemplates = defineQuery({
    db,
    params: z.object({}),
    result: PageTemplateMetaSchema,
    sql: 'SELECT template_id, name, description, is_builtin, created_at, updated_at FROM page_templates ORDER BY is_builtin DESC, created_at DESC',
  })

  const findTemplateById = defineQuery({
    db,
    params: z.object({ template_id: z.string() }),
    result: PageTemplateRowSchema,
    sql: 'SELECT * FROM page_templates WHERE template_id = $template_id',
  })

  const insertTemplate = defineWrite({
    db,
    params: z.object({
      template_id: z.string(),
      name: z.string(),
      description: z.string().nullable(),
      manifest: z.string(),
      page_defaults: z.string(),
      created_at: z.iso.datetime(),
      updated_at: z.iso.datetime(),
    }),
    // is_builtin hard-coded 0 — this endpoint only creates user templates.
    sql: 'INSERT INTO page_templates (template_id, name, description, is_builtin, manifest, page_defaults, created_at, updated_at) VALUES ($template_id, $name, $description, 0, $manifest, $page_defaults, $created_at, $updated_at)',
  })

  const deleteTemplateById = defineWrite({
    db,
    params: z.object({ template_id: z.string() }),
    sql: 'DELETE FROM page_templates WHERE template_id = $template_id',
  })

  app.openapi(listTemplatesRoute, (context) => {
    try {
      return context.json(listTemplates.all({}), 200)
    } catch (err) {
      return context.json(
        { error: `page_templates row validation failed: ${errorMessage(err)}` },
        500,
      )
    }
  })

  app.openapi(getTemplateRoute, (context) => {
    const { id } = context.req.valid('param')
    const row = findTemplateById.one({ template_id: id })
    if (!row) return context.json({ error: 'not found' }, 404)
    try {
      return context.json(parseTemplateRow(row), 200)
    } catch (err) {
      return context.json(
        { error: `stored template JSON is malformed: ${errorMessage(err)}` },
        500,
      )
    }
  })

  app.openapi(createTemplateRoute, (context) => {
    const body = context.req.valid('json')
    const templateId = randomUUIDv7()
    const timestamp = nowIso()
    insertTemplate.runInTransaction({
      template_id: templateId,
      name: body.name,
      description: body.description ?? null,
      manifest: JSON.stringify(body.manifest),
      page_defaults: JSON.stringify(body.page_defaults),
      created_at: timestamp,
      updated_at: timestamp,
    })
    const created = findTemplateById.one({ template_id: templateId })
    if (!created) {
      return context.json(
        { error: 'failed to read back created template' },
        500,
      )
    }
    return context.json(parseTemplateRow(created), 201)
  })

  app.openapi(deleteTemplateRoute, (context) => {
    const { id } = context.req.valid('param')
    const existing = findTemplateById.one({ template_id: id })
    if (!existing) return context.json({ error: 'not found' }, 404)
    // Explicit `=== 1` (not a truthy check): is_builtin is a 0/1 integer, and
    // naming-and-style.md's Explicit Over Implicit rule bans `if (intValue)`.
    if (existing.is_builtin === 1) {
      return context.json({ error: 'cannot delete a built-in template' }, 400)
    }
    deleteTemplateById.runInTransaction({ template_id: id })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
