/** Whole-database operations: backup, restore, wipe, and loading demo data. */
import type { BackupData } from "@/domain/backup";
import { listBudgets, listRolloverCategoryIds, setBudgets, setRollover } from "./budget-repository";
import { listRules } from "./category-repository";
import type { Db } from "./client";
import { listSettings, setSetting } from "./account-repository";
import { resetJournal, type JournalMeta } from "./journal-repository";
import { listSchedules, insertSchedule } from "./recurring-repository";
import { listScenarios, saveScenario } from "./scenario-repository";
import { insertAccounts, insertCategories, insertTransactions, listAccounts, listCategories, listTransactions } from "./repository";
import {
  accounts,
  budgetSettings,
  budgets,
  categories,
  categoryRules,
  importBatches,
  importProfiles,
  recurringSchedules,
  scenarios,
  settings,
  transactions,
} from "./schema";

export function exportAll(db: Db): BackupData {
  return {
    accounts: listAccounts(db),
    categories: listCategories(db),
    transactions: listTransactions(db),
    rules: listRules(db),
    budgets: listBudgets(db),
    rolloverCategoryIds: [...listRolloverCategoryIds(db)].sort(),
    schedules: listSchedules(db),
    settings: listSettings(db),
    scenarios: listScenarios(db),
  };
}

/** Removes every row from every table, children first. */
export function clearEverything(db: Db): void {
  db.transaction(() => {
    // Transactions take their splits and import-batch links with them (ON DELETE CASCADE).
    db.delete(transactions).run();
    db.delete(importBatches).run();
    db.delete(importProfiles).run();
    db.delete(recurringSchedules).run();
    db.delete(categoryRules).run();
    db.delete(budgets).run();
    db.delete(budgetSettings).run();
    db.delete(categories).run();
    db.delete(accounts).run();
    db.delete(settings).run();
    db.delete(scenarios).run();
    // A wiped (or restored) ledger starts a new journal; its history went with it.
    resetJournal(db);
  });
}

/**
 * Replaces everything with `data`, in one database transaction. If any part
 * is rejected (a split that doesn't add up, a rule for a missing category,
 * a duplicate id), nothing changes and the current data stays as it was.
 */
export function restoreAll(db: Db, data: BackupData, meta: JournalMeta = { label: "Restored a backup" }): void {
  db.transaction(() => {
    clearEverything(db);
    insertAccounts(db, data.accounts, meta);
    insertCategories(db, data.categories);
    insertTransactions(db, data.transactions, meta);
    if (data.rules.length > 0) db.insert(categoryRules).values(data.rules).run();
    const byMonth = new Map<string, { categoryId: string; amount: number }[]>();
    for (const b of data.budgets) byMonth.set(b.month, [...(byMonth.get(b.month) ?? []), b]);
    for (const [month, entries] of byMonth) setBudgets(db, month, entries);
    for (const id of data.rolloverCategoryIds) setRollover(db, id, true);
    for (const s of data.schedules) insertSchedule(db, s);
    for (const [key, value] of Object.entries(data.settings)) setSetting(db, key, value);
    for (const s of data.scenarios ?? []) saveScenario(db, s);
  });
}
