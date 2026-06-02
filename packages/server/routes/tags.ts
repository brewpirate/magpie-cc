import {
  CreateTagBody,
  ErrorSchema,
  errorMessage,
  nowIso,
  OkSchema,
  OpsTagRowInsertSchema,
  OpsTagRowSchema,
  PatchTagBody,
  randomUUIDv7,
  TagSchema,
  TagsResponseSchema,
} from '@magpie/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { defineQuery, defineWrite, execWrite, type SqliteAdapter } from 'zqlite'

/**
 * Normalises a tag display name into its deduplication key. Lowercased and
 * trimmed; whitespace inside the name is preserved (so "Bug fix" → "bug fix",
 * distinct from "bugfix"). The slug column has a UNIQUE index — POSTs that
 * collide are surfaced as the existing tag rather than as 409 errors, so the
 * "quick tag" command-palette flow stays cheap. Issue #113.
 */
function slugify(name: string): string {
  return name.trim().toLowerCase()
}

/** Path-param shape (`:id`) shared by the per-tag routes (patch, delete). */
const TagIdParam = z.object({ id: z.string() })

/** GET / — lists every tag for the dashboard sidebar's Tags section, name-sorted. */
const listTags = createRoute({
  method: 'get',
  path: '/',
  tags: ['Tags'],
  summary: 'List all tags',
  responses: {
    200: {
      content: {
        'application/json': { schema: TagsResponseSchema },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * POST / — creates a tag, or returns the existing one on a slug collision
 * (200 vs 201 tells the caller which happened). Idempotent on slug so the
 * command-palette "quick tag" flow can fire without first checking existence.
 */
const createTag = createRoute({
  method: 'post',
  path: '/',
  tags: ['Tags'],
  summary: 'Create a tag (idempotent on slug collision — returns existing)',
  request: {
    body: {
      content: { 'application/json': { schema: CreateTagBody } },
      required: true,
    },
  },
  responses: {
    201: {
      content: { 'application/json': { schema: TagSchema } },
      description: 'Created',
    },
    200: {
      content: { 'application/json': { schema: TagSchema } },
      description: 'Existing tag with same slug returned unchanged',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Validation error',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * PATCH /{id} — renames a tag and re-derives its slug. 409 if the new slug
 * collides with another tag (the caller should attach that tag instead of
 * renaming into it); 404 if the tag doesn't exist.
 */
const patchTag = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Tags'],
  summary: 'Rename a tag (re-derives slug)',
  request: {
    params: TagIdParam,
    body: {
      content: { 'application/json': { schema: PatchTagBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: TagSchema } },
      description: 'OK',
    },
    400: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Validation error',
    },
    404: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'Not found',
    },
    409: {
      content: { 'application/json': { schema: ErrorSchema } },
      description:
        'New slug collides with an existing tag (use that tag instead)',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

/**
 * DELETE /{id} — removes a tag and, in the same transaction, detaches it from
 * every session via the `ops_session_tags` bridge so no orphaned links remain.
 * 404 if the tag doesn't exist.
 */
const deleteTag = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Tags'],
  summary: 'Delete a tag and detach it from every session',
  request: { params: TagIdParam },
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
 * HTTP route group for user-defined tags applied to sessions. CRUD on
 * `ops_tags` plus the `ops_session_tags` bridge table; powers the
 * dashboard sidebar's "Tags" section and the per-session tag chips.
 */
export function tagsRouter(db: SqliteAdapter): OpenAPIHono {
  const app = new OpenAPIHono()

  const findTagById = defineQuery({
    db,
    params: z.object({ id: z.string() }),
    result: OpsTagRowSchema,
    sql: 'SELECT * FROM ops_tags WHERE tag_id = $id',
  })

  const findTagBySlug = defineQuery({
    db,
    params: z.object({ slug: z.string() }),
    result: OpsTagRowSchema,
    sql: 'SELECT * FROM ops_tags WHERE slug = $slug',
  })

  const listAllTags = defineQuery({
    db,
    params: z.object({}),
    result: TagSchema,
    sql: 'SELECT * FROM ops_tags ORDER BY name ASC',
  })

  // `color` is in `OpsTagRowInsertSchema` (optional because nullable in the
  // row schema), but the SQL hard-codes NULL for the color column and never
  // binds `$color`. Callers continue to omit `color` — the schema accepts that
  // and the literal NULL in the VALUES list is the actual write.
  const insertTag = defineWrite({
    db,
    params: OpsTagRowInsertSchema,
    sql: 'INSERT INTO ops_tags (tag_id, name, slug, color, created_at) VALUES ($tag_id, $name, $slug, NULL, $created_at)',
  })

  const updateTagNameAndSlug = defineWrite({
    db,
    params: z.object({
      name: z.string(),
      slug: z.string(),
      tag_id: z.string(),
    }),
    sql: 'UPDATE ops_tags SET name = $name, slug = $slug WHERE tag_id = $tag_id',
  })

  const deleteSessionTagsByTagId = defineWrite({
    db,
    params: z.object({ tag_id: z.string() }),
    sql: 'DELETE FROM ops_session_tags WHERE tag_id = $tag_id',
  })

  const deleteTagById = defineWrite({
    db,
    params: z.object({ tag_id: z.string() }),
    sql: 'DELETE FROM ops_tags WHERE tag_id = $tag_id',
  })

  app.openapi(listTags, (context) => {
    let tags: z.infer<typeof TagSchema>[]
    try {
      tags = listAllTags.all({})
    } catch (err) {
      return context.json(
        {
          error: `ops_tags row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
    return context.json({ tags }, 200)
  })

  app.openapi(createTag, (context) => {
    const { name } = context.req.valid('json')
    const slug = slugify(name)
    if (slug.length === 0)
      return context.json({ error: 'name is required' }, 400)

    // Idempotent: surface the existing tag rather than erroring. The 200 vs
    // 201 distinction tells the caller whether their POST created anything.
    const existing = findTagBySlug.one({ slug })
    if (existing) {
      return context.json(TagSchema.parse(existing), 200)
    }

    const tagId = randomUUIDv7()
    insertTag.runInTransaction({
      tag_id: tagId,
      name,
      slug,
      created_at: nowIso(),
    })

    const created = findTagById.one({ id: tagId })
    if (!created) {
      return context.json({ error: 'failed to read back created tag' }, 500)
    }
    try {
      return context.json(TagSchema.parse(created), 201)
    } catch (err) {
      return context.json(
        {
          error: `ops_tags row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
  })

  app.openapi(patchTag, (context) => {
    const { id } = context.req.valid('param')
    const existing = findTagById.one({ id })
    if (!existing) return context.json({ error: 'not found' }, 404)

    const { name } = context.req.valid('json')
    if (name === undefined) {
      // No-op patch — return the unchanged tag.
      return context.json(TagSchema.parse(existing), 200)
    }

    const newSlug = slugify(name)
    if (newSlug.length === 0)
      return context.json({ error: 'name is required' }, 400)

    // Reject slug collisions. The caller should POST /tags/:id/session for
    // the existing tag instead of renaming into it.
    if (newSlug !== existing.slug) {
      const collision = findTagBySlug.one({ slug: newSlug })
      if (collision) {
        return context.json(
          { error: `another tag already uses slug "${newSlug}"` },
          409,
        )
      }
    }

    updateTagNameAndSlug.runInTransaction({ name, slug: newSlug, tag_id: id })

    const updated = findTagById.one({ id })
    if (!updated) return context.json({ error: 'not found' }, 404)
    try {
      return context.json(TagSchema.parse(updated), 200)
    } catch (err) {
      return context.json(
        {
          error: `ops_tags row validation failed: ${errorMessage(err)}`,
        },
        500,
      )
    }
  })

  app.openapi(deleteTag, (context) => {
    const { id } = context.req.valid('param')
    if (!findTagById.one({ id }))
      return context.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      // ops_session_tags has ON DELETE CASCADE on tag_id, but FK enforcement
      // is off in newMemoryDb() (db.ts comment) and is only conditionally on
      // in getDb() — explicit cleanup makes the contract identical in both.
      deleteSessionTagsByTagId.run({ tag_id: id })
      deleteTagById.run({ tag_id: id })
    })
    return context.json({ ok: true as const }, 200)
  })

  return app
}
