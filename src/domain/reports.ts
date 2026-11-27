/**
 * Report calculations: cash flow by month, spending by category, net worth
 * over time, and top payees. Everything works in one currency (the
 * household's main one) and leaves out transfers between the user's own
 * accounts, which are neither income nor spending.
 */
import { compareDates, endOfMonth, monthKey, type ISODate } from "@/lib/dates";
import type { CurrencyCode } from "@/lib/money";
import { balancesByAccount } from "./balances";
import { monthRange, shiftMonth, type MonthKey } from "./budgets";
import type { Account, Category, Transaction } from "./types";

export const REPORT_RANGES = {
  "3m": { label: "Last 3 months" },
  "6m": { label: "Last 6 months" },
  "12m": { label: "Last 12 months" },
  ytd: { label: "Year to date" },
  all: { label: "All time" },
} as const;

export type ReportRange = keyof typeof REPORT_RANGES;

export function isReportRange(value: unknown): value is ReportRange {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(REPORT_RANGES, value);
}

/** The months a range covers, oldest first, ending with `currentMonth`. */
export function resolveRange(range: ReportRange, currentMonth: MonthKey, firstMonth: MonthKey | null): MonthKey[] {
  const back = (n: number) => monthRange(shiftMonth(currentMonth, -(n - 1)), currentMonth);
  switch (range) {
    case "3m":
      return back(3);
    case "6m":
      return back(6);
    case "12m":
      return back(12);
    case "ytd":
      return monthRange(`${currentMonth.slice(0, 4)}-01`, currentMonth);
    case "all":
      return monthRange(firstMonth && firstMonth < currentMonth ? firstMonth : currentMonth, currentMonth);
  }
}

/** The same number of months, immediately before `months`. */
export function previousPeriod(months: readonly MonthKey[]): MonthKey[] {
  if (months.length === 0) return [];
  return monthRange(shiftMonth(months[0], -months.length), shiftMonth(months[0], -1));
}

export interface Flow {
  income: number;
  /** Positive number: money spent, net of refunds. */
  spending: number;
}

/**
 * Splits one transaction into income and spending. Categorized money
 * follows its category's kind (so a refund in Groceries reduces spending
 * rather than counting as income); uncategorized money follows its sign.
 */
function addFlow(flow: Flow, amount: number, category: Category | undefined): void {
  if (category?.kind === "income") flow.income += amount;
  else if (category?.kind === "expense") flow.spending -= amount;
  else if (amount > 0) flow.income += amount;
  else flow.spending -= amount;
}

function eligible(accounts: readonly Account[], currency: CurrencyCode): Set<string> {
  return new Set(accounts.filter((a) => a.currency === currency).map((a) => a.id));
}

export interface MonthFlow extends Flow {
  month: MonthKey;
  /** income - spending */
  net: number;
}

export function monthlyFlows(
  transactions: readonly Transaction[],
  accounts: readonly Account[],
  categories: readonly Category[],
  currency: CurrencyCode,
  months: readonly MonthKey[],
): MonthFlow[] {
  const ids = eligible(accounts, currency);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const flows = new Map(months.map((m) => [m, { income: 0, spending: 0 }]));
  for (const tx of transactions) {
    if (tx.transferGroupId !== null || !ids.has(tx.accountId)) continue;
    const flow = flows.get(monthKey(tx.date));
    if (!flow) continue;
    if (tx.splits.length > 0) for (const s of tx.splits) addFlow(flow, s.amount, byId.get(s.categoryId));
    else addFlow(flow, tx.amount, tx.categoryId ? byId.get(tx.categoryId) : undefined);
  }
  return months.map((month) => {
    const f = flows.get(month)!;
    return { month, ...f, net: f.income - f.spending };
  });
}

export interface PeriodSummary {
  income: number;
  spending: number;
  net: number;
  /** Share of income kept, or null when there was no income. */
  savingsRate: number | null;
}

export function summarize(flows: readonly MonthFlow[]): PeriodSummary {
  const income = flows.reduce((s, f) => s + f.income, 0);
  const spending = flows.reduce((s, f) => s + f.spending, 0);
  const net = income - spending;
  return { income, spending, net, savingsRate: income > 0 ? net / income : null };
}

export const OTHER_ID = "__other";
export const UNCATEGORIZED_ID = "__uncategorized";

