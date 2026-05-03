import { test, expect } from '@playwright/test'

test('command page loads without JS errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('body')).toBeVisible()
  await expect(page.getByRole('link', { name: /command/i })).toBeVisible()
  expect(errors).toHaveLength(0)
})

test('activity page loads without JS errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/activity')
  await expect(page.locator('body')).toBeVisible()
  expect(errors).toHaveLength(0)
})

test('skills page loads without JS errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/skills')
  await expect(page.locator('body')).toBeVisible()
  expect(errors).toHaveLength(0)
})
