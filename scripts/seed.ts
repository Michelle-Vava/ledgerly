/**
 * Replaces the local database with fictional demo data.
 *
 *   npm run db:seed              default seed
 *   npm run db:seed -- --seed 7  a different, equally fictional household
 */
import { openDatabase, DEFAULT_DB_PATH } from "@/db/client";
import { listAccounts, listTransactions } from "@/db/repository";
import { balancesByAccount } from "@/domain/balances";
import { todayISO } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { loadDemoData } from "@/server/demo";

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

const started = performance.now();
const summary = loadDemoData(db, todayISO(), readSeed(process.argv.slice(2)));
const ms = Math.round(performance.now() - started);

const accounts = listAccounts(db);
const balances = balancesByAccount(accounts, listTransactions(db));

console.log(`Seeded ${file} in ${ms} ms`);
console.log(
  `  ${summary.accounts} accounts, ${summary.categories} categories, ${summary.transactions} transactions, ` +
    `${summary.budgetMonths} months of budgets, ${summary.schedules} recurring schedules`,
);
for (const a of accounts) {
  console.log(`  ${a.name.padEnd(20)} ${formatAmount(balances.get(a.id) ?? 0, a.currency).padStart(14)}`);
}
db.$client.close();
