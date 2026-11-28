/**
 * Reconciling an account against a bank statement.
 *
 * The idea: the statement says the account held X on a date. Starting from
 * what was already reconciled, tick off the transactions the statement
 * shows; when the ticked total brings the balance to exactly X, those
 * transactions are confirmed and locked, so later edits can't quietly break
 * a balance that once matched the bank.
 */
import { compareDates, isISODate, type ISODate } from "@/lib/dates";
import { parseAmount, toDecimalString, type CurrencyCode } from "@/lib/money";
import { ACCOUNT_TYPE_INFO, type Account, type Transaction } from "./types";

export interface Reconciliation {
  id: string;
  accountId: string;
  statementDate: ISODate;
  statementBalance: number;
  status: "in_progress" | "completed";
  adjustmentTransactionId: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** The opening balance plus every transaction already reconciled. */
export function reconciledBalance(account: Account, transactions: readonly Transaction[]): number {
  return transactions.filter((t) => t.accountId === account.id && t.status === "reconciled").reduce((s, t) => s + t.amount, account.openingBalance);
}

/**
 * Transactions that could be on this statement: not yet reconciled, in this
 * account, dated on or before the statement date. Later ones can appear
 * too when `includeLater` (a payment the bank posted early, say).
 */
export function candidates(transactions: readonly Transaction[], accountId: string, statementDate: ISODate, includeLater = false): Transaction[] {
  return transactions
    .filter((t) => t.accountId === accountId && t.status !== "reconciled" && (includeLater || compareDates(t.date, statementDate) <= 0))
    .sort((a, b) => compareDates(a.date, b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export interface ReconcileSummary {
  reconciled: number;
  selectedTotal: number;
  /** reconciled + selected: what the statement should say. */
  cleared: number;
  /** statement - cleared. Zero means it matches. */
  difference: number;
  selectedCount: number;
}

export function summarize(
  account: Account,
  transactions: readonly Transaction[],
  selectedIds: ReadonlySet<string>,
  statementBalance: number,
): ReconcileSummary {
  const reconciled = reconciledBalance(account, transactions);
  const selected = transactions.filter((t) => t.accountId === account.id && t.status !== "reconciled" && selectedIds.has(t.id));
  const selectedTotal = selected.reduce((s, t) => s + t.amount, 0);
  const cleared = reconciled + selectedTotal;
  return { reconciled, selectedTotal, cleared, difference: statementBalance - cleared, selectedCount: selected.length };
}

/**
 * Reads the statement form. Card and loan statements show what you owe as
 * a positive number, so for liabilities the sign is flipped to match how
 * the account stores it. A statement can't predate the account or the last
 * completed reconciliation.
 */
export function readStatement(
  input: { date: string; balance: string },
  account: Account,
  lastCompleted: Reconciliation | null,
): { ok: true; statementDate: ISODate; statementBalance: number } | { ok: false; errors: { date?: string; balance?: string } } {
  const errors: { date?: string; balance?: string } = {};
  if (!isISODate(input.date)) errors.date = "Enter the statement's closing date.";
  else if (compareDates(input.date, account.openingDate) < 0) errors.date = `${account.name} opened on ${account.openingDate}.`;
  else if (lastCompleted && compareDates(input.date, lastCompleted.statementDate) < 0) {
    errors.date = `The last reconciliation was for ${lastCompleted.statementDate}; choose that date or later.`;
  }
  const parsed = input.balance.trim() === "" ? null : parseAmount(input.balance, account.currency);
  if (parsed === null) errors.balance = "Enter the closing balance shown on the statement.";
  if (Object.keys(errors).length > 0 || parsed === null || !isISODate(input.date)) return { ok: false, errors };
  const statementBalance = ACCOUNT_TYPE_INFO[account.type].liability ? -Math.abs(parsed) : parsed;
  return { ok: true, statementDate: input.date, statementBalance };
}

/** The statement balance the way a statement prints it (owed amounts positive). */
export function statementBalanceForDisplay(account: Account, balance: number): number {
  return ACCOUNT_TYPE_INFO[account.type].liability ? -balance : balance;
}

/**
 * A transaction that closes an unexplained gap, so the books match the bank.
 * It is reconciled together with the others; undoing the reconciliation
 * removes it again.
 */
export function adjustmentTransaction(
  account: Account,
  statementDate: ISODate,
  difference: number,
  ids: { id: string; now: string },
): Transaction {
  return {
    id: ids.id,
    accountId: account.id,
    date: statementDate,
    amount: difference,
    payee: "Reconciliation adjustment",
    memo: `Balance adjustment to match the statement of ${statementDate}`,
    categoryId: null,
    splits: [],
    status: "cleared",
    transferGroupId: null,
    createdAt: ids.now,
  };
}

export function describeDifference(difference: number, currency: CurrencyCode): string {
  if (difference === 0) return "Balanced";
  const amount = toDecimalString(Math.abs(difference), currency);
  return difference > 0 ? `Statement is ${amount} higher than your ticked transactions` : `Statement is ${amount} lower than your ticked transactions`;
}
