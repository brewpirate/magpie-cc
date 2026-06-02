import {
  TokensByModelResponseSchema,
  TokensByProjectResponseSchema,
  TokensCacheLeverageResponseSchema,
  TokensPromptDistributionResponseSchema,
  TokensSessionsResponseSchema,
  TokensSummaryResponseSchema,
  TokensTimelineResponseSchema,
} from '@magpie/core'
import { expect, test } from '@playwright/test'

// ---- Health ----

test('GET /api/health returns ok', async ({ request }) => {
  const response = await request.get('/api/health')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(body).toHaveProperty('ok', true)
})

test('GET /api/system/health returns structured health object', async ({ request }) => {
  const response = await request.get('/api/system/health')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(typeof body).toBe('object')
  expect(body).not.toBeNull()
})

// ---- Tokens ----

test('GET /api/tokens/summary returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/summary?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensSummaryResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

test('GET /api/tokens/timeline returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/timeline?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensTimelineResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

test('GET /api/tokens/by-model returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/by-model?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensByModelResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

test('GET /api/tokens/by-project returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/by-project?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensByProjectResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

test('GET /api/tokens/sessions returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/sessions?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensSessionsResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

test('GET /api/tokens/cache-leverage returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/cache-leverage?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensCacheLeverageResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

test('GET /api/tokens/prompt-distribution returns valid shape', async ({ request }) => {
  const response = await request.get('/api/tokens/prompt-distribution?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  const result = TokensPromptDistributionResponseSchema.safeParse(body)
  expect(result.success, result.success ? '' : JSON.stringify(result.error.issues)).toBe(true)
})

// ---- Sessions ----

test('GET /api/sessions returns array with total', async ({ request }) => {
  const response = await request.get('/api/sessions')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(typeof body.total).toBe('number')
  expect(Array.isArray(body.sessions)).toBe(true)
})

test('GET /api/sessions/live returns sessions array', async ({ request }) => {
  const response = await request.get('/api/sessions/live')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(Array.isArray(body.sessions)).toBe(true)
})

// ---- Skills ----

test('GET /api/skills returns skills array', async ({ request }) => {
  const response = await request.get('/api/skills')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(Array.isArray(body.skills)).toBe(true)
})

// ---- MCP ----

test('GET /api/mcp returns servers array', async ({ request }) => {
  const response = await request.get('/api/mcp')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(Array.isArray(body.servers)).toBe(true)
})

// ---- Projects ----

test('GET /api/projects returns list with projects array', async ({ request }) => {
  const response = await request.get('/api/projects?range=7d')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(Array.isArray(body.projects)).toBe(true)
})

// ---- OpenAPI ----

test('GET /api/openapi.json returns valid OpenAPI spec', async ({ request }) => {
  const response = await request.get('/api/openapi.json')
  expect(response.ok()).toBe(true)
  const body = await response.json()
  expect(body).toHaveProperty('openapi')
  expect(body).toHaveProperty('paths')
  expect(typeof body.paths).toBe('object')
})

// ---- Error handling ----

test('unknown /api route returns 404 JSON error', async ({ request }) => {
  const response = await request.get('/api/does-not-exist-abc123')
  expect(response.status()).toBe(404)
  const body = await response.json()
  expect(body).toHaveProperty('error')
})

test('missing session by ID returns 404 JSON error', async ({ request }) => {
  const response = await request.get('/api/sessions/00000000-0000-0000-0000-000000000000')
  expect(response.status()).toBe(404)
  const body = await response.json()
  expect(body).toHaveProperty('error')
})

test('tokens/summary with invalid range param returns error', async ({ request }) => {
  const response = await request.get('/api/tokens/summary?range=not-a-range')
  expect(response.status()).toBeGreaterThanOrEqual(400)
})
