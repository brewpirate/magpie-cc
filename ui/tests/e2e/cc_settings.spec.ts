import { test, expect } from "@playwright/test";

// Settings management page — navigation, section rendering, and basic interactions.

test("settings page loads via nav link without JS errors @phase3", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await page.getByRole("link", { name: /settings/i }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.locator("body")).toBeVisible();
  expect(errors).toHaveLength(0);
});

test("settings page loads directly without JS errors @phase3", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/settings");
  await expect(page.locator("body")).toBeVisible();
  expect(errors).toHaveLength(0);
});

test("all six section cards are visible @phase3", async ({ page }) => {
  await page.goto("/settings");

  // Wait for the page to finish loading (skeleton replaced by content)
  await expect(page.getByText("General").first()).toBeVisible({ timeout: 5000 });

  for (const heading of ["General", "UI & Experience", "Environment Variables", "Permissions", "Hooks", "Attribution"]) {
    await expect(page.getByText(heading).first()).toBeVisible();
  }
});

test("each section has a Save button @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("General").first()).toBeVisible({ timeout: 5000 });

  // All SectionCards render a Save button in their footer
  const saveButtons = page.getByRole("button", { name: "Save" });
  await expect(saveButtons.first()).toBeVisible();
  const count = await saveButtons.count();
  // Six sections each have a Save button
  expect(count).toBeGreaterThanOrEqual(6);
});

test("Backups card is visible below the sections @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Backups").first()).toBeVisible({ timeout: 5000 });
});

test("General section model select is present and interactive @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("General").first()).toBeVisible({ timeout: 5000 });

  // The model select should be visible inside the General card
  const modelSelect = page.locator("select").first();
  await expect(modelSelect).toBeVisible();
});

test("Environment Variables section Add row button is clickable @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Environment Variables").first()).toBeVisible({ timeout: 5000 });

  const addRowBtn = page.getByText("Add row").first();
  await expect(addRowBtn).toBeVisible();
  await addRowBtn.click();

  // A new row with key/value inputs should appear
  const keyInputs = page.locator("input[placeholder='KEY']");
  await expect(keyInputs.first()).toBeVisible();
});

test("Permissions section Add entry buttons are present @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Permissions").first()).toBeVisible({ timeout: 5000 });

  const addEntryBtns = page.getByText("Add entry");
  const count = await addEntryBtns.count();
  // allow, deny, ask, additionalDirectories — at least 3 Add entry buttons
  expect(count).toBeGreaterThanOrEqual(3);
});

test("Hooks section contains all five hook type collapsibles @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Hooks").first()).toBeVisible({ timeout: 5000 });

  for (const hookType of ["PreToolUse", "PostToolUse", "Notification", "Stop", "SubagentStop"]) {
    await expect(page.getByText(hookType).first()).toBeVisible();
  }
});

test("clicking a hook type collapsible expands it and shows Add rule @phase3", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("PreToolUse").first()).toBeVisible({ timeout: 5000 });

  await page.getByText("PreToolUse").first().click();

  await expect(page.getByText("Add rule").first()).toBeVisible({ timeout: 2000 });
});
