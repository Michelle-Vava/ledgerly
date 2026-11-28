import path from "node:path";
import { expect, test } from "./fixtures";

const SAMPLE = path.join(process.cwd(), "public", "samples", "sample-bank-export.csv");

test("import the sample file, skip duplicates, then undo", async ({ page }) => {
  await page.goto("/import");
  await page.getByLabel("1. Account").selectOption({ label: "Everyday Checking" });
  await page.getByLabel("2. CSV file exported from your bank").setInputFiles(SAMPLE);

  // The columns are guessed from the header row.
  await expect(page.getByLabel("Date format")).toHaveValue("MM/DD/YYYY");
  await page.getByRole("button", { name: "4. Preview" }).click();

  await expect(page.getByText("5 new")).toBeVisible();
  await expect(page.getByText("2 already in Everyday Checking")).toBeVisible();
  await expect(page.getByText(/2 can.t be read/)).toBeVisible();
  // Bank descriptions are tidied up.
  await expect(page.getByRole("cell", { name: "Lantern Hardware" })).toBeVisible();

  await page.getByRole("button", { name: /Import 5 transactions/ }).click();
  await expect(page.getByRole("heading", { name: /Imported 5 transactions into Everyday Checking/ })).toBeVisible();

  await page.goto("/transactions?q=Lantern%20Hardware");
  await expect(page.getByRole("link", { name: "Lantern Hardware" })).toHaveCount(1);

  await page.goto("/import");
  await page.getByRole("button", { name: "Undo import" }).first().click();
  await expect(page.getByText("Recent imports")).toHaveCount(0);
  await page.goto("/transactions?q=Lantern%20Hardware");
  await expect(page.getByText("Nothing matches these filters.")).toBeVisible();
});
