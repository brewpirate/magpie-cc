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

test('settings drawer opens via gear icon', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/`)
    await page.getByRole('button', { name: /open settings/i }).click()
    await expect(
      page.getByRole('dialog', { name: /settings/i }),
    ).toBeVisible({ timeout: 2000 })
  } finally {
    await page.close()
  }
})

test('settings drawer closes on Escape', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/`)
    await page.getByRole('button', { name: /open settings/i }).click()
    await expect(
      page.getByRole('dialog', { name: /settings/i }),
    ).toBeVisible({ timeout: 2000 })
    await page.keyboard.press('Escape')
    await expect(
      page.getByRole('dialog', { name: /settings/i }),
    ).not.toBeVisible()
  } finally {
    await page.close()
  }
})
