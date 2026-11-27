/**
 * Replaces the local database with fictional demo data.
 *
 *   npm run db:seed              default seed
 *   npm run db:seed -- --seed 7  a different, equally fictional household
 */
import { openDatabase, DEFAULT_DB_PATH } from "@/db/client";
import { listAccounts, listTransactions, replaceLedger } from "@/db/repository";
import { balancesByAccount } from "@/domain/balances";
import { DEMO_ROLLOVER_CATEGORIES, generateDemoBudgets, generateDemoData } from "@/domain/demo-data";
import { setBudgets, setRollover } from "@/db/budget-repository";
import { insertSchedule } from "@/db/recurring-repository";
import { detectRecurring, scheduleFromSuggestion } from "@/domain/recurring";
import { todayISO } from "@/lib/dates";
import { formatAmount } from "@/lib/money";

function readSeed(argv: string[]): number | undefined {
  const i = argv.indexOf("--seed");
  if (i === -1) return undefined;
  const value = Number(argv[i + 1]);
  if (!Number.isInteger(value)) {
    console.error(`--seed needs an integer, got "${argv[i + 1] ?? ""}"`);
    process.exit(1);
  }
  return value;
}

const file = process.env.LEDGERLY_DB_PATH ?? DEFAULT_DB_PATH;
const db = openDatabase(file);
const data = generateDemoData({ seed: readSeed(process.argv.slice(2)) });

const started = performance.now();
replaceLedger(db, data);
// Budgets live per month: group the demo rows by month and save each month.
const byMonth = new Map<string, { categoryId: string; amount: number }[]>();
for (const b of generateDemoBudgets()) byMonth.set(b.month, [...(byMonth.get(b.month) ?? []), b]);
for (const [month, entries] of byMonth) setBudgets(db, month, entries);
for (const categoryId of DEMO_ROLLOVER_CATEGORIES) setRollover(db, categoryId, true);
// Let detection find the household's bills and paychecks, the same way a user would.
const found = detectRecurring(data.transactions, [], todayISO());
found.forEach((s, i) =>
  insertSchedule(db, { id: `rec_demo_${i + 1}`, ...scheduleFromSuggestion(s), createdAt: `${data.accounts[0].openingDate}T09:00:00.000Z` }),
);
const ms = Math.round(performance.now() - started);

const accounts = listAccounts(db);
const balances = balancesByAccount(accounts, listTransactions(db));

console.log(`Seeded ${file} in ${ms} ms`);
console.log(
  `  ${data.accounts.length} accounts, ${data.categories.length} categories, ${data.transactions.length} transactions, ${byMonth.size} months of budgets, ${found.length} recurring schedules`,
);
for (const a of accounts) {
  console.log(`  ${a.name.padEnd(20)} ${formatAmount(balances.get(a.id) ?? 0, a.currency).padStart(14)}`);
}
db.$client.close();
