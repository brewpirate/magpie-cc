import { test, expect } from '@playwright/test'

test('settings page loads via nav link without JS errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('link', { name: /settings/i }).click()
  await expect(page).toHaveURL(/\/settings/)
  await expect(page.locator('body')).toBeVisible()
  expect(errors).toHaveLength(0)
})

test('settings page loads directly without JS errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/settings')
  await expect(page.locator('body')).toBeVisible()
  expect(errors).toHaveLength(0)
})

test('all six section cards are visible', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('General').first()).toBeVisible({ timeout: 5000 })
  for (const heading of [
    'General',
    'UI & Experience',
    'Environment Variables',
    'Permissions',
    'Hooks',
    'Attribution',
  ]) {
    await expect(page.getByText(heading).first()).toBeVisible()
  }
})

test('each section has a Save button', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('General').first()).toBeVisible({ timeout: 5000 })
  const saveButtons = page.getByRole('button', { name: 'Save' })
  await expect(saveButtons.first()).toBeVisible()
  const count = await saveButtons.count()
  expect(count).toBeGreaterThanOrEqual(6)
})

test('Backups card is visible below the sections', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('Backups').first()).toBeVisible({ timeout: 5000 })
})

test('General section model select is present and interactive', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('General').first()).toBeVisible({ timeout: 5000 })
  const modelSelect = page.locator('select').first()
  await expect(modelSelect).toBeVisible()
})

test('Environment Variables section Add row button is clickable', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('Environment Variables').first()).toBeVisible({ timeout: 5000 })
  const addRowButton = page.getByText('Add row').first()
  await expect(addRowButton).toBeVisible()
  await addRowButton.click()
  const keyInputs = page.locator("input[placeholder='KEY']")
  await expect(keyInputs.first()).toBeVisible()
})

test('Permissions section Add entry buttons are present', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('Permissions').first()).toBeVisible({ timeout: 5000 })
  const addEntryButtons = page.getByText('Add entry')
  const count = await addEntryButtons.count()
  expect(count).toBeGreaterThanOrEqual(3)
})

test('Hooks section contains all five hook type collapsibles', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('Hooks').first()).toBeVisible({ timeout: 5000 })
  for (const hookType of [
    'PreToolUse',
    'PostToolUse',
    'Notification',
    'Stop',
    'SubagentStop',
  ]) {
    await expect(page.getByText(hookType).first()).toBeVisible()
  }
})

test('clicking a hook type collapsible expands it and shows Add rule', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByText('PreToolUse').first()).toBeVisible({ timeout: 5000 })
  await page.getByText('PreToolUse').first().click()
  await expect(page.getByText('Add rule').first()).toBeVisible({ timeout: 2000 })
})
