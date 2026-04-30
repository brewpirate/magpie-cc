import { test, expect } from "@playwright/test";

// @phase1 — command palette opens and closes

test("command palette opens with Cmd+K @phase1", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Meta+k");
  // Palette input visible
  await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 2000 });
});

test("command palette closes on Escape @phase1", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Meta+k");
  await expect(page.getByPlaceholder(/search/i)).toBeVisible({ timeout: 2000 });
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder(/search/i)).not.toBeVisible();
});
