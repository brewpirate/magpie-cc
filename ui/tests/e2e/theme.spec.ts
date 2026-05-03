import { test, expect } from '@playwright/test'

test('dark background applied', async ({ page }) => {
  await page.goto('/')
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
})