export interface CategorySpend {
  id: string;
  name: string;
  /** Positive: money spent, net of refunds. */
  amount: number;
  /** Share of all spending in the period. */
  share: number;
}

/**
 * Spending per expense category for the months given, largest first. The
 * tail beyond `top` folds into one "Other" row instead of becoming a long
 * list of slivers. Categories where refunds outweigh purchases are left out.
 */
export function spendingByCategory(
  transactions: readonly Transaction[],
  accounts: readonly Account[],
  categories: readonly Category[],
  currency: CurrencyCode,
  months: readonly MonthKey[],
  top = 10,
): CategorySpend[] {
  const ids = eligible(accounts, currency);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const inRange = new Set(months);
  const totals = new Map<string, number>();
  const add = (id: string, amount: number) => totals.set(id, (totals.get(id) ?? 0) - amount);

  for (const tx of transactions) {
    if (tx.transferGroupId !== null || !ids.has(tx.accountId) || !inRange.has(monthKey(tx.date))) continue;
    const parts = tx.splits.length > 0 ? tx.splits.map((s) => ({ id: s.categoryId, amount: s.amount })) : [{ id: tx.categoryId, amount: tx.amount }];
    for (const p of parts) {
      const category = p.id ? byId.get(p.id) : undefined;
      if (category?.kind === "income") continue;
      if (!category) {
        if (p.amount < 0) add(UNCATEGORIZED_ID, p.amount);
        continue;
      }
      add(category.id, p.amount);
    }
  }

  const rows = [...totals]
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) => ({ id, name: id === UNCATEGORIZED_ID ? "Uncategorized" : (byId.get(id)?.name ?? "Deleted category"), amount }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const shown = rows.length > top ? rows.slice(0, top - 1) : rows;
  const rest = rows.length > top ? rows.slice(top - 1) : [];
  const result = shown.map((r) => ({ ...r, share: total > 0 ? r.amount / total : 0 }));
  if (rest.length > 0) {
    const amount = rest.reduce((s, r) => s + r.amount, 0);
    result.push({ id: OTHER_ID, name: `Other (${rest.length} categories)`, amount, share: total > 0 ? amount / total : 0 });
  }
  return result;
}

export interface NetWorthPoint {
  month: MonthKey;
  /** Balance at the end of the month (or today, for the current month). */
  date: ISODate;
  value: number;
}

/** Net worth at each month end, across accounts in `currency`. */
export function netWorthByMonth(
  transactions: readonly Transaction[],
  accounts: readonly Account[],
  currency: CurrencyCode,
  months: readonly MonthKey[],
  today: ISODate,
): NetWorthPoint[] {
  const included = accounts.filter((a) => a.currency === currency);
  return months.map((month) => {
    const end = endOfMonth(`${month}-01`);
    const date = compareDates(end, today) > 0 ? today : end;
    const balances = balancesByAccount(included, transactions, date);
    return { month, date, value: [...balances.values()].reduce((s, v) => s + v, 0) };
  });
}

export interface PayeeSpend {
  payee: string;
  amount: number;
  count: number;
}

/** Where the money went, by payee (case-insensitive), largest first. */
export function topPayees(
  transactions: readonly Transaction[],
  accounts: readonly Account[],
  categories: readonly Category[],
  currency: CurrencyCode,
  months: readonly MonthKey[],
  limit = 10,
): PayeeSpend[] {
  const ids = eligible(accounts, currency);
  const income = new Set(categories.filter((c) => c.kind === "income").map((c) => c.id));
  const inRange = new Set(months);
  const totals = new Map<string, PayeeSpend>();
  for (const tx of transactions) {
    if (tx.transferGroupId !== null || !ids.has(tx.accountId) || !inRange.has(monthKey(tx.date))) continue;
    if (tx.categoryId !== null && income.has(tx.categoryId)) continue;
    const key = tx.payee.trim().toLocaleLowerCase("en");
    const entry = totals.get(key) ?? { payee: tx.payee.trim(), amount: 0, count: 0 };
    entry.amount -= tx.amount;
    entry.count += 1;
    totals.set(key, entry);
  }
  return [...totals.values()]
    .filter((p) => p.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.payee.localeCompare(b.payee))
    .slice(0, limit);
}

/** Change from `before` to `after` as a share of `before`, or null when there is no base. */
export function relativeChange(before: number, after: number): number | null {
  if (before === 0) return null;
  return (after - before) / Math.abs(before);
}
