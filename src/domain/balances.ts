import { compareDates, type ISODate } from "@/lib/dates";
import { assertMinor, type CurrencyCode } from "@/lib/money";
import type { Account, Transaction } from "./types";

/**
 * Balance of one account at the end of `asOf` (inclusive), or including every
 * transaction when `asOf` is omitted. Before the opening date the account did
 * not exist yet, so its balance is zero.
 */
export function accountBalance(
  account: Account,
  transactions: Iterable<Transaction>,
  asOf?: ISODate,
): number {
  if (asOf !== undefined && compareDates(asOf, account.openingDate) < 0) return 0;
  let balance = account.openingBalance;
  for (const tx of transactions) {
    if (tx.accountId !== account.id) continue;
    if (asOf !== undefined && compareDates(tx.date, asOf) > 0) continue;
    balance += tx.amount;
  }
  assertMinor(balance, `balance of ${account.name}`);
  return balance;
}

/** Balances of all accounts in one pass over the transactions. */
export function balancesByAccount(
  accounts: readonly Account[],
  transactions: Iterable<Transaction>,
  asOf?: ISODate,
): Map<string, number> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const balances = new Map<string, number>();
  for (const a of accounts) {
    const existed = asOf === undefined || compareDates(asOf, a.openingDate) >= 0;
    balances.set(a.id, existed ? a.openingBalance : 0);
  }
  for (const tx of transactions) {
    const account = byId.get(tx.accountId);
    if (!account) continue;
    if (asOf !== undefined) {
      if (compareDates(tx.date, asOf) > 0) continue;
      if (compareDates(asOf, account.openingDate) < 0) continue;
    }
    balances.set(tx.accountId, (balances.get(tx.accountId) ?? 0) + tx.amount);
  }
  for (const [id, value] of balances) assertMinor(value, `balance of ${id}`);
  return balances;
}

/**
 * Net worth per currency. Accounts in different currencies cannot be added
 * without exchange rates, so each currency gets its own total. Archived
 * accounts still count: archiving hides an account, it does not erase money.
 */
export function netWorthByCurrency(
  accounts: readonly Account[],
  balances: ReadonlyMap<string, number>,
): Partial<Record<CurrencyCode, number>> {
  const totals: Partial<Record<CurrencyCode, number>> = {};
  for (const a of accounts) {
    const balance = balances.get(a.id) ?? 0;
    totals[a.currency] = (totals[a.currency] ?? 0) + balance;
  }
  return totals;
}
