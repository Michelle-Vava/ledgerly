/** Database operations for categories and categorization rules. */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { RuleAssignment, ValidRuleInput } from "@/domain/rules";
import type { Category, CategoryRule } from "@/domain/types";
import type { Db } from "./client";
import { recordChange, type JournalMeta } from "./journal-repository";
import { getTransactionsByIds } from "./repository";
import { budgets, categories, categoryRules, transactionSplits, transactions } from "./schema";

/* ---------- Categories ---------- */

export function createCategory(db: Db, category: Category): void {
  db.insert(categories).values(category).run();
}

export function updateCategory(db: Db, id: string, patch: Partial<Omit<Category, "id">>): void {
  db.update(categories).set(patch).where(eq(categories.id, id)).run();
}

/** How many transactions and split lines use each category. */
export function categoryUsage(db: Db): Map<string, number> {
  const usage = new Map<string, number>();
  const direct = db
    .select({ id: transactions.categoryId, n: sql<number>`count(*)` })
    .from(transactions)
    .groupBy(transactions.categoryId)
    .all();
  for (const row of direct) if (row.id) usage.set(row.id, row.n);
  const viaSplits = db
    .select({ id: transactionSplits.categoryId, n: sql<number>`count(*)` })
    .from(transactionSplits)
    .groupBy(transactionSplits.categoryId)
    .all();
  for (const row of viaSplits) usage.set(row.id, (usage.get(row.id) ?? 0) + row.n);
  return usage;
}

/** Deletes a category nothing uses. Returns false (and deletes nothing) if it is in use. */
export function deleteUnusedCategory(db: Db, id: string): boolean {
  if ((categoryUsage(db).get(id) ?? 0) > 0) return false;
  db.delete(categories).where(eq(categories.id, id)).run();
  return true;
}

/**
 * Moves everything from one category into another, then deletes the first:
 * transactions, split lines and rules. One database transaction, so a
 * failure part-way leaves both categories untouched.
 */
export function mergeCategories(db: Db, fromId: string, intoId: string, meta: JournalMeta = { label: "Merged categories" }): { moved: number } {
  return db.transaction(() => {
    // Every transaction touching the old category, before and after, for the journal.
    const affected = [
      ...db.select({ id: transactions.id }).from(transactions).where(eq(transactions.categoryId, fromId)).all(),
      ...db.select({ id: transactionSplits.transactionId }).from(transactionSplits).where(eq(transactionSplits.categoryId, fromId)).all(),
    ].map((r) => r.id);
    const before = getTransactionsByIds(db, affected);
    const moved =
      db.update(transactions).set({ categoryId: intoId }).where(eq(transactions.categoryId, fromId)).run().changes +
      db.update(transactionSplits).set({ categoryId: intoId }).where(eq(transactionSplits.categoryId, fromId)).run().changes;
    db.update(categoryRules).set({ categoryId: intoId }).where(eq(categoryRules.categoryId, fromId)).run();
    // Budgets add up: $50 for Coffee plus $300 for Dining becomes $350 for Dining.
    db.run(sql`
      insert into ${budgets} (month, category_id, amount)
      select month, ${intoId}, amount from ${budgets} where category_id = ${fromId}
      on conflict (month, category_id) do update set amount = ${budgets}.amount + excluded.amount
    `);
    // The old category's own budget rows and settings go with it (ON DELETE CASCADE).
    db.delete(categories).where(eq(categories.id, fromId)).run();
    // Money moved from one category to another: reverse and re-post those entries.
    recordChange(db, before, getTransactionsByIds(db, affected), meta);
    return { moved };
  });
}

/* ---------- Rules ---------- */

export function listRules(db: Db): CategoryRule[] {
  return db.select().from(categoryRules).orderBy(asc(categoryRules.priority), asc(categoryRules.createdAt)).all();
}

/** Adds a rule at the end of the list (checked last). */
export function addRule(db: Db, id: string, input: ValidRuleInput, createdAt: string): CategoryRule {
  const last = db.select({ max: sql<number | null>`max(${categoryRules.priority})` }).from(categoryRules).get();
  const rule: CategoryRule = { id, ...input, priority: (last?.max ?? 0) + 1, enabled: true, createdAt };
  db.insert(categoryRules).values(rule).run();
  return rule;
}

export function setRuleEnabled(db: Db, id: string, enabled: boolean): void {
  db.update(categoryRules).set({ enabled }).where(eq(categoryRules.id, id)).run();
}

export function deleteRule(db: Db, id: string): void {
  db.delete(categoryRules).where(eq(categoryRules.id, id)).run();
}

/** Swaps a rule with its neighbour, so it is checked earlier ("up") or later ("down"). */
export function moveRule(db: Db, id: string, direction: "up" | "down"): void {
  db.transaction(() => {
    const ordered = listRules(db);
    const i = ordered.findIndex((r) => r.id === id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (i === -1 || j < 0 || j >= ordered.length) return;
    // Renumber everything so equal or gapped priorities can never confuse the order.
    [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    ordered.forEach((rule, index) => {
      db.update(categoryRules).set({ priority: index + 1 }).where(eq(categoryRules.id, rule.id)).run();
    });
  });
}

/**
 * Writes rule results. Each update re-checks that the transaction is still
 * uncategorized, unsplit, not a transfer and not reconciled, so a change made
 * since the plan was computed is never overwritten.
 */
export function applyRuleAssignments(db: Db, assignments: readonly RuleAssignment[], meta: JournalMeta = { label: "Applied categorization rules" }): number {
  return db.transaction(() => {
    const before = getTransactionsByIds(db, assignments.map((a) => a.transactionId));
    let changed = 0;
    const byCategory = new Map<string, string[]>();
    for (const a of assignments) byCategory.set(a.categoryId, [...(byCategory.get(a.categoryId) ?? []), a.transactionId]);
    for (const [categoryId, ids] of byCategory) {
      for (let k = 0; k < ids.length; k += 500) {
        const batch = ids.slice(k, k + 500);
        changed += db
          .update(transactions)
          .set({ categoryId })
          .where(
            and(
              inArray(transactions.id, batch),
              isNull(transactions.categoryId),
              isNull(transactions.transferGroupId),
              sql`${transactions.status} <> 'reconciled'`,
              sql`not exists (select 1 from ${transactionSplits} where ${transactionSplits.transactionId} = ${transactions.id})`,
            ),
          )
          .run().changes;
      }
    }
    // Journal only the rows that actually changed (some may have been skipped above).
    const after = getTransactionsByIds(db, before.map((t) => t.id));
    const was = new Map(before.map((t) => [t.id, t.categoryId]));
    const changedRows = after.filter((t) => was.get(t.id) !== t.categoryId);
    const changedIds = new Set(changedRows.map((t) => t.id));
    recordChange(db, before.filter((t) => changedIds.has(t.id)), changedRows, meta);
    return changed;
  });
}
