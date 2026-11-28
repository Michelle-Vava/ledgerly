import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";

/*
 * Runs last (files run in name order): it deletes everything and restores
 * it from a backup, which proves the backup is complete.
 */

test("back up, delete everything, and restore", async ({ page }) => {
  await page.goto("/settings");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /full backup/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^ledgerly-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = await download.path();
  const backup = JSON.parse(await readFile(backupPath, "utf8"));
  expect(backup.format).toBe("ledgerly-backup");

  await page.getByLabel(/Type DELETE/).fill("DELETE");
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByText(/Everything was deleted/)).toBeVisible();
  await page.goto("/accounts");
  await expect(page.getByText("No accounts yet.")).toBeVisible();

  await page.goto("/settings");
  await page.locator('input[type="file"][name="file"]').setInputFiles(backupPath);
  await page.getByLabel(/Type RESTORE/).fill("RESTORE");
  await page.getByRole("button", { name: "Restore backup" }).click();
  await expect(page.getByText(new RegExp(`Restored ${backup.data.accounts.length} accounts and ${backup.data.transactions.length} transactions`))).toBeVisible();

  await page.goto("/accounts");
  await expect(page.getByRole("link", { name: "Everyday Checking" })).toBeVisible();
});

test("a restore without confirmation changes nothing", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Restore backup" }).click();
  await expect(page.getByText("Type RESTORE to confirm.")).toBeVisible();
});

test("the CSV export opens as UTF-8 with a header row", async ({ page }) => {
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /transactions \(\.csv\)/ }).click()]);
  const text = await readFile(await download.path(), "utf8");
  expect(text.startsWith("﻿Date,Account,Payee,Category,Memo,Amount,Currency,Status,Type,Transaction ID")).toBe(true);
});
