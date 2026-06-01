import { beforeEach, describe, expect, test } from 'bun:test'
import type { Database } from 'bun:sqlite'
import type {
  DashboardPageResponse,
  PageTemplateMeta,
  PageTemplateResponse,
} from '@helios/core'
import { newMemoryDb } from '../db'
import { dashboardPagesRouter } from '../routes/dashboard-pages'
import { pageTemplatesRouter } from '../routes/page-templates'

let db: Database
beforeEach(() => {
  db = newMemoryDb()
})

describe('page-templates router', () => {
  test('GET / lists the seeded built-in presets', async () => {
    const app = pageTemplatesRouter(db)
    const res = await app.fetch(new Request('http://localhost/'))
    expect(res.status).toBe(200)
    const list = (await res.json()) as PageTemplateMeta[]
    const names = list.map((template) => template.name)
    expect(names).toContain('Token Dashboard')
    expect(names).toContain('Live Ops')
    // Seeded rows are flagged built-in (SQLite 0/1).
    expect(list.every((template) => template.is_builtin === 1)).toBe(true)
  })

  test('POST / saves a user template (is_builtin false) and round-trips the layout', async () => {
    const app = pageTemplatesRouter(db)
    const res = await app.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'My Layout',
          manifest: [
            { id: 'cache-efficiency', colSpan: 4, pinned: true, minColSpan: 3 },
          ],
          page_defaults: { range: '30d' },
        }),
      }),
    )
    expect(res.status).toBe(201)
    const template = (await res.json()) as PageTemplateResponse
    expect(template.name).toBe('My Layout')
    // is_builtin is a SQLite 0/1 (zSqliteBool), not a JS boolean.
    expect(template.is_builtin).toBe(0)
    expect(template.manifest[0]?.pinned).toBe(true)
    expect(template.page_defaults.range).toBe('30d')
  })

  test('DELETE removes a user template but refuses built-ins', async () => {
    const app = pageTemplatesRouter(db)
    // Create a user template, then delete it.
    const created = (await (
      await app.fetch(
        new Request('http://localhost/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Disposable',
            manifest: [],
            page_defaults: {},
          }),
        }),
      )
    ).json()) as PageTemplateResponse
    const del = await app.fetch(
      new Request(`http://localhost/${created.template_id}`, {
        method: 'DELETE',
      }),
    )
    expect(del.status).toBe(200)

    // A built-in can't be deleted (400).
    const protectedDelete = await app.fetch(
      new Request('http://localhost/builtin-token-dashboard', {
        method: 'DELETE',
      }),
    )
    expect(protectedDelete.status).toBe(400)
  })
})

describe('create page from template (dashboard-pages POST + templateId)', () => {
  test('copies the template’s manifest into the new page', async () => {
    const pagesApp = dashboardPagesRouter(db)
    const res = await pagesApp.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: 'builtin-token-dashboard' }),
      }),
    )
    expect(res.status).toBe(201)
    const page = (await res.json()) as DashboardPageResponse
    // The Token Dashboard preset leads with the tokens-timeline card.
    expect(page.manifest[0]?.id).toBe('tokens-timeline')
    expect(page.manifest.length).toBeGreaterThan(1)
    // Name falls back to the template's name when none is supplied.
    expect(page.name).toBe('Token Dashboard')
  })

  test('unknown templateId 404s', async () => {
    const pagesApp = dashboardPagesRouter(db)
    const res = await pagesApp.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId: 'does-not-exist' }),
      }),
    )
    expect(res.status).toBe(404)
  })
})
