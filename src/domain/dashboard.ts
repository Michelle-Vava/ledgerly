/**
 * The overview: everything the dashboard shows, calculated in one place
 * from the same building blocks the other pages use, so the numbers here
 * always agree with Budgets, Recurring and Accounts.
 */
import { addDays, compareDates, daysInMonth, endOfMonth, monthKey, parseISODate, type ISODate } from "@/lib/dates";
import type { CurrencyCode } from "@/lib/money";
import { balancesByAccount } from "./balances";
import { buildBudgetMonth, monthlyActivity, shiftMonth, type Budget, type BudgetLine } from "./budgets";
import { forecastBalances, pendingOccurrences, type Occurrence } from "./recurring";
import { categoryLabel } from "./register";
import { isRuleEligible } from "./rules";
import { ACCOUNT_TYPE_INFO, type Account, type Category, type RecurringSchedule, type Transaction } from "./types";

export const UPCOMING_WINDOW_DAYS = 7;
export const RECENT_COUNT = 8;
export const ATTENTION_LIMIT = 4;

export interface DashboardInput {
  today: ISODate;
  currency: CurrencyCode;
  accounts: readonly Account[];
  categories: readonly Category[];
  transactions: readonly Transaction[];
  budgets: readonly Budget[];
  rolloverCategoryIds: ReadonlySet<string>;
  schedules: readonly RecurringSchedule[];
}

export interface UpcomingBill {
  schedule: RecurringSchedule;
  occurrence: Occurrence;
  accountName: string;
  /** Signed effect on the paying account. */
  amount: number;
  overdue: boolean;
}

export interface RecentTransaction {
  transaction: Transaction;
  accountName: string;
  currency: CurrencyCode;
  categoryLabel: string;
}

export interface Dashboard {
  today: ISODate;
  currency: CurrencyCode;
  netWorth: number;
  /** Net worth at the end of last month, for the change figure. */
  netWorthLastMonth: number;
  month: {
    key: string;
    income: number;
    spent: number;
    budgeted: number;
    /** Share of the month's budget spent, or null with no budget. */
    usedRatio: number | null;
    daysLeft: number;
    /** Share of the month already gone, to compare spending pace against. */
    elapsedRatio: number;
  };
  /** Budget lines over or nearly over, worst first. */
  budgetAlerts: BudgetLine[];
  upcoming: UpcomingBill[];
  overdueCount: number;
  recent: RecentTransaction[];
  uncategorizedCount: number;
  pendingCount: number;
  /** Accounts whose scheduled payments would take them below zero in 30 days. */
  overdraftRisks: { account: Account; lowest: number; lowestOn: ISODate }[];
}

export function buildDashboard(input: DashboardInput): Dashboard {
  const { today, currency, accounts, categories, transactions } = input;
  const inCurrency = accounts.filter((a) => a.currency === currency);
  const sum = (m: ReadonlyMap<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);

  const thisMonth = monthKey(today);
  const lastMonthEnd = endOfMonth(`${shiftMonth(thisMonth, -1)}-01`);

  const budget = buildBudgetMonth({
    month: thisMonth,
    currency,
    categories,
    budgets: input.budgets,
    rolloverCategoryIds: input.rolloverCategoryIds,
    activity: monthlyActivity(transactions, accounts, currency),
  });
  const { day, year, month } = parseISODate(today);
  const length = daysInMonth(year, month);

  const severity = (l: BudgetLine) => l.spent - (l.budgeted + l.carryIn);
  const budgetAlerts = budget.lines
    .filter((l) => (l.status === "over" || l.status === "warning") && (l.budgeted > 0 || l.spent > 0))
    .sort((a, b) => (a.status === b.status ? severity(b) - severity(a) : a.status === "over" ? -1 : 1))
    .slice(0, ATTENTION_LIMIT);

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const until = addDays(today, UPCOMING_WINDOW_DAYS);
  const upcoming: UpcomingBill[] = [];
  let overdueCount = 0;
  for (const schedule of input.schedules) {
    for (const occurrence of pendingOccurrences(schedule, until)) {
      const overdue = compareDates(occurrence.due, today) < 0;
      if (overdue) overdueCount++;
      upcoming.push({
        schedule,
        occurrence,
        accountName: accountById.get(schedule.accountId)?.name ?? "Deleted account",
        amount: schedule.kind === "income" ? schedule.amount : -schedule.amount,
        overdue,
      });
    }
  }
  upcoming.sort((a, b) => compareDates(a.occurrence.due, b.occurrence.due) || a.schedule.name.localeCompare(b.schedule.name));

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const recent = [...transactions]
    .filter((t) => compareDates(t.date, today) <= 0)
    .sort((a, b) => compareDates(b.date, a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, RECENT_COUNT)
    .map((transaction) => {
      const account = accountById.get(transaction.accountId);
      return {
        transaction,
        accountName: account?.name ?? "Deleted account",
        currency: account?.currency ?? currency,
        categoryLabel: categoryLabel(transaction, categoryById),
      };
    });

  const forecast = forecastBalances(
    accounts.filter((a) => !a.archived),
    balancesByAccount(accounts, transactions),
    input.schedules,
    today,
    30,
    (a) => ACCOUNT_TYPE_INFO[a.type].liability,
  );

  return {
    today,
    currency,
    netWorth: sum(balancesByAccount(inCurrency, transactions, today)),
    netWorthLastMonth: sum(balancesByAccount(inCurrency, transactions, lastMonthEnd)),
    month: {
      key: thisMonth,
      income: budget.totals.income,
      spent: budget.totals.spent,
      budgeted: budget.totals.budgeted,
      usedRatio: budget.totals.budgeted > 0 ? budget.totals.spent / budget.totals.budgeted : null,
      daysLeft: length - day + 1,
      elapsedRatio: day / length,
    },
    budgetAlerts,
    upcoming: upcoming.slice(0, 8),
    overdueCount,
    recent,
    uncategorizedCount: transactions.filter(isRuleEligible).length,
    pendingCount: transactions.filter((t) => t.status === "pending").length,
    overdraftRisks: forecast
      .filter((f) => f.goesNegative)
      .map((f) => ({ account: accountById.get(f.accountId)!, lowest: f.lowest, lowestOn: f.lowestOn })),
  };
}
