import { test, expect } from '@playwright/test'

test('command palette opens with Cmd+K', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Meta+k')
  await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 2000 })
})

test('command palette closes on Escape', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Meta+k')
  await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 2000 })
  await page.keyboard.press('Escape')
  await expect(page.getByPlaceholder(/search/i)).not.toBeVisible()
})
