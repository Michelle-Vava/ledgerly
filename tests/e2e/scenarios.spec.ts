import { acceptNextDialog, expect, test } from "./fixtures";

test("a template becomes a live, saveable scenario", async ({ page }) => {
  await page.goto("/scenarios");
  await expect(page.getByRole("region", { name: "Starting point" })).toContainText("Cash you can spend");
  await page.getByRole("region", { name: "Start a scenario" }).locator("form").filter({ hasText: "Take a car loan" }).getByRole("button", { name: "Try it" }).click();
  await expect(page).toHaveURL(/\/scenarios\/scn_/);

  await expect(page.getByLabel("Scenario name")).toHaveValue("Take a car loan");
  const outcome = page.getByRole("region", { name: "Outcome" });
  await expect(outcome).toContainText("Interest paid");
  await expect(outcome).not.toContainText("No new loans");
  await expect(page.getByRole("img", { name: /Projected cash/ })).toBeVisible();

  // Recalculates in the browser as you type.
  const change = page.getByRole("listitem", { name: /Take a loan/ });
  await expect(change).toContainText("$303.43 a month");
  await change.getByLabel("Borrow").fill("20000");
  await expect(change).toContainText("$404.57 a month");

  await page.getByLabel("Scenario name").fill("E2E bigger car loan");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Save scenario" }).click();
  await expect(page.getByText("Scenario saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Scenario name")).toHaveValue("E2E bigger car loan");
  await expect(page.getByRole("listitem", { name: /Take a loan/ }).getByLabel("Borrow")).toHaveValue("20000.00");

  await page.getByRole("link", { name: "← All scenarios" }).click();
  const saved = page.getByRole("region", { name: "Saved scenarios" }).getByRole("link", { name: /E2E bigger car loan/ });
  await expect(saved).toContainText("1 change · 24 months");
  await expect(saved).toContainText(/-\$/);
});

test("an incomplete change is flagged and can't be saved until fixed", async ({ page }) => {
  await page.goto("/scenarios");
  await page.getByLabel("Or start from scratch").fill("E2E side job");
  await page.getByRole("button", { name: "New scenario" }).click();
  await expect(page).toHaveURL(/\/scenarios\/scn_/);
  await expect(page.getByText("No changes yet")).toBeVisible();

  await page.getByLabel("Kind of change").selectOption({ label: "New monthly income or cost" });
  await page.getByRole("button", { name: "Add change" }).click();
  const change = page.getByRole("listitem", { name: /New monthly income or cost/ });
  await change.getByLabel("Name").fill("Weekend tutoring");
  await change.getByLabel("Direction").selectOption({ label: "Money in" });
  await change.getByLabel("Each month").fill("");
  await expect(change.getByRole("alert")).toContainText("Enter a monthly amount");

  await page.getByRole("button", { name: "Save scenario" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Some changes aren't complete yet" })).toBeVisible();

  await change.getByLabel("Each month").fill("450");
  await expect(change.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Outcome" })).toContainText("vs. no changes");
  await page.getByRole("button", { name: "Save scenario" }).click();
  await expect(page.getByText("Scenario saved.")).toBeVisible();

  acceptNextDialog(page);
  await page.getByRole("button", { name: "Delete scenario" }).click();
  await expect(page).toHaveURL(/\/scenarios$/);
  await expect(page.getByRole("region", { name: "Saved scenarios" })).not.toContainText("E2E side job");
});
