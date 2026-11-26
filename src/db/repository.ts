/**
 * Reads and writes the ledger. Everything going in is checked with the
 * domain validation rules first, so the database never holds a split that
 * does not add up or a transfer with only one side.
 */
import { and, asc, eq, gte, inArray, lte, type SQL } from "drizzle-orm";
import type { ISODate } from "@/lib/dates";
import type { Account, Category, Split, Transaction } from "@/domain/types";
import { validateTransaction, validateTransferPair } from "@/domain/validation";
import type { Db } from "./client";
import { accounts, categories, transactionSplits, transactions } from "./schema";

export class LedgerValidationError extends Error {
  constructor(public readonly problems: { transactionId: string; errors: string[] }[]) {
    const first = problems[0];
    super(
      `${problems.length} invalid transaction(s); first: ${first.transactionId}: ${first.errors.join(" ")}`,
    );
    this.name = "LedgerValidationError";
  }
}

/* ---------- Accounts and categories ---------- */

export function insertAccounts(db: Db, rows: readonly Account[]): void {
  if (rows.length === 0) return;
  db.insert(accounts).values([...rows]).run();
}

export function listAccounts(db: Db): Account[] {
  return db.select().from(accounts).orderBy(asc(accounts.createdAt), asc(accounts.name)).all();
}

export function insertCategories(db: Db, rows: readonly Category[]): void {
  if (rows.length === 0) return;
  db.insert(categories).values([...rows]).run();
}

export function listCategories(db: Db): Category[] {
  return db.select().from(categories).orderBy(asc(categories.group), asc(categories.name)).all();
}

/* ---------- Transactions ---------- */

/**
 * Inserts transactions and their splits in one database transaction: either
 * all rows land or none do. Transfer sides must arrive together.
 */
export function insertTransactions(db: Db, rows: readonly Transaction[]): void {
  if (rows.length === 0) return;

  const ctx = {
    accounts: new Map(listAccounts(db).map((a) => [a.id, a])),
    categories: new Map(listCategories(db).map((c) => [c.id, c])),
  };

  const problems: { transactionId: string; errors: string[] }[] = [];
  for (const tx of rows) {
    const errors = validateTransaction(tx, ctx);
    if (errors.length > 0) problems.push({ transactionId: tx.id, errors });
  }

  const groups = new Map<string, Transaction[]>();
  for (const tx of rows) {
    if (tx.transferGroupId === null) continue;
    groups.set(tx.transferGroupId, [...(groups.get(tx.transferGroupId) ?? []), tx]);
  }
  for (const [groupId, sides] of groups) {
    if (sides.length !== 2) {
      problems.push({
        transactionId: sides[0].id,
        errors: [`Transfer ${groupId} has ${sides.length} side(s); it needs exactly two.`],
      });
      continue;
    }
    const errors = validateTransferPair(sides[0], sides[1], ctx.accounts);
    if (errors.length > 0) problems.push({ transactionId: sides[0].id, errors });
  }

  if (problems.length > 0) throw new LedgerValidationError(problems);

  db.transaction((t) => {
    // Batches keep each statement under SQLite's bound-parameter limit.
    for (const batch of chunks(rows, 500)) {
      t.insert(transactions)
        .values(batch.map(({ splits: _splits, ...row }) => row))
        .run();
    }
    const splitRows = rows.flatMap((tx) =>
      tx.splits.map((s, position) => ({ transactionId: tx.id, position, ...s })),
    );
    for (const batch of chunks(splitRows, 500)) {
      t.insert(transactionSplits).values(batch).run();
    }
  });
}

export interface TransactionQuery {
  accountId?: string;
  from?: ISODate;
  to?: ISODate;
}

/** Transactions with their splits, oldest first. */
export function listTransactions(db: Db, query: TransactionQuery = {}): Transaction[] {
  const conditions: SQL[] = [];
  if (query.accountId !== undefined) conditions.push(eq(transactions.accountId, query.accountId));
  if (query.from !== undefined) conditions.push(gte(transactions.date, query.from));
  if (query.to !== undefined) conditions.push(lte(transactions.date, query.to));

  const rows = db
    .select()
    .from(transactions)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(transactions.date), asc(transactions.createdAt), asc(transactions.id))
    .all();

  return attachSplits(db, rows);
}

export function getTransaction(db: Db, id: string): Transaction | null {
  const row = db.select().from(transactions).where(eq(transactions.id, id)).get();
  return row ? attachSplits(db, [row])[0] : null;
}

type TransactionRow = typeof transactions.$inferSelect;

function attachSplits(db: Db, rows: TransactionRow[]): Transaction[] {
  const byTransaction = new Map<string, Split[]>();
  const ids = rows.map((r) => r.id);
  for (const batch of chunks(ids, 500)) {
    const splitRows = db
      .select()
      .from(transactionSplits)
      .where(inArray(transactionSplits.transactionId, batch))
      .orderBy(asc(transactionSplits.transactionId), asc(transactionSplits.position))
      .all();
    for (const s of splitRows) {
      const list = byTransaction.get(s.transactionId) ?? [];
      list.push({ categoryId: s.categoryId, amount: s.amount, memo: s.memo });
      byTransaction.set(s.transactionId, list);
    }
  }
  return rows.map((r) => ({ ...r, splits: byTransaction.get(r.id) ?? [] }));
}

/* ---------- Whole-ledger operations ---------- */

/** Deletes every row. Used by the seed script and tests. */
export function clearLedger(db: Db): void {
  db.transaction((t) => {
    t.delete(transactionSplits).run();
    t.delete(transactions).run();
    t.delete(categories).run();
    t.delete(accounts).run();
  });
}

export interface LedgerSnapshot {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
}

/** Replaces the whole ledger with `data`, atomically. */
export function replaceLedger(db: Db, data: LedgerSnapshot): void {
  db.transaction(() => {
    clearLedger(db);
    insertAccounts(db, data.accounts);
    insertCategories(db, data.categories);
    insertTransactions(db, data.transactions);
  });
}

function* chunks<T>(items: readonly T[], size: number): Generator<T[]> {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}
