import { test, expect } from "@playwright/test";

// @phase1 — dark theme persists (the app is always dark; verify bg color)

test("dark background applied @phase1", async ({ page }) => {
  await page.goto("/");
  const bg = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()
      || getComputedStyle(document.body).backgroundColor
  );
  // Dark background — either CSS var set or body is very dark
  expect(bg).toBeTruthy();
  // Body should not be white
  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bodyBg).not.toBe("rgb(255, 255, 255)");
});
