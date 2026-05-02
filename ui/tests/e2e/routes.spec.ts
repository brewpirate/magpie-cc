import { test, expect, beforeAll, afterAll } from 'bun:test'
import { chromium, type Browser } from 'playwright-core'

const BASE_URL = `http://127.0.0.1:${process.env.PORT ?? 8765}`
let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch()
})

afterAll(async () => {
  await browser.close()
})

test('command page loads without JS errors', async () => {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(`${BASE_URL}/`)
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByRole('link', { name: /command/i })).toBeVisible()
    expect(errors).toHaveLength(0)
  } finally {
    await page.close()
  }
})

test('activity page loads without JS errors', async () => {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(`${BASE_URL}/activity`)
    await expect(page.locator('body')).toBeVisible()
    expect(errors).toHaveLength(0)
  } finally {
    await page.close()
  }
})

test('skills page loads without JS errors', async () => {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(`${BASE_URL}/skills`)
    await expect(page.locator('body')).toBeVisible()
    expect(errors).toHaveLength(0)
  } finally {
    await page.close()
  }
})
