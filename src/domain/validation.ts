import { compareDates, isISODate } from "@/lib/dates";
import type { Account, Category, Transaction } from "./types";

export interface ValidationContext {
  accounts: ReadonlyMap<string, Account>;
  categories: ReadonlyMap<string, Category>;
}

/**
 * Checks one transaction against the rules of the ledger. Returns a list of
 * human-readable problems; an empty list means the transaction is valid.
 */
export function validateTransaction(tx: Transaction, ctx: ValidationContext): string[] {
  const errors: string[] = [];

  const account = ctx.accounts.get(tx.accountId);
  if (!account) errors.push(`Unknown account "${tx.accountId}".`);

  if (!isISODate(tx.date)) {
    errors.push(`Date "${tx.date}" is not a valid YYYY-MM-DD date.`);
  } else if (account && compareDates(tx.date, account.openingDate) < 0) {
    errors.push(`Date ${tx.date} is before ${account.name} was opened (${account.openingDate}).`);
  }

  if (!Number.isSafeInteger(tx.amount)) {
    errors.push(`Amount must be a whole number of minor units, got ${tx.amount}.`);
  }

  if (tx.payee.trim() === "") errors.push("Payee is required.");

  const isTransfer = tx.transferGroupId !== null;
  if (isTransfer && (tx.categoryId !== null || tx.splits.length > 0)) {
    errors.push("Transfers between your own accounts cannot have a category.");
  }

  if (tx.splits.length > 0) {
    if (tx.categoryId !== null) {
      errors.push("A split transaction takes its categories from its splits, not categoryId.");
    }
    if (tx.splits.length < 2) errors.push("A split needs at least two parts.");

    let total = 0;
    tx.splits.forEach((split, i) => {
      if (!Number.isSafeInteger(split.amount) || split.amount === 0) {
        errors.push(`Split ${i + 1} needs a non-zero whole amount.`);
      } else {
        total += split.amount;
      }
      if (!ctx.categories.has(split.categoryId)) {
        errors.push(`Split ${i + 1} has unknown category "${split.categoryId}".`);
      }
    });
    if (Number.isSafeInteger(tx.amount) && total !== tx.amount) {
      errors.push(`Splits add up to ${total} but the transaction is ${tx.amount}.`);
    }
  } else if (tx.categoryId !== null && !ctx.categories.has(tx.categoryId)) {
    errors.push(`Unknown category "${tx.categoryId}".`);
  }

  return errors;
}

/**
 * Checks that two transactions form a valid transfer: same group, different
 * accounts, same date, and, when both accounts use the same currency,
 * amounts that cancel out exactly.
 */
export function validateTransferPair(
  a: Transaction,
  b: Transaction,
  accounts: ReadonlyMap<string, Account>,
): string[] {
  const errors: string[] = [];
  if (a.transferGroupId === null || a.transferGroupId !== b.transferGroupId) {
    errors.push("Both sides of a transfer must share the same transfer group.");
  }
  if (a.accountId === b.accountId) errors.push("A transfer needs two different accounts.");
  if (a.date !== b.date) errors.push("Both sides of a transfer must be on the same date.");

  const accountA = accounts.get(a.accountId);
  const accountB = accounts.get(b.accountId);
  if (accountA && accountB && accountA.currency === accountB.currency) {
    if (a.amount + b.amount !== 0) {
      errors.push("Transfer amounts between same-currency accounts must cancel out.");
    }
  } else if (Math.sign(a.amount) === Math.sign(b.amount)) {
    errors.push("One side of a transfer must be money out and the other money in.");
  }
  return errors;
}
