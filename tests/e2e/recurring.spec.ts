import { expect, test } from "./fixtures";

test("entering a bill twice in quick succession records it once", async ({ page }) => {
  await page.goto("/recurring");
  const upcoming = page.getByRole("region", { name: "Upcoming" });
  const rent = upcoming.getByRole("listitem").filter({ hasText: "Maple Court Apartments" });
  await expect(rent).toHaveCount(1);

  // A double click sends two requests; the schedule's compare-and-advance lets only one through.
  await rent.getByRole("button", { name: "Enter" }).dblclick();
  await expect(rent).toHaveCount(0);

  await page.goto("/transactions?q=Maple%20Court%20Apartments&from=2026-12-01&to=2026-12-31");
  await expect(page.getByRole("link", { name: "Maple Court Apartments" })).toHaveCount(1);
});

test("the forecast and detected schedules are shown", async ({ page }) => {
  await page.goto("/recurring");
  await expect(page.getByRole("region", { name: "Forecast" })).toContainText("Everyday Checking");
  await expect(page.getByRole("region", { name: "Schedules" })).toContainText("Fernleaf Studio Payroll");
  await expect(page.getByRole("region", { name: "Schedules" })).toContainText("Every 2 weeks on Friday");
});

test("a new schedule appears with its next date", async ({ page }) => {
  await page.goto("/recurring");
  const form = page.getByRole("region", { name: "Schedules" });
  await form.getByLabel("Name").fill("E2E Streaming");
  await form.getByLabel("Amount").fill("9.99");
  await form.getByLabel("First due").fill("2026-12-10");
  await form.getByRole("button", { name: "Add schedule" }).click();

  const row = form.getByRole("row", { name: /E2E Streaming/ });
  await expect(row).toContainText("Every month on the 10th");
  await expect(row).toContainText("Dec 10, 2026");
  await expect(page.getByRole("region", { name: "Upcoming" })).toContainText("E2E Streaming");
});
