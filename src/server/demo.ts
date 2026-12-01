/**
 * Loads the fictional demo household: accounts, 18 months of transactions,
 * budgets, and the recurring schedules detection finds in that history.
 * Shared by `npm run db:seed` and the "Load demo data" button in settings.
 */
import { clearEverything } from "@/db/backup-repository";
import { setBudgets, setRollover } from "@/db/budget-repository";
import type { Db } from "@/db/client";
import { insertSchedule } from "@/db/recurring-repository";
import { insertAccounts, insertCategories, insertTransactions, type JournalMeta } from "@/db/repository";
import { DEMO_ROLLOVER_CATEGORIES, generateDemoBudgets, generateDemoData } from "@/domain/demo-data";
import { detectRecurring, scheduleFromSuggestion } from "@/domain/recurring";
import type { ISODate } from "@/lib/dates";

export interface DemoSummary {
  accounts: number;
  categories: number;
  transactions: number;
  budgetMonths: number;
  schedules: number;
}

export function loadDemoData(db: Db, today: ISODate, seed?: number, meta: JournalMeta = { label: "Loaded the demo household" }): DemoSummary {
  const data = generateDemoData({ seed });
  const byMonth = new Map<string, { categoryId: string; amount: number }[]>();
  for (const b of generateDemoBudgets()) byMonth.set(b.month, [...(byMonth.get(b.month) ?? []), b]);
  const found = detectRecurring(data.transactions, [], today);

  db.transaction(() => {
    clearEverything(db);
    insertAccounts(db, data.accounts, meta);
    insertCategories(db, data.categories);
    insertTransactions(db, data.transactions, meta);
    for (const [month, entries] of byMonth) setBudgets(db, month, entries);
    for (const categoryId of DEMO_ROLLOVER_CATEGORIES) setRollover(db, categoryId, true);
    found.forEach((s, i) =>
      insertSchedule(db, { id: `rec_demo_${i + 1}`, ...scheduleFromSuggestion(s), createdAt: `${data.accounts[0].openingDate}T09:00:00.000Z` }),
    );
  });

  return {
    accounts: data.accounts.length,
    categories: data.categories.length,
    transactions: data.transactions.length,
    budgetMonths: byMonth.size,
    schedules: found.length,
  };
}
