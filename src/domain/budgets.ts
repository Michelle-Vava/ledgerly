/**
 * Monthly budgets: what was planned, what was spent, and what is left.
 *
 * Budgets work in one currency, the household's main one. Spending in
 * accounts with another currency is left out rather than mixed in without
 * an exchange rate.
 */
import { addMonths, monthKey } from "@/lib/dates";
import { CURRENCIES, parseAmount, type CurrencyCode } from "@/lib/money";
import type { Account, Category, Transaction } from "./types";

/** "2026-11" */
export type MonthKey = string;

export interface Budget {
  month: MonthKey;
  categoryId: string;
  /** Minor units, never negative. */
  amount: number;
}

export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function shiftMonth(month: MonthKey, by: number): MonthKey {
  return monthKey(addMonths(`${month}-01`, by));
}

/** Every month from `from` to `to`, inclusive. */
export function monthRange(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

export function formatMonth(month: MonthKey): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/**
 * The main currency: the one chosen in settings, or else the one most
 * accounts use (ties go to the first account's).
 */
export function budgetCurrency(accounts: readonly Account[], preferred: CurrencyCode | null = null): CurrencyCode {
  if (preferred) return preferred;
  const counts = new Map<CurrencyCode, number>();
  for (const a of accounts) counts.set(a.currency, (counts.get(a.currency) ?? 0) + 1);
  let best: CurrencyCode = accounts[0]?.currency ?? "USD";
  for (const [currency, n] of counts) if (n > (counts.get(best) ?? 0)) best = currency;
  return best;
}

/** Net activity per month and category: negative is spending, positive is refunds or income. */
export type Activity = Map<MonthKey, Map<string, number>>;

/**
 * Sums transactions by month and category, splits included, transfers
 * excluded, only for accounts in `currency`.
 */
export function monthlyActivity(transactions: readonly Transaction[], accounts: readonly Account[], currency: CurrencyCode): Activity {
  const inCurrency = new Set(accounts.filter((a) => a.currency === currency).map((a) => a.id));
  const activity: Activity = new Map();
  const add = (month: MonthKey, categoryId: string, amount: number) => {
    const byCategory = activity.get(month) ?? new Map<string, number>();
    byCategory.set(categoryId, (byCategory.get(categoryId) ?? 0) + amount);
    activity.set(month, byCategory);
  };
  for (const tx of transactions) {
    if (tx.transferGroupId !== null || !inCurrency.has(tx.accountId)) continue;
    const month = monthKey(tx.date);
    if (tx.splits.length > 0) for (const s of tx.splits) add(month, s.categoryId, s.amount);
    else if (tx.categoryId !== null) add(month, tx.categoryId, tx.amount);
  }
  return activity;
}

/** Spending as a positive number; refunds larger than purchases make it negative. */
export function spentIn(activity: Activity, month: MonthKey, categoryId: string): number {
  return -(activity.get(month)?.get(categoryId) ?? 0);
}

export type BudgetStatus = "none" | "ok" | "warning" | "over";

export interface BudgetLine {
  category: Category;
  budgeted: number;
  spent: number;
  /** Carried in from last month (rollover categories only). Negative means overspending carried in. */
  carryIn: number;
  /** What would carry in if rollover were on; lets the editor preview the switch. */
  potentialCarryIn: number;
  /** carryIn + budgeted - spent */
  available: number;
  rollover: boolean;
  /** Share of (carryIn + budgeted) spent, or null when nothing was available. */
  usedRatio: number | null;
  status: BudgetStatus;
}

export interface BudgetMonth {
  month: MonthKey;
  currency: CurrencyCode;
  lines: BudgetLine[];
  totals: {
    budgeted: number;
    spent: number;
    available: number;
    /** Income received this month, from income categories. */
    income: number;
    /** Income not yet given a job: income - budgeted. */
    unassigned: number;
  };
}

/** At this share of the available money, a category is flagged as nearly used up. */
export const WARNING_RATIO = 0.9;

function statusFor(budgeted: number, carryIn: number, spent: number): { usedRatio: number | null; status: BudgetStatus } {
  const pool = budgeted + carryIn;
  if (pool <= 0) {
    if (spent > 0 || pool < 0) return { usedRatio: null, status: "over" };
    return { usedRatio: null, status: "none" };
  }
  const usedRatio = spent / pool;
  if (spent > pool) return { usedRatio, status: "over" };
  if (usedRatio >= WARNING_RATIO) return { usedRatio, status: "warning" };
  return { usedRatio, status: "ok" };
}

/**
 * Carry-in for a rollover category: replay every month from `firstMonth`
 * up to (not including) `month`, letting each month's leftover, positive or
 * negative, flow into the next.
 */
export function carryInFor(
  categoryId: string,
  month: MonthKey,
  firstMonth: MonthKey,
  budgetByKey: ReadonlyMap<string, number>,
  activity: Activity,
): number {
  let carry = 0;
  for (let m = firstMonth; m < month; m = shiftMonth(m, 1)) {
    carry = carry + (budgetByKey.get(`${m}|${categoryId}`) ?? 0) - spentIn(activity, m, categoryId);
  }
  return carry;
}

export interface BuildBudgetMonthInput {
  month: MonthKey;
  currency: CurrencyCode;
  categories: readonly Category[];
  budgets: readonly Budget[];
  rolloverCategoryIds: ReadonlySet<string>;
  activity: Activity;
}

/**
 * Lines for every active expense category, plus archived ones that still
 * have a budget or spending this month (so nothing silently disappears).
 */
export function buildBudgetMonth(input: BuildBudgetMonthInput): BudgetMonth {
  const { month, currency, categories, budgets, rolloverCategoryIds, activity } = input;
  const budgetByKey = new Map(budgets.map((b) => [`${b.month}|${b.categoryId}`, b.amount]));
  const allMonths = [...budgets.map((b) => b.month), ...activity.keys()];
  const firstMonth = allMonths.length > 0 ? allMonths.reduce((a, b) => (a < b ? a : b)) : month;

  const lines: BudgetLine[] = [];
  for (const category of categories) {
    if (category.kind !== "expense") continue;
    const budgeted = budgetByKey.get(`${month}|${category.id}`) ?? 0;
    const spent = spentIn(activity, month, category.id);
    if (category.archived && budgeted === 0 && spent === 0) continue;
    const rollover = rolloverCategoryIds.has(category.id);
    const potentialCarryIn = carryInFor(category.id, month, firstMonth, budgetByKey, activity);
    const carryIn = rollover ? potentialCarryIn : 0;
    lines.push({
      category,
      budgeted,
      spent,
      carryIn,
      potentialCarryIn,
      available: carryIn + budgeted - spent,
      rollover,
      ...statusFor(budgeted, carryIn, spent),
    });
  }

  const income = categories
    .filter((c) => c.kind === "income")
    .reduce((sum, c) => sum + (activity.get(month)?.get(c.id) ?? 0), 0);
  const budgeted = lines.reduce((s, l) => s + l.budgeted, 0);
  return {
    month,
    currency,
    lines,
    totals: {
      budgeted,
      spent: lines.reduce((s, l) => s + l.spent, 0),
      available: lines.reduce((s, l) => s + l.available, 0),
      income,
      unassigned: income - budgeted,
    },
  };
}

/**
 * Average monthly spending over the `months` months before `month`,
 * rounded up to a whole currency unit (a budget of $347 reads better than
 * $346.83). Never negative.
 */
export function averageSpending(activity: Activity, categoryId: string, month: MonthKey, currency: CurrencyCode, months = 3): number {
  let total = 0;
  for (let i = 1; i <= months; i++) total += spentIn(activity, shiftMonth(month, -i), categoryId);
  const unit = 10 ** CURRENCIES[currency].decimals;
  return Math.max(0, Math.ceil(total / months / unit) * unit);
}

/**
 * Reads a typed budget amount. Blank means "no budget" (0). Negative
 * budgets make no sense and are refused.
 */
export function parseBudgetInput(input: string, currency: CurrencyCode): { ok: true; amount: number } | { ok: false; error: string } {
  if (input.trim() === "") return { ok: true, amount: 0 };
  const amount = parseAmount(input, currency);
  if (amount === null) return { ok: false, error: `“${input}” is not an amount.` };
  if (amount < 0) return { ok: false, error: "Budgets can't be negative." };
  return { ok: true, amount };
}
