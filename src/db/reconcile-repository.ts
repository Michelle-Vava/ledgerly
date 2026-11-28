/** Database operations for reconciling accounts against statements. */
import { and, desc, eq, inArray } from "drizzle-orm";
import { summarize, type Reconciliation } from "@/domain/reconcile";
import type { Transaction } from "@/domain/types";
import type { Db } from "./client";
import { LedgerValidationError, listAccounts, listTransactions, replaceTransactions } from "./repository";
import { reconciliationItems, reconciliations, transactions } from "./schema";

export class ReconcileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReconcileError";
  }
}

export function getOpenReconciliation(db: Db, accountId: string): Reconciliation | null {
  return (
    db
      .select()
      .from(reconciliations)
      .where(and(eq(reconciliations.accountId, accountId), eq(reconciliations.status, "in_progress")))
      .get() ?? null
  );
}

export function listCompletedReconciliations(db: Db, accountId: string): Reconciliation[] {
  return db
    .select()
    .from(reconciliations)
    .where(and(eq(reconciliations.accountId, accountId), eq(reconciliations.status, "completed")))
    .orderBy(desc(reconciliations.statementDate), desc(reconciliations.completedAt))
    .all();
}

export function selectedIds(db: Db, reconciliationId: string): Set<string> {
  return new Set(
    db
      .select({ id: reconciliationItems.transactionId })
      .from(reconciliationItems)
      .where(eq(reconciliationItems.reconciliationId, reconciliationId))
      .all()
      .map((r) => r.id),
  );
}

/** Starts a reconciliation. An account has at most one in progress. */
export function startReconciliation(db: Db, rec: Omit<Reconciliation, "status" | "adjustmentTransactionId" | "completedAt">): void {
  db.transaction(() => {
    if (getOpenReconciliation(db, rec.accountId)) throw new ReconcileError("A reconciliation for this account is already in progress.");
    db.insert(reconciliations)
      .values({ ...rec, status: "in_progress", adjustmentTransactionId: null, completedAt: null })
      .run();
  });
}

/** Saves which transactions are ticked, so the work can be finished later. */
export function saveSelection(db: Db, reconciliationId: string, ids: readonly string[]): void {
  db.transaction(() => {
    const rec = db.select().from(reconciliations).where(eq(reconciliations.id, reconciliationId)).get();
    if (!rec || rec.status !== "in_progress") throw new ReconcileError("This reconciliation is no longer in progress.");
    db.delete(reconciliationItems).where(eq(reconciliationItems.reconciliationId, reconciliationId)).run();
    const valid = eligibleIds(db, rec.accountId, ids);
    if (valid.length > 0) db.insert(reconciliationItems).values(valid.map((transactionId) => ({ reconciliationId, transactionId }))).run();
  });
}

export function cancelReconciliation(db: Db, reconciliationId: string): void {
  db.delete(reconciliations).where(and(eq(reconciliations.id, reconciliationId), eq(reconciliations.status, "in_progress"))).run();
}

/** Of `ids`, the ones that exist in this account and aren't reconciled yet. */
function eligibleIds(db: Db, accountId: string, ids: readonly string[]): string[] {
  const unique = [...new Set(ids)];
  const found: string[] = [];
  // Batches keep each query under SQLite's bound-parameter limit.
  for (let i = 0; i < unique.length; i += 500) {
    const rows = db
      .select({ id: transactions.id, status: transactions.status })
      .from(transactions)
      .where(and(inArray(transactions.id, unique.slice(i, i + 500)), eq(transactions.accountId, accountId)))
      .all();
    for (const r of rows) if (r.status !== "reconciled") found.push(r.id);
  }
  return found;
}

/**
 * Finishes a reconciliation: checks the ticked transactions really bring the
 * account to the statement balance (re-computed here, not trusted from the
 * browser), optionally adds an adjustment for the gap, and locks them all,
 * in one database transaction.
 */
export function completeReconciliation(db: Db, reconciliationId: string, ids: readonly string[], adjustment: Transaction | null, now: string): void {
  db.transaction(() => {
    const rec = db.select().from(reconciliations).where(eq(reconciliations.id, reconciliationId)).get();
    if (!rec || rec.status !== "in_progress") throw new ReconcileError("This reconciliation is no longer in progress.");
    const account = listAccounts(db).find((a) => a.id === rec.accountId);
    if (!account) throw new ReconcileError("The account no longer exists.");

    const chosen = eligibleIds(db, rec.accountId, ids);
    if (adjustment) {
      if (adjustment.accountId !== rec.accountId) throw new ReconcileError("The adjustment belongs to another account.");
      replaceTransactions(db, [], [adjustment]);
      chosen.push(adjustment.id);
    }

    const all = listTransactions(db, { accountId: rec.accountId });
    const { difference } = summarize(account, all, new Set(chosen), rec.statementBalance);
    // Throwing rolls back everything, including the adjustment just added.
    if (difference !== 0) throw new ReconcileError("The ticked transactions don't match the statement balance.");

    for (let i = 0; i < chosen.length; i += 500) {
      db.update(transactions).set({ status: "reconciled" }).where(inArray(transactions.id, chosen.slice(i, i + 500))).run();
    }
    db.delete(reconciliationItems).where(eq(reconciliationItems.reconciliationId, reconciliationId)).run();
    if (chosen.length > 0) db.insert(reconciliationItems).values(chosen.map((transactionId) => ({ reconciliationId, transactionId }))).run();
    db.update(reconciliations)
      .set({ status: "completed", completedAt: now, adjustmentTransactionId: adjustment?.id ?? null })
      .where(eq(reconciliations.id, reconciliationId))
      .run();
  });
}

/**
 * Reopens the most recent completed reconciliation of an account: its
 * transactions go back to cleared (unlocked) and its adjustment, if any, is
 * removed. Only the latest can be undone, so earlier statements stay intact.
 */
export function undoLatestReconciliation(db: Db, accountId: string): Reconciliation | null {
  return db.transaction(() => {
    const [latest] = listCompletedReconciliations(db, accountId);
    if (!latest) return null;
    const ids = [...selectedIds(db, latest.id)];
    for (let i = 0; i < ids.length; i += 500) {
      db.update(transactions).set({ status: "cleared" }).where(inArray(transactions.id, ids.slice(i, i + 500))).run();
    }
    db.delete(reconciliations).where(eq(reconciliations.id, latest.id)).run();
    if (latest.adjustmentTransactionId) {
      try {
        replaceTransactions(db, [latest.adjustmentTransactionId], []);
      } catch (error) {
        // Already deleted by hand: nothing left to remove.
        if (!(error instanceof LedgerValidationError)) throw error;
      }
    }
    return latest;
  });
}
