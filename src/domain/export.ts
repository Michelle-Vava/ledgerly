/** Exporting transactions as CSV for spreadsheets and other apps. */
import { toCsv } from "@/lib/csv";
import { toDecimalString } from "@/lib/money";
import type { Account, Category, Transaction } from "./types";

export const CSV_HEADER = ["Date", "Account", "Payee", "Category", "Memo", "Amount", "Currency", "Status", "Type", "Transaction ID"];

/**
 * Spreadsheets run cells starting with = + - @ (or tab/CR) as formulas, so a
 * payee like `=HYPERLINK(...)` from an imported bank file could execute when
 * the export is opened. Text cells get a leading apostrophe, which shows the
 * text as typed. Amounts are numbers we wrote, so they are left alone.
 */
export function safeTextCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/**
 * One row per transaction, or one row per split line, sharing the
 * transaction id, so category totals in a spreadsheet come out right.
 */
export function transactionsToCsv(transactions: readonly Transaction[], accounts: readonly Account[], categories: readonly Category[]): string {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const categoryName = (id: string | null) => (id ? (categories.find((c) => c.id === id)?.name ?? "Deleted category") : "");
  const rows: string[][] = [CSV_HEADER];

  const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const tx of sorted) {
    const account = accountById.get(tx.accountId);
    const currency = account?.currency ?? "USD";
    const type = tx.transferGroupId !== null ? "Transfer" : tx.amount < 0 ? "Expense" : "Income";
    const base = (category: string, memo: string, amount: number) => [
      tx.date,
      safeTextCell(account?.name ?? "Deleted account"),
      safeTextCell(tx.payee),
      safeTextCell(category),
      safeTextCell(memo),
      toDecimalString(amount, currency),
      currency,
      tx.status,
      type,
      tx.id,
    ];
    if (tx.splits.length > 0) {
      for (const s of tx.splits) rows.push(base(categoryName(s.categoryId), s.memo || tx.memo, s.amount));
    } else {
      rows.push(base(tx.transferGroupId !== null ? "Transfer" : categoryName(tx.categoryId), tx.memo, tx.amount));
    }
  }
  return toCsv(rows);
}
