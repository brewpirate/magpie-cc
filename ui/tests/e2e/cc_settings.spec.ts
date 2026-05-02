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

test('settings page loads via nav link without JS errors', async () => {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(`${BASE_URL}/`)
    await page.getByRole('link', { name: /settings/i }).click()
    await expect(page).toHaveURL(/\/settings/)
    await expect(page.locator('body')).toBeVisible()
    expect(errors).toHaveLength(0)
  } finally {
    await page.close()
  }
})

test('settings page loads directly without JS errors', async () => {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(page.locator('body')).toBeVisible()
    expect(errors).toHaveLength(0)
  } finally {
    await page.close()
  }
})

test('all six section cards are visible', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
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
  } finally {
    await page.close()
  }
})

test('each section has a Save button', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(page.getByText('General').first()).toBeVisible({ timeout: 5000 })
    const saveButtons = page.getByRole('button', { name: 'Save' })
    await expect(saveButtons.first()).toBeVisible()
    const count = await saveButtons.count()
    expect(count).toBeGreaterThanOrEqual(6)
  } finally {
    await page.close()
  }
})

test('Backups card is visible below the sections', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(page.getByText('Backups').first()).toBeVisible({ timeout: 5000 })
  } finally {
    await page.close()
  }
})

test('General section model select is present and interactive', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(page.getByText('General').first()).toBeVisible({ timeout: 5000 })
    const modelSelect = page.locator('select').first()
    await expect(modelSelect).toBeVisible()
  } finally {
    await page.close()
  }
})

test('Environment Variables section Add row button is clickable', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(
      page.getByText('Environment Variables').first(),
    ).toBeVisible({ timeout: 5000 })
    const addRowButton = page.getByText('Add row').first()
    await expect(addRowButton).toBeVisible()
    await addRowButton.click()
    const keyInputs = page.locator("input[placeholder='KEY']")
    await expect(keyInputs.first()).toBeVisible()
  } finally {
    await page.close()
  }
})

test('Permissions section Add entry buttons are present', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(page.getByText('Permissions').first()).toBeVisible({
      timeout: 5000,
    })
    const addEntryButtons = page.getByText('Add entry')
    const count = await addEntryButtons.count()
    expect(count).toBeGreaterThanOrEqual(3)
  } finally {
    await page.close()
  }
})

test('Hooks section contains all five hook type collapsibles', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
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
  } finally {
    await page.close()
  }
})

test('clicking a hook type collapsible expands it and shows Add rule', async () => {
  const page = await browser.newPage()
  try {
    await page.goto(`${BASE_URL}/settings`)
    await expect(page.getByText('PreToolUse').first()).toBeVisible({
      timeout: 5000,
    })
    await page.getByText('PreToolUse').first().click()
    await expect(page.getByText('Add rule').first()).toBeVisible({
      timeout: 2000,
    })
  } finally {
    await page.close()
  }
})
