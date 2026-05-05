import { TokensTreemapResponseSchema } from '@helios/core'
import { expect, test } from '@playwright/test'

// ---- API shape tests ----

test('GET /api/tokens/treemap?group_by=project returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/treemap?range=7d&group_by=project')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensTreemapResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
  expect(body.group_by).toBe('project')
  expect(Array.isArray(body.nodes)).toBe(true)
  if (body.nodes.length > 0) {
    const node = body.nodes[0]
    expect(typeof node.primary).toBe('string')
    expect(typeof node.secondary).toBe('string')
    expect(typeof node.tokens).toBe('number')
    expect(typeof node.session_count).toBe('number')
  }
})

test('GET /api/tokens/treemap?group_by=model returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/treemap?range=7d&group_by=model')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensTreemapResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
  expect(body.group_by).toBe('model')
})

test('GET /api/tokens/treemap?group_by=tool returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/treemap?range=7d&group_by=tool')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensTreemapResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
  expect(body.group_by).toBe('tool')
})

test('GET /api/tokens/treemap defaults to project grouping', async ({ request }) => {
  const response = await request.get('/api/tokens/treemap?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(body.group_by).toBe('project')
})

test('GET /api/tokens/treemap rejects invalid group_by', async ({ request }) => {
  const response = await request.get('/api/tokens/treemap?range=7d&group_by=invalid')
  expect(response.status()).toBeGreaterThanOrEqual(400)
})

// ---- UI interaction tests ----

test('tokens page renders treemap card without JS errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/tokens?range=7d')
  await expect(page.locator('body')).toBeVisible()
  await expect(page.getByText('Token Treemap')).toBeVisible()
  expect(errors, `JS errors: ${errors.join(', ')}`).toHaveLength(0)
})

test('treemap group-by dropdown switches between modes', async ({ page }) => {
  await page.goto('/tokens?range=7d')
  const dropdown = page.getByRole('combobox').filter({ hasText: /project|model|tool/i })
  await expect(dropdown).toBeVisible()

  // Default is "By Project"
  await expect(dropdown).toHaveValue('project')

  // Switch to "By Model"
  await dropdown.selectOption('model')
  await expect(dropdown).toHaveValue('model')
  // Subtitle should update
  await expect(page.getByText(/click a model to drill in/i)).toBeVisible()

  // Switch to "By Tool"
  await dropdown.selectOption('tool')
  await expect(dropdown).toHaveValue('tool')
  await expect(page.getByText(/click a tool to drill in/i)).toBeVisible()
  // Tool mode labels the metric differently
  await expect(page.getByText('sized by call count')).toBeVisible()
})

test('treemap drill-down shows breadcrumb and back link', async ({ page }) => {
  await page.goto('/tokens?range=7d')

  // Wait for treemap SVG to render
  const treemapSvg = page.locator('svg').last()
  await expect(treemapSvg).toBeVisible()

  // Find clickable primary cells (depth-1 <g role="button"> elements)
  const primaryCells = page.locator('g[role="button"]')
  const cellCount = await primaryCells.count()

  if (cellCount === 0) {
    // No data — skip drill-down assertions
    test.info().annotations.push({ type: 'note', description: 'No treemap cells to click — skipping drill-down check' })
    return
  }

  // Click first primary cell to drill in
  await primaryCells.first().click()

  // Breadcrumb should appear
  await expect(page.getByText(/all projects/i)).toBeVisible()

  // Subtitle changes to "breakdown"
  await expect(page.getByText(/breakdown/i)).toBeVisible()

  // Back link navigates up
  await page.getByText(/all projects/i).click()
  await expect(page.getByText(/click a project to drill in/i)).toBeVisible()
})
