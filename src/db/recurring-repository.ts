/** Database operations for recurring schedules. */
import { and, asc, eq } from "drizzle-orm";
import type { RecurringSchedule, Transaction } from "@/domain/types";
import type { Db } from "./client";
import { replaceTransactions, type JournalMeta } from "./repository";
import { recurringSchedules } from "./schema";

export function listSchedules(db: Db): RecurringSchedule[] {
  return db.select().from(recurringSchedules).orderBy(asc(recurringSchedules.name), asc(recurringSchedules.createdAt)).all();
}

export function getSchedule(db: Db, id: string): RecurringSchedule | null {
  return db.select().from(recurringSchedules).where(eq(recurringSchedules.id, id)).get() ?? null;
}

export function insertSchedule(db: Db, schedule: RecurringSchedule): void {
  db.insert(recurringSchedules).values(schedule).run();
}

export function deleteSchedule(db: Db, id: string): void {
  db.delete(recurringSchedules).where(eq(recurringSchedules.id, id)).run();
}

/**
 * Moves a schedule past occurrence `expectedIndex`, but only if that is still
 * its next occurrence. This compare-and-set is what stops a double click or a
 * second browser tab from entering the same bill twice: the second attempt
 * finds the index already moved and changes nothing.
 */
export function advanceSchedule(db: Db, id: string, expectedIndex: number): boolean {
  const result = db
    .update(recurringSchedules)
    .set({ nextIndex: expectedIndex + 1 })
    .where(and(eq(recurringSchedules.id, id), eq(recurringSchedules.nextIndex, expectedIndex)))
    .run();
  return result.changes === 1;
}

/**
 * Enters an occurrence: advances the schedule and writes its transactions in
 * one database transaction. Returns false, writing nothing, if the
 * occurrence was already handled.
 */
export function postOccurrence(
  db: Db,
  id: string,
  expectedIndex: number,
  rows: readonly Transaction[],
  meta: JournalMeta = { label: "Entered a recurring bill" },
): boolean {
  return db.transaction(() => {
    if (!advanceSchedule(db, id, expectedIndex)) return false;
    // Throws on invalid rows, which rolls the advance back too.
    replaceTransactions(db, [], rows, meta);
    return true;
  });
}
