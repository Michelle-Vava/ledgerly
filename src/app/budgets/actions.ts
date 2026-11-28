"use server";

import { refresh } from "next/cache";
import { copyBudgets, listBudgets, setBudgets, setRollover } from "@/db/budget-repository";
import { listAccounts, listCategories, listTransactions } from "@/db/repository";
import { averageSpending, budgetCurrency, isMonthKey, monthlyActivity, parseBudgetInput, shiftMonth } from "@/domain/budgets";
import { preferredCurrency } from "@/db/account-repository";
import { getWritableDb } from "@/server/db";

export interface BudgetFormState {
  /** Problems keyed by category id, plus "form" for the whole form. */
  errors: Record<string, string>;
  message?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

/**
 * Saves every budget amount and rollover choice on the page at once.
 * Nothing is saved if any amount is invalid, so a typo in one row can't
 * leave the month half updated.
 */
export async function saveBudgetMonth(_prev: BudgetFormState, formData: FormData): Promise<BudgetFormState> {
  const month = text(formData, "month");
  if (!isMonthKey(month)) return { errors: { form: "Unknown month." } };

  const db = await getWritableDb();
  const currency = budgetCurrency(listAccounts(db), preferredCurrency(db));
  const known = new Map(listCategories(db).map((c) => [c.id, c]));

  const errors: Record<string, string> = {};
  const entries: { categoryId: string; amount: number }[] = [];
  const rollovers: { categoryId: string; rollover: boolean }[] = [];
  for (const categoryId of formData.getAll("categoryId").map(String)) {
    const category = known.get(categoryId);
    if (!category || category.kind !== "expense") continue;
    const parsed = parseBudgetInput(text(formData, `budget:${categoryId}`), currency);
    if (!parsed.ok) errors[categoryId] = parsed.error;
    else entries.push({ categoryId, amount: parsed.amount });
    rollovers.push({ categoryId, rollover: formData.get(`rollover:${categoryId}`) === "on" });
  }
  if (Object.keys(errors).length > 0) return { errors: { ...errors, form: "Fix the highlighted amounts; nothing was saved." } };

  db.transaction(() => {
    setBudgets(db, month, entries);
    for (const r of rollovers) setRollover(db, r.categoryId, r.rollover);
  });
  refresh();
  return { errors: {}, message: "Budget saved." };
}

/** Fills categories with no budget this month from last month's amounts. */
export async function copyPreviousMonth(_prev: BudgetFormState, formData: FormData): Promise<BudgetFormState> {
  const month = text(formData, "month");
  if (!isMonthKey(month)) return { errors: { form: "Unknown month." } };
  const filled = copyBudgets(await getWritableDb(), shiftMonth(month, -1), month);
  refresh();
  return { errors: {}, message: filled === 0 ? "Nothing to copy: every category already has a budget." : `Copied ${filled} budget${filled === 1 ? "" : "s"} from last month.` };
}

/** Fills categories with no budget this month from their 3-month average spending. */
export async function fillFromAverages(_prev: BudgetFormState, formData: FormData): Promise<BudgetFormState> {
  const month = text(formData, "month");
  if (!isMonthKey(month)) return { errors: { form: "Unknown month." } };

  const db = await getWritableDb();
  const accounts = listAccounts(db);
  const currency = budgetCurrency(accounts, preferredCurrency(db));
  const activity = monthlyActivity(listTransactions(db), accounts, currency);
  const taken = new Set(listBudgets(db).filter((b) => b.month === month).map((b) => b.categoryId));

  const entries = listCategories(db)
    .filter((c) => c.kind === "expense" && !c.archived && !taken.has(c.id))
    .map((c) => ({ categoryId: c.id, amount: averageSpending(activity, c.id, month, currency) }))
    .filter((e) => e.amount > 0);
  setBudgets(db, month, entries);
  refresh();
  return { errors: {}, message: entries.length === 0 ? "No empty categories with recent spending." : `Filled ${entries.length} budget${entries.length === 1 ? "" : "s"} from the last 3 months.` };
}
