import { test, expect } from "@playwright/test";

// @phase3 — settings drawer opens and closes

test("settings drawer opens via gear icon @phase3", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /open settings/i }).click();
  await expect(page.getByRole("dialog", { name: /settings/i })).toBeVisible({ timeout: 2000 });
});

test("settings drawer closes on Escape @phase3", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /open settings/i }).click();
  await expect(page.getByRole("dialog", { name: /settings/i })).toBeVisible({ timeout: 2000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /settings/i })).not.toBeVisible();
});
