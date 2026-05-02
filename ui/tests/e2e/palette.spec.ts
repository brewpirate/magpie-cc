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

test('command palette opens with Cmd+K', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/`)
    await page.keyboard.press('Meta+k')
    await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 2000 })
  } finally {
    await page.close()
  }
})

test('command palette closes on Escape', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/`)
    await page.keyboard.press('Meta+k')
    await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 2000 })
    await page.keyboard.press('Escape')
    await expect(page.getByPlaceholder(/search/i)).not.toBeVisible()
  } finally {
    await page.close()
  }
})
