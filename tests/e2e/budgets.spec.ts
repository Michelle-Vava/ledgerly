import { expect, test } from "./fixtures";

test("save a budget and see it after a reload", async ({ page }) => {
  await page.goto("/budgets?month=2026-10");
  await expect(page.getByRole("heading", { name: "October 2026" })).toBeVisible();
  const groceries = page.getByLabel("Budget for Groceries");
  await groceries.fill("800");
  await expect(page.getByText("Unsaved changes")).toBeVisible();

  await page.getByRole("button", { name: "Save budget" }).click();
  await expect(page.getByText("Budget saved.")).toBeVisible();
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel("Budget for Groceries")).toHaveValue("800.00");
});

test("an invalid amount saves nothing and keeps the other edits", async ({ page }) => {
  await page.goto("/budgets?month=2026-09");
  await page.getByLabel("Budget for Dining out").fill("333");
  await page.getByLabel("Budget for Coffee").fill("abc");
  await page.getByRole("button", { name: "Save budget" }).click();
  await expect(page.getByText("Fix the highlighted amounts; nothing was saved.")).toBeVisible();
  await expect(page.getByLabel("Budget for Dining out")).toHaveValue("333");

  await page.reload();
  await expect(page.getByLabel("Budget for Dining out")).toHaveValue("300.00");
});

test("months can be browsed", async ({ page }) => {
  await page.goto("/budgets?month=2026-10");
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "September 2026" })).toBeVisible();
});
