import { compareDates } from "@/lib/dates";
import type { Account, Category, Transaction } from "./types";

export interface RegisterRow {
  transaction: Transaction;
  /** Account balance right after this transaction. */
  runningBalance: number;
  /** What to show in the category column. */
  categoryLabel: string;
}

export interface RegisterTotals {
  /** Every transaction, pending included. */
  balance: number;
  /** Only cleared and reconciled transactions: what the bank shows. */
  clearedBalance: number;
  pendingCount: number;
}

/** Human label for a transaction's category column. */
export function categoryLabel(tx: Transaction, categories: ReadonlyMap<string, Category>): string {
  if (tx.transferGroupId !== null) return "Transfer";
  if (tx.splits.length > 0) return `Split (${tx.splits.length})`;
  if (tx.categoryId === null) return "Uncategorized";
  return categories.get(tx.categoryId)?.name ?? "Unknown category";
}

/**
 * Builds an account register: the account's transactions with the running
 * balance after each one, newest first, the way banks show statements.
 * Transactions from other accounts are ignored.
 */
export function buildRegister(
  account: Account,
  transactions: readonly Transaction[],
  categories: ReadonlyMap<string, Category>,
): { rows: RegisterRow[]; totals: RegisterTotals } {
  const own = transactions
    .filter((t) => t.accountId === account.id)
    .sort((a, b) => compareDates(a.date, b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  let running = account.openingBalance;
  let cleared = account.openingBalance;
  let pendingCount = 0;
  const rows: RegisterRow[] = own.map((transaction) => {
    running += transaction.amount;
    if (transaction.status === "pending") pendingCount += 1;
    else cleared += transaction.amount;
    return { transaction, runningBalance: running, categoryLabel: categoryLabel(transaction, categories) };
  });

  rows.reverse();
  return { rows, totals: { balance: running, clearedBalance: cleared, pendingCount } };
}

export interface Page<T> {
  items: T[];
  page: number;
  pageCount: number;
  total: number;
}

/** Slices `items` into 1-based pages, clamping out-of-range page numbers. */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): Page<T> {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Number.isInteger(page) ? Math.min(Math.max(page, 1), pageCount) : 1;
  const start = (current - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page: current, pageCount, total: items.length };
}
