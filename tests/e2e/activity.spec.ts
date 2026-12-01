import { acceptNextDialog, expect, test } from "./fixtures";

test("every change is journaled, attributed, undoable, and the books still balance", async ({ page }) => {
  await page.goto("/transactions/new");
  await page.getByLabel("Paid to").fill("E2E Undo Me");
  await page.getByLabel("Amount (USD)").fill("7.77");
  await page.getByRole("button", { name: "Add transaction" }).click();
  await expect(page).toHaveURL(/\/transactions$/);

  await page.goto("/activity");
  await expect(page.getByRole("region", { name: "Ledger check" })).toContainText("The books balance.");
  const latest = page.getByRole("region", { name: "Recent changes" }).getByRole("listitem").first();
  await expect(latest).toContainText("Added a transaction");
  await expect(latest).toContainText("Alex Rivera");
  await expect(latest).toContainText("Added E2E Undo Me -$7.77");

  acceptNextDialog(page);
  await latest.getByRole("button", { name: "Undo" }).click();
  const undone = page.getByRole("region", { name: "Recent changes" }).getByRole("listitem").first();
  await expect(undone).toContainText("Undid “Added a transaction”");
  await expect(undone).toContainText("Deleted E2E Undo Me -$7.77");
  await expect(page.getByRole("region", { name: "Ledger check" })).toContainText("The books balance.");

  await page.goto("/transactions?q=E2E%20Undo%20Me");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
});

test("the trial balance adds up to zero", async ({ page }) => {
  await page.goto("/activity");
  await page.getByText("Trial balance").click();
  await expect(page.getByRole("row", { name: /Total \(USD\)/ })).toContainText("$0.00");
});
