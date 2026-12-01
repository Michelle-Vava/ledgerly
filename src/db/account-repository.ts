/** Creating, editing and removing accounts, and app-wide settings. */
import { eq, sql } from "drizzle-orm";
import type { AccountHistory, ValidAccount } from "@/domain/accounts";
import type { Account } from "@/domain/types";
import { isCurrencyCode, type CurrencyCode } from "@/lib/money";
import type { Db } from "./client";
import { recordOpenings, type JournalMeta } from "./journal-repository";
import { accounts, settings, transactions } from "./schema";

export function createAccount(db: Db, account: Account, meta: JournalMeta = { label: `Added account ${account.name}` }): void {
  db.transaction(() => {
    db.insert(accounts).values(account).run();
    recordOpenings(db, [{ accountId: account.id, account }], meta);
  });
}

export function updateAccount(db: Db, id: string, patch: Partial<ValidAccount & { archived: boolean }>, meta?: JournalMeta): void {
  db.transaction(() => {
    const before = db.select().from(accounts).where(eq(accounts.id, id)).get();
    db.update(accounts).set(patch).where(eq(accounts.id, id)).run();
    const after = db.select().from(accounts).where(eq(accounts.id, id)).get();
    // Only a change to the opening balance, date or currency is a change to money.
    if (before && after && (before.openingBalance !== after.openingBalance || before.openingDate !== after.openingDate || before.currency !== after.currency)) {
      recordOpenings(db, [{ accountId: id, account: after }], meta ?? { label: `Changed the opening balance of ${after.name}` });
    }
  });
}

export function accountHistory(db: Db, id: string): AccountHistory {
  const row = db
    .select({ n: sql<number>`count(*)`, first: sql<string | null>`min(${transactions.date})` })
    .from(transactions)
    .where(eq(transactions.accountId, id))
    .get();
  return { transactionCount: row?.n ?? 0, firstTransactionDate: row?.first ?? null };
}

/** Deletes an account with no transactions. Returns false, deleting nothing, otherwise. */
export function deleteEmptyAccount(db: Db, id: string): boolean {
  return db.transaction(() => {
    if (accountHistory(db, id).transactionCount > 0) return false;
    const name = db.select({ name: accounts.name }).from(accounts).where(eq(accounts.id, id)).get()?.name ?? "an account";
    // Rules limited to it, its schedules and its import history go with it (ON DELETE CASCADE).
    db.delete(accounts).where(eq(accounts.id, id)).run();
    // Its opening balance leaves the books with it.
    recordOpenings(db, [{ accountId: id, account: null }], { label: `Deleted account ${name}` });
    return true;
  });
}

/* ---------- Settings ---------- */

export function getSetting(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function setSetting(db: Db, key: string, value: string | null): void {
  if (value === null) {
    db.delete(settings).where(eq(settings.key, key)).run();
    return;
  }
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function listSettings(db: Db): Record<string, string> {
  return Object.fromEntries(db.select().from(settings).all().map((s) => [s.key, s.value]));
}

/** The currency chosen in settings, if it is still a known one. */
export function preferredCurrency(db: Db): CurrencyCode | null {
  const value = getSetting(db, "mainCurrency");
  return value && isCurrencyCode(value) ? value : null;
}
