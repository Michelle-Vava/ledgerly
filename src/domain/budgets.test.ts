import { describe, expect, it } from "vitest";
import {
  averageSpending,
  budgetCurrency,
  buildBudgetMonth,
  formatMonth,
  isMonthKey,
  monthRange,
  monthlyActivity,
  parseBudgetInput,
  shiftMonth,
  type Budget,
} from "./budgets";
import { defaultCategories } from "./default-categories";
import { DEMO_ACCOUNT_IDS, DEMO_BUDGETS, generateDemoBudgets, generateDemoData } from "./demo-data";
import type { Account, Transaction } from "./types";

const demo = generateDemoData();
const categories = defaultCategories();
const usd = demo.accounts;
const euro: Account = { ...usd[0], id: "acc_eur", name: "Euro Account", currency: "EUR" };

let seq = 0;
function tx(date: string, amount: number, categoryId: string | null, overrides: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    accountId: DEMO_ACCOUNT_IDS.card,
    date,
    amount,
    payee: "Test",
    memo: "",
    categoryId,
    splits: [],
    status: "cleared",
    transferGroupId: null,
    createdAt: `${date}T12:00:00.000Z`,
    ...overrides,
  };
}

describe("months", () => {
  it("validates, shifts, ranges and formats month keys", () => {
    expect(isMonthKey("2026-11")).toBe(true);
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-1")).toBe(false);
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2025-12", 1)).toBe("2026-01");
    expect(monthRange("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(formatMonth("2026-11")).toBe("November 2026");
  });
});

describe("monthlyActivity", () => {
  it("sums by month and category, with splits, refunds and without transfers or other currencies", () => {
    const activity = monthlyActivity(
      [
        tx("2026-03-02", -5000, "cat_groceries"),
        tx("2026-03-09", 1200, "cat_groceries"), // refund
        tx("2026-03-10", -9000, null, {
          splits: [
            { categoryId: "cat_groceries", amount: -6000, memo: "" },
            { categoryId: "cat_shopping", amount: -3000, memo: "" },
          ],
        }),
        tx("2026-03-11", -40000, null, { transferGroupId: "trf_1" }),
        tx("2026-03-12", -7777, "cat_groceries", { accountId: "acc_eur" }),
        tx("2026-04-01", -100, "cat_groceries"),
      ],
      [...usd, euro],
      "USD",
    );
    expect(activity.get("2026-03")?.get("cat_groceries")).toBe(-5000 + 1200 - 6000);
    expect(activity.get("2026-03")?.get("cat_shopping")).toBe(-3000);
    expect(activity.get("2026-04")?.get("cat_groceries")).toBe(-100);
  });
});

describe("buildBudgetMonth", () => {
  const budgets: Budget[] = [
    { month: "2026-01", categoryId: "cat_groceries", amount: 10000 },
    { month: "2026-02", categoryId: "cat_groceries", amount: 10000 },
    { month: "2026-03", categoryId: "cat_groceries", amount: 10000 },
    { month: "2026-03", categoryId: "cat_dining", amount: 5000 },
  ];
  const activity = monthlyActivity(
    [
      tx("2026-01-05", -8000, "cat_groceries"), // 20.00 left over
      tx("2026-02-05", -15000, "cat_groceries"), // 30.00 over, so -10.00 carries on
      tx("2026-03-05", -4600, "cat_dining"), // 92% of dining
      tx("2026-03-06", -1000, "cat_coffee"), // no budget at all
      tx("2026-03-15", 300000, "cat_salary"),
    ],
    usd,
    "USD",
  );
  const build = (month: string, rollover: string[] = []) =>
    buildBudgetMonth({ month, currency: "USD", categories, budgets, rolloverCategoryIds: new Set(rollover), activity });
  const line = (b: ReturnType<typeof build>, id: string) => b.lines.find((l) => l.category.id === id)!;

  it("carries leftovers and overspending forward for rollover categories", () => {
    expect(line(build("2026-02", ["cat_groceries"]), "cat_groceries")).toMatchObject({ carryIn: 2000, available: 2000 + 10000 - 15000, status: "over" });
    expect(line(build("2026-03", ["cat_groceries"]), "cat_groceries")).toMatchObject({ carryIn: -3000, available: 7000, potentialCarryIn: -3000 });
  });

  it("ignores history for categories without rollover, but still offers a preview", () => {
    expect(line(build("2026-03"), "cat_groceries")).toMatchObject({ carryIn: 0, potentialCarryIn: -3000, available: 10000, status: "ok" });
  });

  it("flags nearly used, over, and unbudgeted spending", () => {
    const march = build("2026-03");
    expect(line(march, "cat_dining")).toMatchObject({ spent: 4600, status: "warning" });
    expect(line(march, "cat_dining").usedRatio).toBeCloseTo(0.92);
    expect(line(march, "cat_coffee")).toMatchObject({ budgeted: 0, spent: 1000, status: "over", usedRatio: null });
    expect(line(march, "cat_rent")).toMatchObject({ status: "none", available: 0 });
  });

  it("totals income and what is left to budget", () => {
    expect(build("2026-03").totals).toMatchObject({ budgeted: 15000, spent: 5600, income: 300000, unassigned: 285000 });
  });

  it("lists only expense categories, and archived ones only when they matter", () => {
    const archived = categories.map((c) => (c.id === "cat_coffee" || c.id === "cat_gifts" ? { ...c, archived: true } : c));
    const march = buildBudgetMonth({ month: "2026-03", currency: "USD", categories: archived, budgets, rolloverCategoryIds: new Set(), activity });
    const ids = march.lines.map((l) => l.category.id);
    expect(ids).toContain("cat_coffee"); // archived but spent this month
    expect(ids).not.toContain("cat_gifts"); // archived and idle
    expect(ids).not.toContain("cat_salary");
  });
});

describe("averageSpending", () => {
  it("averages the previous months and rounds up to whole units", () => {
    const activity = monthlyActivity([tx("2026-02-01", -10001, "cat_shopping")], usd, "USD");
    // 100.01 over three months = 33.34 a month, rounded up to 34.00.
    expect(averageSpending(activity, "cat_shopping", "2026-04", "USD")).toBe(3400);
    expect(averageSpending(activity, "cat_shopping", "2026-02", "USD")).toBe(0);
  });

  it("never suggests a negative budget", () => {
    const activity = monthlyActivity([tx("2026-02-01", 5000, "cat_shopping")], usd, "USD");
    expect(averageSpending(activity, "cat_shopping", "2026-03", "USD")).toBe(0);
  });
});

describe("parseBudgetInput", () => {
  it("treats blank as no budget and refuses negatives and junk", () => {
    expect(parseBudgetInput("", "USD")).toEqual({ ok: true, amount: 0 });
    expect(parseBudgetInput("1,450", "USD")).toEqual({ ok: true, amount: 145000 });
    expect(parseBudgetInput("-5", "USD").ok).toBe(false);
    expect(parseBudgetInput("lots", "USD").ok).toBe(false);
  });
});

describe("budgetCurrency", () => {
  it("uses the currency most accounts share", () => {
    expect(budgetCurrency(usd)).toBe("USD");
    expect(budgetCurrency([euro, { ...euro, id: "e2" }, usd[0]])).toBe("EUR");
    expect(budgetCurrency([])).toBe("USD");
  });
});

describe("demo budgets", () => {
  it("cover every demo month with the same plan", () => {
    const rows = generateDemoBudgets();
    expect(new Set(rows.map((r) => r.month)).size).toBe(18);
    expect(rows).toHaveLength(18 * Object.keys(DEMO_BUDGETS).length);
  });

  it("produce a mix of on-track and over-budget categories", () => {
    const month = buildBudgetMonth({
      month: "2026-10",
      currency: "USD",
      categories,
      budgets: generateDemoBudgets(),
      rolloverCategoryIds: new Set(),
      activity: monthlyActivity(demo.transactions, demo.accounts, "USD"),
    });
    const statuses = new Set(month.lines.filter((l) => l.budgeted > 0).map((l) => l.status));
    expect(statuses.has("ok")).toBe(true);
    expect(statuses.size).toBeGreaterThan(1);
  });
});
