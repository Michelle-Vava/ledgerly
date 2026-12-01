/**
 * Writing and checking the double-entry journal.
 *
 * Every function that changes transactions or opening balances calls in
 * here, inside the same database transaction, so the journal can never fall
 * out of step with what the app shows. See src/domain/journal.ts for the
 * bookkeeping rules.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  compareBalances,
  expectedBalances,
  negate,
  openingPostings,
  openingSourceKey,
  postingsFor,
  sourceKey,
  isBalanced,
  type Posting,
} from "@/domain/journal";
import type { Account, Split, Transaction } from "@/domain/types";
import type { CurrencyCode } from "@/lib/money";
import type { Db } from "./client";
import { accounts, journalEntries, journalOperations, postings, transactionSplits, transactions } from "./schema";

export interface JournalMeta {
  label: string;
  actorId?: string | null;
  actorName?: string | null;
  undoOf?: number | null;
}

export const SYSTEM_CHANGE: JournalMeta = { label: "System change" };

export class JournalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JournalError";
  }
}

/* ---------- Guards ---------- */

/**
 * Makes the journal append-only at the database level: any UPDATE is
 * refused, whatever code attempts it. Deleting is still possible, because
 * wiping a household's data (or restoring a backup) starts a new journal.
 */
export function installJournalGuards(db: Db): void {
  for (const table of ["journal_operations", "journal_entries", "postings"]) {
    db.$client.exec(
      `CREATE TRIGGER IF NOT EXISTS ${table}_append_only BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT, 'the journal is append-only: ${table} rows cannot be changed'); END;`,
    );
  }
}

/* ---------- Writing ---------- */

function currencyLookup(db: Db): (accountId: string) => CurrencyCode {
  const map = new Map(db.select({ id: accounts.id, currency: accounts.currency }).from(accounts).all().map((a) => [a.id, a.currency]));
  return (id) => map.get(id) ?? "USD";
}

function startOperation(db: Db, meta: JournalMeta): number {
  return db
    .insert(journalOperations)
    .values({ at: new Date().toISOString(), actorId: meta.actorId ?? null, actorName: meta.actorName ?? null, label: meta.label, undoOf: meta.undoOf ?? null })
    .returning({ id: journalOperations.id })
    .get().id;
}

function writeEntry(
  db: Db,
  entry: { operationId: number; sourceId: string; kind: "post" | "reversal"; reverses: number | null; occurredOn: string; snapshot: string },
  lines: readonly Posting[],
): number {
  if (!isBalanced(lines)) throw new JournalError(`Entry for ${entry.sourceId} does not balance.`);
  const id = db.insert(journalEntries).values(entry).returning({ id: journalEntries.id }).get().id;
  if (lines.length > 0) db.insert(postings).values(lines.map((p) => ({ entryId: id, ...p }))).run();
  return id;
}

const reversal = alias(journalEntries, "reversal");

/** The entry currently in force for a source: posted and not yet reversed. */
function liveEntry(db: Db, sourceId: string) {
  return (
    db
      .select({ id: journalEntries.id, occurredOn: journalEntries.occurredOn, snapshot: journalEntries.snapshot })
      .from(journalEntries)
      .leftJoin(reversal, eq(reversal.reverses, journalEntries.id))
      .where(and(eq(journalEntries.sourceId, sourceId), eq(journalEntries.kind, "post"), isNull(reversal.id)))
      .orderBy(desc(journalEntries.id))
      .get() ?? null
  );
}

function reverseLive(db: Db, operationId: number, sourceId: string): void {
  const live = liveEntry(db, sourceId);
  if (!live) return;
  const lines = db.select({ ledgerAccount: postings.ledgerAccount, amount: postings.amount, currency: postings.currency }).from(postings).where(eq(postings.entryId, live.id)).all();
  writeEntry(
    db,
    { operationId, sourceId, kind: "reversal", reverses: live.id, occurredOn: live.occurredOn, snapshot: live.snapshot },
    negate(lines as Posting[]),
  );
}

function groupBySource(rows: readonly Transaction[]): Map<string, Transaction[]> {
  const groups = new Map<string, Transaction[]>();
  for (const tx of rows) groups.set(sourceKey(tx), [...(groups.get(sourceKey(tx)) ?? []), tx]);
  return groups;
}

/**
 * Journals a change from `before` rows to `after` rows as one operation:
 * every touched source has its live entry reversed, and gets a new entry if
 * it still exists. Creates have no "before", deletes have no "after".
 */
