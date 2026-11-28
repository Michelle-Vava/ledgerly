import { describe, expect, it } from "vitest";
import { balancesByAccount } from "./balances";
import { buildDashboard, type DashboardInput } from "./dashboard";
import { DEMO_ACCOUNT_IDS, generateDemoBudgets, generateDemoData } from "./demo-data";
import { detectRecurring, scheduleFromSuggestion } from "./recurring";
import type { RecurringSchedule, Transaction } from "./types";

const demo = generateDemoData();
const today = "2026-11-20";
const schedules: RecurringSchedule[] = detectRecurring(demo.transactions.filter((t) => t.date <= "2026-10-31"), [], "2026-10-31").map((s, i) => ({
  id: `rec_${i}`,
  ...scheduleFromSuggestion(s),
  createdAt: "2025-06-01T00:00:00.000Z",
}));

const input = (overrides: Partial<DashboardInput> = {}): DashboardInput => ({
  today,
  currency: "USD",
  accounts: demo.accounts,
  categories: demo.categories,
  transactions: demo.transactions,
  budgets: generateDemoBudgets(),
  rolloverCategoryIds: new Set(),
  schedules,
  ...overrides,
});

describe("buildDashboard", () => {
  const d = buildDashboard(input());

  it("reports net worth today and at the end of last month", () => {
    const sum = (asOf: string) => [...balancesByAccount(demo.accounts, demo.transactions, asOf).values()].reduce((s, v) => s + v, 0);
    expect(d.netWorth).toBe(sum(today));
    expect(d.netWorthLastMonth).toBe(sum("2026-10-31"));
  });

  it("tracks the month's spending pace", () => {
    expect(d.month).toMatchObject({ key: "2026-11", daysLeft: 11 });
    expect(d.month.elapsedRatio).toBeCloseTo(20 / 30);
    expect(d.month.budgeted).toBeGreaterThan(0);
    expect(d.month.usedRatio).toBeCloseTo(d.month.spent / d.month.budgeted);
  });

  it("only flags budgets that are over or nearly used, worst first", () => {
    expect(d.budgetAlerts.length).toBeLessThanOrEqual(4);
    for (const line of d.budgetAlerts) expect(["over", "warning"]).toContain(line.status);
    const overFirst = d.budgetAlerts.findIndex((l) => l.status === "warning");
    if (overFirst !== -1) expect(d.budgetAlerts.slice(overFirst).every((l) => l.status === "warning")).toBe(true);
  });

  it("shows recent transactions newest first, never future ones", () => {
    expect(d.recent).toHaveLength(8);
    expect(d.recent.every((r) => r.transaction.date <= today)).toBe(true);
    for (let i = 1; i < d.recent.length; i++) expect(d.recent[i - 1].transaction.date >= d.recent[i].transaction.date).toBe(true);
  });

  it("lists the next week's bills and counts overdue ones", () => {
    // Schedules were detected from history up to October, so November's bills are still unhandled.
    expect(d.overdueCount).toBeGreaterThan(0);
    expect(d.upcoming.length).toBeLessThanOrEqual(8);
    for (let i = 1; i < d.upcoming.length; i++) expect(d.upcoming[i - 1].occurrence.due <= d.upcoming[i].occurrence.due).toBe(true);
    expect(d.upcoming.every((u) => u.occurrence.due <= "2026-11-27")).toBe(true);
  });

  it("counts transactions that need a category", () => {
    expect(d.uncategorizedCount).toBe(0);
    const extra: Transaction = { ...demo.transactions[0], id: "tx_new", categoryId: null, transferGroupId: null, splits: [] };
    expect(buildDashboard(input({ transactions: [...demo.transactions, extra] })).uncategorizedCount).toBe(1);
  });

  it("warns when scheduled bills would overdraw an account", () => {
    const huge: RecurringSchedule = { ...schedules[0], id: "rec_huge", name: "Huge bill", kind: "expense", accountId: DEMO_ACCOUNT_IDS.checking, amount: 99_000_00, startDate: "2026-11-25", nextIndex: 0, unit: "month", interval: 1 };
    const risky = buildDashboard(input({ schedules: [...schedules, huge] }));
    expect(risky.overdraftRisks.map((r) => r.account.id)).toContain(DEMO_ACCOUNT_IDS.checking);
    expect(d.overdraftRisks).toEqual([]);
  });

  it("works for an empty ledger", () => {
    const empty = buildDashboard(input({ accounts: [], transactions: [], budgets: [], schedules: [] }));
    expect(empty).toMatchObject({ netWorth: 0, recent: [], upcoming: [], budgetAlerts: [], uncategorizedCount: 0 });
    expect(empty.month.usedRatio).toBeNull();
  });
});
