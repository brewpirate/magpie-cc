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

test('dark background applied', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/`)
    const bg = await page.evaluate(
      () =>
        getComputedStyle(document.documentElement)
          .getPropertyValue('--bg')
          .trim() || getComputedStyle(document.body).backgroundColor,
    )
    expect(bg).toBeTruthy()
    const bodyBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    )
    expect(bodyBg).not.toBe('rgb(255, 255, 255)')
  } finally {
    await page.close()
  }
})
