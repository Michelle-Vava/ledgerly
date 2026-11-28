import { expect, test } from "./fixtures";

test("charts render with their table views", async ({ page }) => {
  await page.goto("/reports?range=12m");
  await expect(page.getByRole("img", { name: /^Income and spending by month/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Spending by category/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Net worth by month/ })).toBeVisible();

  const flows = page.locator("section", { has: page.getByRole("heading", { name: "Income and spending by month" }) });
  await flows.getByText("Show as table").click();
  await expect(flows.getByRole("cell", { name: "November 2026" })).toBeVisible();
});

test("a category bar opens its transactions", async ({ page }) => {
  await page.goto("/reports?range=12m");
  await page.getByRole("link", { name: /^Groceries:/ }).click();
  await expect(page).toHaveURL(/\/transactions\?category=cat_groceries/);
  await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();
});

test("changing the range changes every figure", async ({ page }) => {
  await page.goto("/reports?range=12m");
  // The stat tile, not the chart legend or table header that share the word.
  const spending = page.getByRole("region", { name: "Summary" }).getByText("Spending", { exact: true }).locator("..");
  const yearly = await spending.innerText();
  await page.getByRole("link", { name: "Last 3 months" }).click();
  await expect(page).toHaveURL(/range=3m/);
  await expect(page.getByRole("link", { name: /Last 3 months/ })).toHaveAttribute("aria-current", "page");
  await expect(spending).not.toHaveText(yearly);
});
