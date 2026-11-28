import { acceptNextDialog, expect, test } from "./fixtures";

test("reconcile checking against a statement, then undo", async ({ page }) => {
  await page.goto("/accounts/acc_checking");
  await page.getByRole("link", { name: "Reconcile" }).click();
  await expect(page.getByRole("heading", { name: "Reconcile Everyday Checking" })).toBeVisible();

  // First pass with a wrong balance, just to read what the ticked total comes to.
  await page.getByLabel(/Closing balance on the statement/).fill("0");
  await page.getByRole("button", { name: "Start reconciling" }).click();
  // exact: otherwise "Untick all" matches too.
  await page.getByRole("button", { name: "Tick all", exact: true }).click();
  await expect(page.getByRole("button", { name: "Finish reconciling" })).toBeDisabled();
  const clearedText = await page.getByText(/Cleared balance with ticked:/).innerText();
  const cleared = clearedText.replace(/^.*: /, "").replace(/[$,]/g, "");
  await page.getByRole("button", { name: "Cancel this reconciliation" }).click();

  // Now the real statement balance: ticking everything balances to zero.
  await page.getByLabel(/Closing balance on the statement/).fill(cleared);
  await page.getByRole("button", { name: "Start reconciling" }).click();
  await page.getByRole("button", { name: "Tick all", exact: true }).click();
  await expect(page.getByRole("region", { name: "Balance check" })).toContainText("Matches the statement");
  await page.getByRole("button", { name: "Finish reconciling" }).click();

  const history = page.getByRole("listitem").filter({ hasText: /Statement of/ });
  await expect(history).toHaveCount(1);

  // Reconciled rows are marked, and locked against edits.
  await page.goto("/accounts/acc_checking");
  await expect(page.getByText("Reconciled").first()).toBeVisible();

  await page.goto("/accounts/acc_checking/reconcile");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Start reconciling" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /Statement of/ })).toHaveCount(0);
});

test("a gap can be closed with a confirmed adjustment", async ({ page }) => {
  await page.goto("/accounts/acc_cash/reconcile");
  await page.getByLabel(/Closing balance on the statement/).fill("1");
  await page.getByRole("button", { name: "Start reconciling" }).click();
  await page.getByRole("button", { name: "Tick all", exact: true }).click();
  acceptNextDialog(page);
  await page.getByRole("button", { name: /Finish with a .* adjustment/ }).click();
  await expect(page.getByText("with an adjustment")).toBeVisible();

  // Undo removes the adjustment again.
  await page.getByRole("button", { name: "Undo" }).click();
  await page.goto("/transactions?q=Reconciliation%20adjustment");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
});
