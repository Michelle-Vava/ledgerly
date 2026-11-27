import { describe, expect, it } from "vitest";
import { balancesByAccount } from "./balances";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  OTHER_ID,
  UNCATEGORIZED_ID,
  monthlyFlows,
  netWorthByMonth,
  previousPeriod,
  relativeChange,
  resolveRange,
  spendingByCategory,
  summarize,
  topPayees,
} from "./reports";
import type { Account, Transaction } from "./types";

const demo = generateDemoData();
const euro: Account = { ...demo.accounts[0], id: "acc_eur", name: "Euro", currency: "EUR" };
const accounts = [...demo.accounts, euro];

let n = 0;
const tx = (date: string, amount: number, categoryId: string | null, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${++n}`,
  accountId: DEMO_ACCOUNT_IDS.checking,
  date,
  amount,
  payee: "Test",
  memo: "",
  categoryId,
  splits: [],
  status: "cleared",
  transferGroupId: null,
  createdAt: `${date}T12:00:00.000Z`,
  ...extra,
});

describe("ranges", () => {
  it("resolves presets to month lists", () => {
    expect(resolveRange("3m", "2026-11", null)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(resolveRange("12m", "2026-11", null)).toHaveLength(12);
    expect(resolveRange("ytd", "2026-11", null)).toHaveLength(11);
    expect(resolveRange("ytd", "2026-01", null)).toEqual(["2026-01"]);
    expect(resolveRange("all", "2026-11", "2025-06")).toHaveLength(18);
    expect(resolveRange("all", "2026-11", null)).toEqual(["2026-11"]);
  });

  it("finds the previous period of the same length", () => {
    expect(previousPeriod(["2026-09", "2026-10", "2026-11"])).toEqual(["2026-06", "2026-07", "2026-08"]);
    expect(previousPeriod(["2026-01"])).toEqual(["2025-12"]);
    expect(previousPeriod([])).toEqual([]);
  });
});

describe("monthlyFlows", () => {
  it("separates income from spending the way people think about it", () => {
    const flows = monthlyFlows(
      [
        tx("2026-11-06", 200000, "cat_salary"),
        tx("2026-11-07", -50000, "cat_groceries"),
        tx("2026-11-08", 10000, "cat_groceries"), // a refund lowers spending, it isn't income
        tx("2026-11-09", 5000, null), // uncategorized money in
        tx("2026-11-10", -3000, null), // uncategorized money out
        tx("2026-11-11", -40000, null, { transferGroupId: "trf_x" }), // transfers don't count
        tx("2026-11-12", -99999, "cat_groceries", { accountId: "acc_eur" }), // other currency
        tx("2026-11-13", 0, null, {
          amount: -2000,
          splits: [
            { categoryId: "cat_dining", amount: -3000, memo: "" },
            { categoryId: "cat_other_income", amount: 1000, memo: "" },
          ],
        }),
        tx("2026-12-01", -77777, "cat_rent"), // outside the months asked for
      ],
      accounts,
      demo.categories,
      "USD",
      ["2026-10", "2026-11"],
    );
    expect(flows).toEqual([
      { month: "2026-10", income: 0, spending: 0, net: 0 },
      { month: "2026-11", income: 200000 + 5000 + 1000, spending: 50000 - 10000 + 3000 + 3000, net: 206000 - 46000 },
    ]);
  });

  it("summarizes a period with its savings rate", () => {
    const s = summarize([
      { month: "a", income: 100000, spending: 75000, net: 25000 },
      { month: "b", income: 100000, spending: 125000, net: -25000 },
    ]);
    expect(s).toEqual({ income: 200000, spending: 200000, net: 0, savingsRate: 0 });
    expect(summarize([]).savingsRate).toBeNull();
  });

  it("agrees with the demo ledger's cash flow", () => {
    const months = resolveRange("all", "2026-11", "2025-06");
    const flows = monthlyFlows(demo.transactions, demo.accounts, demo.categories, "USD", months);
    const total = summarize(flows);
    const nonTransfers = demo.transactions.filter((t) => t.transferGroupId === null);
    // Every demo transaction is categorized, so net flow equals the sum of non-transfer amounts.
    expect(total.net).toBe(nonTransfers.reduce((s, t) => s + t.amount, 0));
  });
});

describe("spendingByCategory", () => {
  const months = resolveRange("12m", "2026-11", null);

  it("ranks categories, folds the tail into Other, and shares add up to 100%", () => {
    const rows = spendingByCategory(demo.transactions, demo.accounts, demo.categories, "USD", months, 5);
    expect(rows).toHaveLength(5);
    expect(rows[0].name).toBe("Rent");
    expect(rows[4].id).toBe(OTHER_ID);
    expect(rows[4].name).toMatch(/^Other \(\d+ categories\)$/);
    for (let i = 1; i < 4; i++) expect(rows[i - 1].amount).toBeGreaterThanOrEqual(rows[i].amount);
    expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1, 10);
  });

  it("counts uncategorized spending and skips income and transfers", () => {
    const rows = spendingByCategory(
      [tx("2026-11-01", -1000, null), tx("2026-11-02", 500000, "cat_salary"), tx("2026-11-03", -9000, null, { transferGroupId: "t" })],
      demo.accounts,
      demo.categories,
      "USD",
      ["2026-11"],
    );
    expect(rows).toEqual([{ id: UNCATEGORIZED_ID, name: "Uncategorized", amount: 1000, share: 1 }]);
  });
});

describe("netWorthByMonth", () => {
  it("matches account balances at each month end, and today for the current month", () => {
    const points = netWorthByMonth(demo.transactions, accounts, "USD", ["2026-10", "2026-11"], "2026-11-26");
    expect(points.map((p) => p.date)).toEqual(["2026-10-31", "2026-11-26"]);
    const sum = (asOf: string) => [...balancesByAccount(demo.accounts, demo.transactions, asOf).values()].reduce((s, v) => s + v, 0);
    expect(points[0].value).toBe(sum("2026-10-31"));
    expect(points[1].value).toBe(sum("2026-11-26"));
  });
});

describe("topPayees and relativeChange", () => {
  it("puts rent first and leaves out paychecks", () => {
    const payees = topPayees(demo.transactions, demo.accounts, demo.categories, "USD", resolveRange("12m", "2026-11", null));
    expect(payees[0]).toMatchObject({ payee: "Maple Court Apartments", amount: 1_450_00 * 12, count: 12 });
    expect(payees.some((p) => p.payee.includes("Payroll"))).toBe(false);
    expect(payees.length).toBeLessThanOrEqual(10);
  });

  it("measures change against the earlier value", () => {
    expect(relativeChange(100, 150)).toBe(0.5);
    expect(relativeChange(-100, -50)).toBe(0.5);
    expect(relativeChange(0, 50)).toBeNull();
  });
});
