"use server";

import { refresh } from "next/cache";
import { setSetting } from "@/db/account-repository";
import { clearEverything, restoreAll } from "@/db/backup-repository";
import { LedgerValidationError, insertCategories } from "@/db/repository";
import { defaultCategories } from "@/domain/default-categories";
import { MAX_BACKUP_BYTES, parseBackup } from "@/domain/backup";
import { todayISO } from "@/lib/dates";
import { isCurrencyCode } from "@/lib/money";
import { getWritableDb, getWriter } from "@/server/db";
import { loadDemoData } from "@/server/demo";

export interface SettingsState {
  error?: string;
  message?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

export async function saveMainCurrency(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const value = text(formData, "mainCurrency");
  if (value !== "" && !isCurrencyCode(value)) return { error: "Unknown currency." };
  setSetting(await getWritableDb(), "mainCurrency", value === "" ? null : value);
  refresh();
  return { message: value === "" ? "Budgets and reports will use the currency most accounts use." : `Budgets and reports now use ${value}.` };
}

/**
 * Replaces everything with the contents of a backup file. The file is
 * checked completely first, and the swap happens in one database
 * transaction, so a bad file never leaves the ledger half replaced.
 */
export async function restoreBackup(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  if (text(formData, "confirm").trim().toUpperCase() !== "RESTORE") return { error: "Type RESTORE to confirm." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a backup file." };
  if (file.size > MAX_BACKUP_BYTES) return { error: "That file is too large to be a Ledgerly backup." };

  const parsed = parseBackup(await file.text());
  if (!parsed.ok) return { error: parsed.error };
  try {
    const { db, actor } = await getWriter("owner");
    restoreAll(db, parsed.backup.data, { ...actor, label: `Restored a backup` });
  } catch (error) {
    // Nothing was changed: the restore runs in one transaction that rolled back.
    if (error instanceof LedgerValidationError) return { error: `The backup's transactions don't add up: ${error.message}` };
    const cause = (error as { cause?: { message?: string } }).cause?.message ?? (error as Error).message;
    if (/constraint/i.test(cause)) return { error: `The backup refers to records that don't exist or repeats an id (${cause}). Nothing was changed.` };
    throw error;
  }
  refresh();
  const d = parsed.backup.data;
  return { message: `Restored ${d.accounts.length} accounts and ${d.transactions.length} transactions.` };
}

export async function loadDemo(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  if (text(formData, "confirm").trim().toUpperCase() !== "DEMO") return { error: "Type DEMO to confirm." };
  const { db, actor } = await getWriter("owner");
  const summary = loadDemoData(db, todayISO(), undefined, { ...actor, label: "Loaded the demo household" });
  refresh();
  return { message: `Loaded the demo household: ${summary.transactions} transactions across ${summary.accounts} accounts.` };
}

export async function deleteEverything(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  if (text(formData, "confirm").trim().toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  const db = await getWritableDb("owner");
  db.transaction(() => {
    clearEverything(db);
    // Start fresh, not empty: the starter categories make the app usable straight away.
    insertCategories(db, defaultCategories());
  });
  refresh();
  return { message: "Everything was deleted. The starter categories are back; add an account or restore a backup to begin." };
}
