/** Database operations for budgets and per-category budget settings. */
import { and, asc, eq } from "drizzle-orm";
import type { Budget, MonthKey } from "@/domain/budgets";
import type { Db } from "./client";
import { budgetSettings, budgets } from "./schema";

export function listBudgets(db: Db): Budget[] {
  return db.select().from(budgets).orderBy(asc(budgets.month), asc(budgets.categoryId)).all();
}

export function listRolloverCategoryIds(db: Db): Set<string> {
  return new Set(
    db
      .select({ id: budgetSettings.categoryId })
      .from(budgetSettings)
      .where(eq(budgetSettings.rollover, true))
      .all()
      .map((r) => r.id),
  );
}

/**
 * Sets the budget for each listed category in `month`. An amount of zero
 * removes the row, so "no budget" is never stored as a budget of $0.
 */
export function setBudgets(db: Db, month: MonthKey, entries: readonly { categoryId: string; amount: number }[]): void {
  db.transaction(() => {
    for (const { categoryId, amount } of entries) {
      if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError(`Invalid budget amount ${amount}`);
      if (amount === 0) {
        db.delete(budgets).where(and(eq(budgets.month, month), eq(budgets.categoryId, categoryId))).run();
      } else {
        db.insert(budgets)
          .values({ month, categoryId, amount })
          .onConflictDoUpdate({ target: [budgets.month, budgets.categoryId], set: { amount } })
          .run();
      }
    }
  });
}

export function setRollover(db: Db, categoryId: string, rollover: boolean): void {
  db.insert(budgetSettings)
    .values({ categoryId, rollover })
    .onConflictDoUpdate({ target: budgetSettings.categoryId, set: { rollover } })
    .run();
}

/**
 * Copies `from`'s budgets into `to`, only for categories that have no budget
 * in `to` yet, so it never overwrites what someone already planned.
 * Returns how many categories were filled.
 */
export function copyBudgets(db: Db, from: MonthKey, to: MonthKey): number {
  return db.transaction(() => {
    const source = db.select().from(budgets).where(eq(budgets.month, from)).all();
    const taken = new Set(
      db
        .select({ id: budgets.categoryId })
        .from(budgets)
        .where(eq(budgets.month, to))
        .all()
        .map((r) => r.id),
    );
    const fresh = source.filter((b) => !taken.has(b.categoryId));
    if (fresh.length > 0) db.insert(budgets).values(fresh.map((b) => ({ ...b, month: to }))).run();
    return fresh.length;
  });
}
