import type { Database } from 'bun:sqlite'
import {
  CreateTagBody,
  ErrorSchema,
  OkSchema,
  OpsTagRowSchema,
  PatchTagBody,
  TagSchema,
} from '@helios/core'
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { randomUUID } from 'crypto'
import { defineQuery, execWrite } from 'zqlite'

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

const TagIdParam = z.object({ id: z.string() })

const listTags = createRoute({
  method: 'get',
  path: '/',
  tags: ['Tags'],
  summary: 'List all tags',
  responses: {
    200: {
      content: {
        'application/json': {
          schema: z.object({ tags: z.array(TagSchema) }),
        },
      },
      description: 'OK',
    },
    500: {
      content: { 'application/json': { schema: ErrorSchema } },
      description: 'DB row failed schema validation',
    },
  },
})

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

export function tagsRouter(db: Database) {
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

  app.openapi(listTags, (c) => {
    let tags: z.infer<typeof TagSchema>[]
    try {
      tags = z
        .array(TagSchema)
        .parse(db.prepare('SELECT * FROM ops_tags ORDER BY name ASC').all())
    } catch (err) {
      return c.json(
        {
          error: `ops_tags row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }
    return c.json({ tags }, 200)
  })

  app.openapi(createTag, (c) => {
    const { name } = c.req.valid('json')
    const slug = slugify(name)
    if (slug.length === 0) return c.json({ error: 'name is required' }, 400)

    // Idempotent: surface the existing tag rather than erroring. The 200 vs
    // 201 distinction tells the caller whether their POST created anything.
    const existing = findTagBySlug.one({ slug })
    if (existing) {
      return c.json(TagSchema.parse(existing), 200)
    }

    const tagId = randomUUID()
    const now = new Date().toISOString()
    execWrite(db, () => {
      db.prepare(
        'INSERT INTO ops_tags (tag_id, name, slug, color, created_at) VALUES (?, ?, ?, NULL, ?)',
      ).run(tagId, name, slug, now)
    })

    const created = findTagById.one({ id: tagId })
    if (!created) {
      return c.json({ error: 'failed to read back created tag' }, 500)
    }
    try {
      return c.json(TagSchema.parse(created), 201)
    } catch (err) {
      return c.json(
        {
          error: `ops_tags row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }
  })

  app.openapi(patchTag, (c) => {
    const { id } = c.req.valid('param')
    const existing = findTagById.one({ id })
    if (!existing) return c.json({ error: 'not found' }, 404)

    const { name } = c.req.valid('json')
    if (name === undefined) {
      // No-op patch — return the unchanged tag.
      return c.json(TagSchema.parse(existing), 200)
    }

    const newSlug = slugify(name)
    if (newSlug.length === 0) return c.json({ error: 'name is required' }, 400)

    // Reject slug collisions. The caller should POST /tags/:id/session for
    // the existing tag instead of renaming into it.
    if (newSlug !== existing.slug) {
      const collision = findTagBySlug.one({ slug: newSlug })
      if (collision) {
        return c.json(
          { error: `another tag already uses slug "${newSlug}"` },
          409,
        )
      }
    }

    execWrite(db, () => {
      db.prepare('UPDATE ops_tags SET name = ?, slug = ? WHERE tag_id = ?').run(
        name,
        newSlug,
        id,
      )
    })

    const updated = findTagById.one({ id })
    if (!updated) return c.json({ error: 'not found' }, 404)
    try {
      return c.json(TagSchema.parse(updated), 200)
    } catch (err) {
      return c.json(
        {
          error: `ops_tags row validation failed: ${err instanceof Error ? err.message : String(err)}`,
        },
        500,
      )
    }
  })

  app.openapi(deleteTag, (c) => {
    const { id } = c.req.valid('param')
    if (!findTagById.one({ id })) return c.json({ error: 'not found' }, 404)
    execWrite(db, () => {
      // ops_session_tags has ON DELETE CASCADE on tag_id, but FK enforcement
      // is off in newMemoryDb() (db.ts comment) and is only conditionally on
      // in getDb() — explicit cleanup makes the contract identical in both.
      db.prepare('DELETE FROM ops_session_tags WHERE tag_id = ?').run(id)
      db.prepare('DELETE FROM ops_tags WHERE tag_id = ?').run(id)
    })
    return c.json({ ok: true as const }, 200)
  })

  return app
}
