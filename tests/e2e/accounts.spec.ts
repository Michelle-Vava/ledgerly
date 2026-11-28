import { acceptNextDialog, expect, test } from "./fixtures";

test("the overview shows net worth and every account", async ({ page }) => {
  await page.goto("/accounts");
  await expect(page.getByRole("region", { name: "Net worth" })).toBeVisible();
  for (const name of ["Everyday Checking", "Rainy Day Savings", "Rewards Card", "Wallet"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
});

test("add, edit and delete an empty account", async ({ page }) => {
  await page.goto("/accounts");
  await page.getByRole("link", { name: "Add account" }).click();
  await page.getByLabel("Name", { exact: true }).fill("E2E Holiday Fund");
  await page.getByLabel("Type").selectOption({ label: "Savings" });
  await page.getByLabel("Balance on the opening date").fill("500");
  await page.getByRole("button", { name: "Add account" }).click();

  await expect(page.getByRole("heading", { name: "E2E Holiday Fund" })).toBeVisible();
  await expect(page.getByText("$500.00").first()).toBeVisible();

  await page.getByRole("link", { name: "Edit account" }).click();
  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(page.getByRole("link", { name: "E2E Holiday Fund" })).toHaveCount(0);
});

test("an account with history keeps its currency", async ({ page }) => {
  await page.goto("/accounts/acc_card/edit");
  await expect(page.getByLabel("Currency")).toBeDisabled();
  await expect(page.getByText("Fixed: this account already has transactions.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete account" })).toHaveCount(0);
});

test("the register pages through history", async ({ page }) => {
  await page.goto("/accounts/acc_checking");
  await expect(page.getByText(/Page 1 of \d+/)).toBeVisible();
  await page.getByRole("link", { name: "Older →" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByText(/Page 2 of \d+/)).toBeVisible();
});