export function recordChange(db: Db, before: readonly Transaction[], after: readonly Transaction[], meta: JournalMeta): void {
  const was = groupBySource(before);
  const now = groupBySource(after);
  const touched = [...new Set([...was.keys(), ...now.keys()])];
  if (touched.length === 0) return;
  const currencyOf = currencyLookup(db);
  const operationId = startOperation(db, meta);
  for (const sourceId of touched) {
    reverseLive(db, operationId, sourceId);
    const rows = now.get(sourceId);
    if (rows) {
      writeEntry(
        db,
        { operationId, sourceId, kind: "post", reverses: null, occurredOn: rows[0].date, snapshot: JSON.stringify(rows) },
        postingsFor(rows, currencyOf),
      );
    }
  }
}

/**
 * Journals accounts' opening balances as one operation, replacing any
 * earlier ones. Pass `account: null` to remove an account's opening entry
 * (when the account itself is deleted).
 */
export function recordOpenings(db: Db, changes: readonly { accountId: string; account: Account | null }[], meta: JournalMeta): void {
  const relevant = changes.filter((c) => c.account !== null || liveEntry(db, openingSourceKey(c.accountId)) !== null);
  if (relevant.length === 0) return;
  const operationId = startOperation(db, meta);
  for (const { accountId, account } of relevant) {
    const sourceId = openingSourceKey(accountId);
    reverseLive(db, operationId, sourceId);
    if (account) {
      writeEntry(db, { operationId, sourceId, kind: "post", reverses: null, occurredOn: account.openingDate, snapshot: JSON.stringify(account) }, openingPostings(account));
    }
  }
}

/** Forgets the whole journal. Only for wiping or replacing a household's data. */
export function resetJournal(db: Db): void {
  db.transaction(() => {
    db.delete(postings).run();
    db.delete(journalEntries).run();
    db.delete(journalOperations).run();
  });
}

function readAll(db: Db): { accounts: Account[]; transactions: Transaction[] } {
  const accountRows = db.select().from(accounts).orderBy(asc(accounts.createdAt), asc(accounts.id)).all();
  const txRows = db.select().from(transactions).orderBy(asc(transactions.date), asc(transactions.createdAt), asc(transactions.id)).all();
  const splitRows = db.select().from(transactionSplits).orderBy(asc(transactionSplits.transactionId), asc(transactionSplits.position)).all();
  const splits = new Map<string, Split[]>();
  for (const s of splitRows) splits.set(s.transactionId, [...(splits.get(s.transactionId) ?? []), { categoryId: s.categoryId, amount: s.amount, memo: s.memo }]);
  return { accounts: accountRows, transactions: txRows.map((t) => ({ ...t, splits: splits.get(t.id) ?? [] })) };
}

/**
 * Starts a journal for a ledger that has data but no journal yet (one
 * created before the journal existed): one opening entry per account and
 * one entry per transaction, as a single "Journal started" operation.
 */
export function ensureJournal(db: Db): boolean {
  const hasOperations = db.select({ n: sql<number>`count(*)` }).from(journalOperations).get()!.n > 0;
  if (hasOperations) return false;
  const data = readAll(db);
  if (data.accounts.length === 0 && data.transactions.length === 0) return false;
  db.transaction(() => {
    const operationId = startOperation(db, { label: "Journal started from existing data" });
    const currencyOf = currencyLookup(db);
    for (const a of data.accounts) {
      writeEntry(db, { operationId, sourceId: openingSourceKey(a.id), kind: "post", reverses: null, occurredOn: a.openingDate, snapshot: JSON.stringify(a) }, openingPostings(a));
    }
    for (const [sourceId, rows] of groupBySource(data.transactions)) {
      writeEntry(db, { operationId, sourceId, kind: "post", reverses: null, occurredOn: rows[0].date, snapshot: JSON.stringify(rows) }, postingsFor(rows, currencyOf));
    }
  });
  return true;
}

/* ---------- Reading ---------- */

export interface Operation {
  id: number;
  at: string;
  actorId: string | null;
  actorName: string | null;
  label: string;
  undoOf: number | null;
}

export interface OperationEntry {
  id: number;
  sourceId: string;
  kind: "post" | "reversal";
  rows: Transaction[];
}

export function listOperations(db: Db, limit = 50): (Operation & { entries: OperationEntry[] })[] {
  const ops = db.select().from(journalOperations).orderBy(desc(journalOperations.id)).limit(limit).all();
  if (ops.length === 0) return [];
  const entries = db
    .select({ id: journalEntries.id, operationId: journalEntries.operationId, sourceId: journalEntries.sourceId, kind: journalEntries.kind, snapshot: journalEntries.snapshot })
    .from(journalEntries)
    .where(inArray(journalEntries.operationId, ops.map((o) => o.id)))
    .orderBy(asc(journalEntries.id))
    .all();
  const byOp = new Map<number, OperationEntry[]>();
  for (const e of entries) {
    // Opening entries hold an account, not rows; they are kept out of the transaction view.
    const rows = e.sourceId.startsWith("opening:") ? [] : (JSON.parse(e.snapshot) as Transaction[]);
    byOp.set(e.operationId, [...(byOp.get(e.operationId) ?? []), { id: e.id, sourceId: e.sourceId, kind: e.kind, rows }]);
  }
  return ops.map((o) => ({ ...o, entries: byOp.get(o.id) ?? [] }));
}

