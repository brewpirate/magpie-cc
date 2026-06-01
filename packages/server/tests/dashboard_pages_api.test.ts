import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import type { DashboardPageResponse, DashboardPageMeta } from '@helios/core'
import { newMemoryDb } from '../db'
import { dashboardPagesRouter } from '../routes/dashboard-pages'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

function appFor(): ReturnType<typeof dashboardPagesRouter> {
  return dashboardPagesRouter(db)
}

async function createPage(
  app: ReturnType<typeof dashboardPagesRouter>,
  body: { name?: string } = {},
): Promise<DashboardPageResponse> {
  const res = await app.fetch(
    new Request('http://localhost/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  expect(res.status).toBe(201)
  return (await res.json()) as DashboardPageResponse
}

describe('dashboard-pages router', () => {
  test('POST / creates a blank page with defaults', async () => {
    const app = appFor()
    const page = await createPage(app)
    expect(page.name).toBe('New page')
    expect(page.manifest).toEqual([])
    expect(page.position).toBe(1)
    expect(page.page_defaults.range).toBe('7d')
    expect(page.page_id.length).toBeGreaterThan(0)
  })

  test('POST / honours a supplied name', async () => {
    const app = appFor()
    const page = await createPage(app, { name: 'Token Ops' })
    expect(page.name).toBe('Token Ops')
  })

  // Guard the empty-name gap the PR #370 review flagged: a direct API call with
  // an explicit "" must be rejected at the boundary, not create a blank-titled
  // page. (An *absent* name still falls back to the default — see above.)
  test('POST / rejects an explicit empty name with 400', async () => {
    const app = appFor()
    const res = await app.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '' }),
      }),
    )
    expect(res.status).toBe(400)
  })

  test('PATCH /{id} rejects renaming to an empty name with 400', async () => {
    const app = appFor()
    const created = await createPage(app, { name: 'Keep me' })
    const res = await app.fetch(
      new Request(`http://localhost/${created.page_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '' }),
      }),
    )
    expect(res.status).toBe(400)
    // The stored name is untouched by the rejected PATCH.
    const after = await app.fetch(
      new Request(`http://localhost/${created.page_id}`),
    )
    const page = (await after.json()) as DashboardPageResponse
    expect(page.name).toBe('Keep me')
  })

  test('GET /{id} returns the page; unknown id 404s', async () => {
    const app = appFor()
    const created = await createPage(app)
    const ok = await app.fetch(
      new Request(`http://localhost/${created.page_id}`),
    )
    expect(ok.status).toBe(200)
    const missing = await app.fetch(new Request('http://localhost/not-a-page'))
    expect(missing.status).toBe(404)
  })

  // THE load-bearing test (R1): grid-written fields (pinned / collapsed /
  // minColSpan) must survive the manifest JSON round-trip. A PageManifestEntry
  // schema that omitted any of them would silently strip it on .parse(), so a
  // user's resize/pin would vanish on reload.
  test('PATCH /{id}/manifest round-trips ALL grid-written fields', async () => {
    const app = appFor()
    const created = await createPage(app)
    const manifest = [
      {
        id: 'cache-efficiency',
        colSpan: 4,
        rowSpan: 2,
        colStart: 2,
        rowStart: 1,
        minColSpan: 3,
        minRowSpan: 2,
        pinned: true,
        collapsed: true,
        hidden: false,
      },
      { id: 'productivity', colSpan: 3 },
    ]
    const patched = await app.fetch(
      new Request(`http://localhost/${created.page_id}/manifest`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manifest }),
      }),
    )
    expect(patched.status).toBe(200)

    // Read it back via a FRESH GET to prove it persisted, not just echoed.
    const res = await app.fetch(
      new Request(`http://localhost/${created.page_id}`),
    )
    const page = (await res.json()) as DashboardPageResponse
    expect(page.manifest).toHaveLength(2)
    const first = page.manifest[0]
    expect(first?.id).toBe('cache-efficiency')
    expect(first?.colSpan).toBe(4)
    expect(first?.rowSpan).toBe(2)
    expect(first?.colStart).toBe(2)
    expect(first?.rowStart).toBe(1)
    expect(first?.minColSpan).toBe(3)
    expect(first?.minRowSpan).toBe(2)
    expect(first?.pinned).toBe(true)
    expect(first?.collapsed).toBe(true)
    expect(first?.hidden).toBe(false)
  })

  test('PATCH /{id}/manifest on unknown id 404s', async () => {
    const app = appFor()
    const res = await app.fetch(
      new Request('http://localhost/nope/manifest', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manifest: [] }),
      }),
    )
    expect(res.status).toBe(404)
  })

  test('PATCH /{id} renames without touching the manifest', async () => {
    const app = appFor()
    const created = await createPage(app)
    await app.fetch(
      new Request(`http://localhost/${created.page_id}/manifest`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manifest: [{ id: 'productivity', colSpan: 3 }] }),
      }),
    )
    const res = await app.fetch(
      new Request(`http://localhost/${created.page_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Renamed' }),
      }),
    )
    expect(res.status).toBe(200)
    const page = (await res.json()) as DashboardPageResponse
    expect(page.name).toBe('Renamed')
    // The manifest set earlier is preserved by a meta-only PATCH.
    expect(page.manifest).toHaveLength(1)
  })

  test('GET / lists pages in position order; new pages append', async () => {
    const app = appFor()
    const first = await createPage(app, { name: 'First' })
    const second = await createPage(app, { name: 'Second' })
    expect(second.position).toBeGreaterThan(first.position)
    const res = await app.fetch(new Request('http://localhost/'))
    expect(res.status).toBe(200)
    const list = (await res.json()) as DashboardPageMeta[]
    expect(list.map((page) => page.name)).toEqual(['First', 'Second'])
    // List payload is metadata only — no manifest field.
    expect(
      (list[0] as unknown as { manifest?: unknown }).manifest,
    ).toBeUndefined()
  })

  test('DELETE /{id} removes the page; second delete 404s', async () => {
    const app = appFor()
    const created = await createPage(app)
    const del = await app.fetch(
      new Request(`http://localhost/${created.page_id}`, { method: 'DELETE' }),
    )
    expect(del.status).toBe(200)
    const gone = await app.fetch(
      new Request(`http://localhost/${created.page_id}`),
    )
    expect(gone.status).toBe(404)
  })
})
