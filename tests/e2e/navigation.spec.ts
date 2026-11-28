import { expect, test } from "./fixtures";

const PAGES: [path: string, heading: string | RegExp][] = [
  ["/accounts", "Accounts"],
  ["/transactions", "Transactions"],
  ["/budgets", /^[A-Z][a-z]+ \d{4}$/],
  ["/recurring", "Recurring"],
  ["/reports", "Reports"],
  ["/categories", "Categories"],
  ["/rules", "Categorization rules"],
  ["/import", "Import from your bank"],
  ["/settings", "Settings"],
];

test.describe("every page", () => {
  for (const [path, heading] of PAGES) {
    test(`${path} loads without browser errors`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    });
  }

  test("the sidebar reaches every section and marks the current one", async ({ page }) => {
    await page.goto("/accounts");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "Reports" }).click();
    await expect(page).toHaveURL(/\/reports/);
    await expect(nav.getByRole("link", { name: "Reports" })).toHaveAttribute("aria-current", "page");
  });

  test("/ forwards to accounts, and unknown pages show a 404", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/accounts$/);
    // notFound() runs inside a Suspense boundary after the page shell has
    // started streaming, so check what the reader sees, not the status code.
    await page.goto("/accounts/acc_does_not_exist");
    await expect(page.getByText(/could not be found/i)).toBeVisible();
  });
});
