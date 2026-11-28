import { acceptNextDialog, expect, test } from "./fixtures";

const search = (q: string) => `/transactions?q=${encodeURIComponent(q)}`;

test("add, edit and delete an expense", async ({ page }) => {
  await page.goto("/transactions/new");
  await page.getByLabel("Paid to").fill("E2E Corner Shop");
  await page.getByLabel("Amount (USD)").fill("12.34");
  await page.getByLabel("Category").selectOption({ label: "Groceries" });
  await page.getByRole("button", { name: "Add transaction" }).click();

  await expect(page).toHaveURL(/\/transactions$/);
  await page.goto(search("E2E Corner Shop"));
  await expect(page.getByRole("row", { name: /E2E Corner Shop/ })).toContainText("-$12.34");
  await expect(page.getByRole("row", { name: /E2E Corner Shop/ })).toContainText("Groceries");

  await page.getByRole("link", { name: "E2E Corner Shop" }).click();
  await expect(page.getByRole("heading", { name: "Edit transaction" })).toBeVisible();
  await page.getByLabel("Amount (USD)").fill("20");
  await page.getByRole("button", { name: "Save changes" }).click();
  // Saving returns to the filtered list it came from.
  await expect(page).toHaveURL(/q=E2E/);
  await expect(page.getByRole("row", { name: /E2E Corner Shop/ })).toContainText("-$20.00");

  await page.getByRole("link", { name: "E2E Corner Shop" }).click();
  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete transaction" }).click();
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
});

test("a validation error keeps what was typed", async ({ page }) => {
  await page.goto("/transactions/new");
  await page.getByLabel("Paid to").fill("E2E Half Typed");
  await page.getByRole("button", { name: "Add transaction" }).click();
  await expect(page.getByText("Enter an amount.")).toBeVisible();
  await expect(page.getByLabel("Paid to")).toHaveValue("E2E Half Typed");
});

test("split an expense across two categories", async ({ page }) => {
  await page.goto("/transactions/new");
  await page.getByLabel("Paid to").fill("E2E Split Shop");
  await page.getByLabel("Amount (USD)").fill("100");
  await page.getByRole("button", { name: "Split…" }).click();
  await page.getByLabel("Line 1 category").selectOption({ label: "Food · Groceries" });
  await page.getByLabel("Line 1 amount").fill("60");
  await expect(page.getByText("$40.00 unassigned")).toBeVisible();
  await page.getByLabel("Line 2 category").selectOption({ label: "Lifestyle · Shopping" });
  await page.getByLabel("Line 2 amount").fill("40");
  await expect(page.getByText("Fully assigned")).toBeVisible();
  await page.getByRole("button", { name: "Add transaction" }).click();

  await page.goto(search("E2E Split Shop"));
  await expect(page.getByRole("row", { name: /E2E Split Shop/ })).toContainText("Split (2)");
  // Filtering by either category finds it.
  await page.goto(`${search("E2E Split Shop")}&category=cat_shopping`);
  await expect(page.getByRole("row", { name: /E2E Split Shop/ })).toBeVisible();
});

test("a transfer shows in both accounts", async ({ page }) => {
  await page.goto("/transactions/new");
  await page.getByText("Transfer", { exact: true }).click();
  await page.getByLabel("From account").selectOption({ label: "Everyday Checking" });
  await page.getByLabel("To account").selectOption({ label: "Rainy Day Savings" });
  await page.getByLabel("Amount (USD)").fill("123.45");
  await page.getByLabel("Memo").fill("E2E transfer");
  await page.getByRole("button", { name: "Add transaction" }).click();

  await page.goto(search("E2E transfer"));
  const rows = page.getByRole("row", { name: /E2E transfer/ });
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "-$123.45" })).toContainText("Everyday Checking");
  await expect(rows.filter({ hasText: "$123.45" }).filter({ hasNotText: "-$" })).toContainText("Rainy Day Savings");
});

test("filters live in the URL", async ({ page }) => {
  await page.goto("/transactions");
  await page.getByLabel("Search").fill("maple court");
  // Pinned to the demo period: the recurring test enters December's rent first.
  await page.getByLabel("To", { exact: true }).fill("2026-11-30");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/q=maple\+court/);
  await expect(page).toHaveURL(/to=2026-11-30/);
  // One rent payment a month in the 18 months of demo data.
  await expect(page.getByRole("link", { name: "Maple Court Apartments" })).toHaveCount(18);
  await expect(page.getByText("18 transactions")).toBeVisible();
});