export function getOperation(db: Db, id: number): (Operation & { entries: OperationEntry[] }) | null {
  const op = db.select().from(journalOperations).where(eq(journalOperations.id, id)).get();
  if (!op) return null;
  const entries = db
    .select({ id: journalEntries.id, sourceId: journalEntries.sourceId, kind: journalEntries.kind, snapshot: journalEntries.snapshot })
    .from(journalEntries)
    .where(eq(journalEntries.operationId, id))
    .orderBy(asc(journalEntries.id))
    .all()
    .map((e) => ({ ...e, rows: e.sourceId.startsWith("opening:") ? [] : (JSON.parse(e.snapshot) as Transaction[]) }));
  return { ...op, entries };
}

/** The id of the entry currently in force for a source, or null. */
export function liveEntryId(db: Db, sourceId: string): number | null {
  return liveEntry(db, sourceId)?.id ?? null;
}

export interface TrialBalanceLine {
  ledgerAccount: string;
  currency: CurrencyCode;
  balance: number;
}

/** Every ledger account's balance from the postings. They always sum to zero per currency. */
export function trialBalance(db: Db): TrialBalanceLine[] {
  return db
    .select({ ledgerAccount: postings.ledgerAccount, currency: postings.currency, balance: sql<number>`sum(${postings.amount})` })
    .from(postings)
    .groupBy(postings.ledgerAccount, postings.currency)
    .orderBy(asc(postings.ledgerAccount))
    .all()
    .filter((l) => l.balance !== 0) as TrialBalanceLine[];
}

export interface JournalCheck {
  ok: boolean;
  problems: string[];
  entries: number;
  postings: number;
  operations: number;
}

/**
 * Proves the journal and the tables agree. Checks that every entry
 * balances, that each source has exactly one entry in force exactly when it
 * exists, and that every ledger account's balance matches what the accounts
 * and transactions say it should be.
 */
export function checkJournal(db: Db): JournalCheck {
  const problems: string[] = [];

  const unbalanced = db
    .select({ entryId: postings.entryId, currency: postings.currency, total: sql<number>`sum(${postings.amount})` })
    .from(postings)
    .groupBy(postings.entryId, postings.currency)
    .having(sql`sum(${postings.amount}) <> 0`)
    .all();
  for (const u of unbalanced.slice(0, 5)) problems.push(`Entry ${u.entryId} doesn't balance in ${u.currency} (off by ${u.total}).`);

  const live = db
    .select({ sourceId: journalEntries.sourceId, n: sql<number>`count(*)` })
    .from(journalEntries)
    .leftJoin(reversal, eq(reversal.reverses, journalEntries.id))
    .where(and(eq(journalEntries.kind, "post"), isNull(reversal.id)))
    .groupBy(journalEntries.sourceId)
    .all();
  const liveSources = new Map(live.map((l) => [l.sourceId, l.n]));
  for (const [sourceId, n] of liveSources) if (n > 1) problems.push(`${sourceId} has ${n} entries in force; it should have one.`);

  const data = readAll(db);
  const expectedSources = new Set([...data.accounts.map((a) => openingSourceKey(a.id)), ...data.transactions.map((t) => sourceKey(t))]);
  const missing = [...expectedSources].filter((s) => !liveSources.has(s));
  const stray = [...liveSources.keys()].filter((s) => !expectedSources.has(s));
  if (missing.length > 0) problems.push(`${missing.length} item(s) have no journal entry, e.g. ${missing.slice(0, 3).join(", ")}.`);
  if (stray.length > 0) problems.push(`${stray.length} journal entr(ies) are in force for items that no longer exist, e.g. ${stray.slice(0, 3).join(", ")}.`);

  const actual = new Map(trialBalance(db).map((l) => [`${l.ledgerAccount}|${l.currency}`, l.balance]));
  problems.push(...compareBalances(expectedBalances(data.accounts, data.transactions), actual).slice(0, 10));

  return {
    ok: problems.length === 0,
    problems,
    entries: db.select({ n: sql<number>`count(*)` }).from(journalEntries).get()!.n,
    postings: db.select({ n: sql<number>`count(*)` }).from(postings).get()!.n,
    operations: db.select({ n: sql<number>`count(*)` }).from(journalOperations).get()!.n,
  };
}
