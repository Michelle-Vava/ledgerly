"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import {
  advanceSchedule,
  deleteSchedule as removeSchedule,
  getSchedule,
  insertSchedule,
  listSchedules,
  postOccurrence,
} from "@/db/recurring-repository";
import { LedgerValidationError, getTransaction, listAccounts, listCategories, listTransactions } from "@/db/repository";
import { listRules } from "@/db/category-repository";
import {
  detectRecurring,
  occurrence,
  occurrenceFormValues,
  scheduleFromSuggestion,
  validateScheduleInput,
  type ScheduleErrors,
} from "@/domain/recurring";
import { findMatchingRule, isRuleEligible } from "@/domain/rules";
import { buildTransactions } from "@/domain/transaction-form";
import { todayISO } from "@/lib/dates";
import { getWritableDb, getWriter } from "@/server/db";

export interface ScheduleFormState {
  errors: ScheduleErrors;
  savedAt?: number;
}

export interface OccurrenceState {
  error?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

async function maps() {
  const db = await getWritableDb();
  return {
    db,
    accounts: new Map(listAccounts(db).map((a) => [a.id, a])),
    categories: new Map(listCategories(db).map((c) => [c.id, c])),
  };
}

export async function createSchedule(_prev: ScheduleFormState, formData: FormData): Promise<ScheduleFormState> {
  const { db, ...ctx } = await maps();
  const result = validateScheduleInput(
    {
      name: text(formData, "name"),
      kind: text(formData, "kind"),
      accountId: text(formData, "accountId"),
      toAccountId: text(formData, "toAccountId"),
      amount: text(formData, "amount"),
      categoryId: text(formData, "categoryId"),
      memo: text(formData, "memo"),
      unit: text(formData, "unit"),
      interval: text(formData, "interval"),
      startDate: text(formData, "startDate"),
      endDate: text(formData, "endDate"),
      weekendRule: text(formData, "weekendRule"),
    },
    ctx,
  );
  if (!result.ok) return { errors: result.errors };
  insertSchedule(db, { id: `rec_${randomUUID()}`, ...result.value, nextIndex: 0, createdAt: new Date().toISOString() });
  refresh();
  return { errors: {}, savedAt: Date.now() };
}

export async function deleteSchedule(formData: FormData): Promise<void> {
  removeSchedule(await getWritableDb(), text(formData, "id"));
  refresh();
}

/** Records one occurrence as a real transaction (two, for a transfer). */
export async function enterOccurrence(_prev: OccurrenceState, formData: FormData): Promise<OccurrenceState> {
  const { db, ...ctx } = await maps();
  const schedule = getSchedule(db, text(formData, "id"));
  const index = Number(text(formData, "index"));
  if (!schedule || !Number.isInteger(index)) return { error: "This schedule no longer exists." };
  if (index !== schedule.nextIndex) {
    // Already handled, e.g. in another tab: nothing to do, just show the latest state.
    refresh();
    return {};
  }
  const occ = occurrence(schedule, index);
  const account = ctx.accounts.get(schedule.accountId);
  if (!occ || !account) return { error: "This occurrence is past the schedule's end date." };

  const built = buildTransactions(occurrenceFormValues(schedule, occ, account.currency), {
    ...ctx,
    newId: () => `tx_${randomUUID()}`,
    newTransferGroupId: () => `trf_${randomUUID()}`,
    now: new Date().toISOString(),
  });
  if (!built.ok) return { error: Object.values(built.errors).join(" ") };

  // A schedule without a category still benefits from the rules.
  const rules = listRules(db);
  const rows = built.transactions.map((tx) => {
    if (!isRuleEligible(tx)) return tx;
    const rule = findMatchingRule(rules, tx);
    return rule ? { ...tx, categoryId: rule.categoryId } : tx;
  });

  try {
    const { actor } = await getWriter();
    postOccurrence(db, schedule.id, index, rows, { ...actor, label: `Entered ${schedule.name} (recurring)` });
  } catch (error) {
    if (error instanceof LedgerValidationError) return { error: error.problems.flatMap((p) => p.errors).join(" ") };
    throw error;
  }
  refresh();
  return {};
}

/** Skips one occurrence (this month's gym fee was waived) without recording anything. */
export async function skipOccurrence(_prev: OccurrenceState, formData: FormData): Promise<OccurrenceState> {
  advanceSchedule(await getWritableDb(), text(formData, "id"), Number(text(formData, "index")));
  refresh();
  return {};
}

/** The bill was already entered by hand: count it as paid, add nothing. */
export async function markOccurrencePaid(_prev: OccurrenceState, formData: FormData): Promise<OccurrenceState> {
  const db = await getWritableDb();
  if (!getTransaction(db, text(formData, "transactionId"))) return { error: "That payment no longer exists." };
  advanceSchedule(db, text(formData, "id"), Number(text(formData, "index")));
  refresh();
  return {};
}

/** Creates a schedule from a detected pattern, anchored on its last payment. */
export async function createFromSuggestion(formData: FormData): Promise<void> {
  const db = await getWritableDb();
  const key = text(formData, "key");
  const suggestion = detectRecurring(listTransactions(db), listSchedules(db), todayISO()).find(
    (s) => `${s.accountId}|${s.name}|${s.kind}` === key,
  );
  if (suggestion) {
    insertSchedule(db, { id: `rec_${randomUUID()}`, ...scheduleFromSuggestion(suggestion), createdAt: new Date().toISOString() });
  }
  refresh();
}
