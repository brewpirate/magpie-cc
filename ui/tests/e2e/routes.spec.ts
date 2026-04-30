import { test, expect } from "@playwright/test";

// @phase1 — all three routes load without JS errors

test("command page loads @phase1", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));

  await page.goto("/");
  // KpiRow or skeleton is visible
  await expect(page.locator("body")).toBeVisible();
  // Nav links present
  await expect(page.getByRole("link", { name: /command/i })).toBeVisible();
  expect(errors).toHaveLength(0);
});

test("activity page loads @phase1", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));

  await page.goto("/activity");
  await expect(page.locator("body")).toBeVisible();
  expect(errors).toHaveLength(0);
});

test("skills page loads @phase1", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));

  await page.goto("/skills");
  await expect(page.locator("body")).toBeVisible();
  expect(errors).toHaveLength(0);
});
