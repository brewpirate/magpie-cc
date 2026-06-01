import { describe, expect, test } from 'bun:test'
import { newMemoryDb } from '../db'
import { tagsRouter } from '../routes/tags'
import { makeRequest } from './helpers'

/**
 * Tests for the /tags CRUD router and slug-normalisation behaviour.
 * Pairs with `sessions_tags.test.ts` for the session-tag bridge endpoints.
 * Issue #113.
 */

interface Tag {
  tag_id: string
  name: string
  slug: string
  color: string | null
  created_at: string
}

describe('tags API', () => {
  test('POST creates a tag, normalises slug, returns 201', async () => {
    const app = tagsRouter(newMemoryDb())
    const res = await app.fetch(makeRequest('POST', '/', { name: 'Bug Fix' }))
    expect(res.status).toBe(201)
    const tag = (await res.json()) as Tag
    expect(tag.name).toBe('Bug Fix')
    expect(tag.slug).toBe('bug fix')
    expect(tag.color).toBeNull()
    expect(tag.tag_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    )
  })

  test('POST with duplicate slug is idempotent — 200 with existing tag', async () => {
    const app = tagsRouter(newMemoryDb())
    const first = await app.fetch(
      makeRequest('POST', '/', { name: 'Project X' }),
    )
    const created = (await first.json()) as Tag
    expect(first.status).toBe(201)

    // Different casing → same slug → same tag returned, no new row.
    const second = await app.fetch(
      makeRequest('POST', '/', { name: 'PROJECT X' }),
    )
    expect(second.status).toBe(200)
    const existing = (await second.json()) as Tag
    expect(existing.tag_id).toBe(created.tag_id)
    expect(existing.name).toBe('Project X') // original name, not the new one
  })

  test('POST rejects empty / whitespace-only name (400)', async () => {
    const app = tagsRouter(newMemoryDb())
    const res1 = await app.fetch(makeRequest('POST', '/', { name: '' }))
    expect(res1.status).toBe(400)
    const res2 = await app.fetch(makeRequest('POST', '/', { name: '   ' }))
    expect(res2.status).toBe(400)
  })

  test('GET returns tags ordered by name', async () => {
    const db = newMemoryDb()
    const app = tagsRouter(db)
    await app.fetch(makeRequest('POST', '/', { name: 'zeta' }))
    await app.fetch(makeRequest('POST', '/', { name: 'alpha' }))
    await app.fetch(makeRequest('POST', '/', { name: 'mike' }))
    const res = await app.fetch(makeRequest('GET', '/'))
    const body = (await res.json()) as { tags: Tag[] }
    expect(body.tags.map((t) => t.name)).toEqual(['alpha', 'mike', 'zeta'])
  })

  test('PATCH renames and re-derives slug', async () => {
    const app = tagsRouter(newMemoryDb())
    const create = await app.fetch(
      makeRequest('POST', '/', { name: 'foo' }),
    )
    const tag = (await create.json()) as Tag
    const patch = await app.fetch(
      makeRequest('PATCH', `/${tag.tag_id}`, { name: 'Renamed' }),
    )
    expect(patch.status).toBe(200)
    const updated = (await patch.json()) as Tag
    expect(updated.name).toBe('Renamed')
    expect(updated.slug).toBe('renamed')
  })

  test('PATCH rejects slug collision with another tag (409)', async () => {
    const app = tagsRouter(newMemoryDb())
    const a = (await (
      await app.fetch(makeRequest('POST', '/', { name: 'taken' }))
    ).json()) as Tag
    const b = (await (
      await app.fetch(makeRequest('POST', '/', { name: 'other' }))
    ).json()) as Tag
    const patch = await app.fetch(
      makeRequest('PATCH', `/${b.tag_id}`, { name: 'Taken' }),
    )
    expect(patch.status).toBe(409)
    // Ensure b was not modified.
    const list = (await (await app.fetch(makeRequest('GET', '/'))).json()) as {
      tags: Tag[]
    }
    expect(list.tags.find((t) => t.tag_id === b.tag_id)?.name).toBe('other')
    expect(a).toBeDefined()
  })

  test('PATCH on nonexistent tag returns 404', async () => {
    const app = tagsRouter(newMemoryDb())
    const res = await app.fetch(
      makeRequest('PATCH', '/nope', { name: 'whatever' }),
    )
    expect(res.status).toBe(404)
  })

  test('DELETE removes tag and cascades to session_tags', async () => {
    const db = newMemoryDb()
    const app = tagsRouter(db)
    const tag = (await (
      await app.fetch(makeRequest('POST', '/', { name: 'to-delete' }))
    ).json()) as Tag
    // Seed a session_tag attachment by direct SQL — we're only testing the
    // delete cascade, not the bridge endpoint.
    db.prepare(
      "INSERT INTO sessions (session_id, source, synced_at) VALUES ('s1', 'ide', '2026-05-13T00:00:00Z')",
    ).run()
    db.prepare(
      'INSERT INTO ops_session_tags (session_id, tag_id, created_at) VALUES (?, ?, ?)',
    ).run('s1', tag.tag_id, '2026-05-13T00:00:00Z')

    const res = await app.fetch(makeRequest('DELETE', `/${tag.tag_id}`))
    expect(res.status).toBe(200)
    const remaining = db
      .prepare('SELECT COUNT(*) AS count FROM ops_session_tags WHERE tag_id = ?')
      .get(tag.tag_id) as { count: number }
    expect(remaining.count).toBe(0)
  })

  test('DELETE nonexistent tag returns 404', async () => {
    const app = tagsRouter(newMemoryDb())
    const res = await app.fetch(makeRequest('DELETE', '/nope'))
    expect(res.status).toBe(404)
  })
})
