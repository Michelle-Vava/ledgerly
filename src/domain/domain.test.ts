import { describe, expect, it } from "vitest";
import { addDays, compareDates, endOfMonth, eachMonth } from "@/lib/dates";
import { Rng } from "@/lib/random";
import { accountBalance, balancesByAccount, netWorthByCurrency } from "./balances";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import type { Transaction } from "./types";
import { validateTransaction, validateTransferPair, type ValidationContext } from "./validation";

const demo = generateDemoData();
const ctx: ValidationContext = {
  accounts: new Map(demo.accounts.map((a) => [a.id, a])),
  categories: new Map(demo.categories.map((c) => [c.id, c])),
};

function tx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx_test",
    accountId: DEMO_ACCOUNT_IDS.checking,
    date: "2025-07-01",
    amount: -2500,
    payee: "Test Payee",
    memo: "",
    categoryId: "cat_groceries",
    splits: [],
    status: "cleared",
    transferGroupId: null,
    createdAt: "2025-07-01T12:00:00.000Z",
    ...overrides,
  };
}

describe("validateTransaction", () => {
  it("accepts a normal transaction", () => {
    expect(validateTransaction(tx(), ctx)).toEqual([]);
  });

  it("accepts an uncategorized transaction", () => {
    expect(validateTransaction(tx({ categoryId: null }), ctx)).toEqual([]);
  });

  it("rejects unknown accounts, categories and bad dates", () => {
    expect(validateTransaction(tx({ accountId: "acc_nope" }), ctx)).toHaveLength(1);
    expect(validateTransaction(tx({ categoryId: "cat_nope" }), ctx)).toHaveLength(1);
    expect(validateTransaction(tx({ date: "2025-02-30" }), ctx)).toHaveLength(1);
    expect(validateTransaction(tx({ date: "2024-01-01" }), ctx)[0]).toMatch(/before/);
  });

  it("rejects fractional amounts and blank payees", () => {
    expect(validateTransaction(tx({ amount: 12.5 }), ctx)).toHaveLength(1);
    expect(validateTransaction(tx({ payee: "   " }), ctx)).toHaveLength(1);
  });

  it("requires splits to add up exactly", () => {
    const good = tx({
      amount: -10000,
      categoryId: null,
      splits: [
        { categoryId: "cat_groceries", amount: -7000, memo: "" },
        { categoryId: "cat_shopping", amount: -3000, memo: "Light bulbs" },
      ],
    });
    expect(validateTransaction(good, ctx)).toEqual([]);

    const off = { ...good, splits: [good.splits[0], { ...good.splits[1], amount: -2999 }] };
    expect(validateTransaction(off, ctx).join(" ")).toMatch(/add up/);

    const single = { ...good, amount: -7000, splits: [good.splits[0]] };
    expect(validateTransaction(single, ctx).join(" ")).toMatch(/at least two/);

    const both = { ...good, categoryId: "cat_groceries" };
    expect(validateTransaction(both, ctx).join(" ")).toMatch(/splits/);
  });

  it("keeps transfers out of categories", () => {
    expect(validateTransaction(tx({ transferGroupId: "trf_1", categoryId: null }), ctx)).toEqual([]);
    expect(validateTransaction(tx({ transferGroupId: "trf_1" }), ctx).join(" ")).toMatch(/Transfers/);
  });
});

describe("validateTransferPair", () => {
  const out = tx({ id: "a", amount: -5000, categoryId: null, transferGroupId: "trf_1" });
  const into = tx({ id: "b", accountId: DEMO_ACCOUNT_IDS.savings, amount: 5000, categoryId: null, transferGroupId: "trf_1" });

  it("accepts matching sides", () => {
    expect(validateTransferPair(out, into, ctx.accounts)).toEqual([]);
  });

  it("rejects mismatches", () => {
    expect(validateTransferPair(out, { ...into, amount: 4999 }, ctx.accounts)).toHaveLength(1);
    expect(validateTransferPair(out, { ...into, accountId: out.accountId }, ctx.accounts).length).toBeGreaterThan(0);
    expect(validateTransferPair(out, { ...into, date: "2025-07-02" }, ctx.accounts)).toHaveLength(1);
    expect(validateTransferPair(out, { ...into, transferGroupId: "trf_2" }, ctx.accounts)).toHaveLength(1);
  });
});

describe("balances", () => {
  it("agrees between the single-account and all-account versions", () => {
    const all = balancesByAccount(demo.accounts, demo.transactions);
    for (const account of demo.accounts) {
      expect(all.get(account.id)).toBe(accountBalance(account, demo.transactions));
    }
  });

  it("respects the as-of date", () => {
    const checking = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.checking)!;
    expect(accountBalance(checking, demo.transactions, "2025-05-31")).toBe(0);
    expect(accountBalance(checking, [], "2025-06-01")).toBe(checking.openingBalance);

    const asOf = "2026-01-15";
    const manual =
      checking.openingBalance +
      demo.transactions
        .filter((t) => t.accountId === checking.id && compareDates(t.date, asOf) <= 0)
        .reduce((sum, t) => sum + t.amount, 0);
    expect(accountBalance(checking, demo.transactions, asOf)).toBe(manual);
    expect(balancesByAccount(demo.accounts, demo.transactions, asOf).get(checking.id)).toBe(manual);
  });

  it("totals net worth per currency", () => {
    const balances = balancesByAccount(demo.accounts, demo.transactions);
    const total = [...balances.values()].reduce((a, b) => a + b, 0);
    expect(netWorthByCurrency(demo.accounts, balances)).toEqual({ USD: total });
  });
});

describe("demo data", () => {
  it("is identical for the same seed and different for another", () => {
    expect(generateDemoData()).toEqual(generateDemoData());
    expect(generateDemoData({ seed: 1 }).transactions).not.toEqual(demo.transactions);
  });

  it("is a realistic size", () => {
    expect(demo.accounts).toHaveLength(4);
    // Roughly 1.6 transactions a day across four accounts.
    expect(demo.transactions.length).toBeGreaterThan(700);
    expect(demo.transactions.length).toBeLessThan(1200);
  });

  it("only contains valid transactions, in date order, inside the range", () => {
    let previous = "0000-00-00";
    for (const t of demo.transactions) {
      expect(validateTransaction(t, ctx)).toEqual([]);
      expect(compareDates(t.date, previous)).toBeGreaterThanOrEqual(0);
      expect(compareDates(t.date, "2025-06-01")).toBeGreaterThanOrEqual(0);
      expect(compareDates(t.date, "2026-11-30")).toBeLessThanOrEqual(0);
      previous = t.date;
    }
    expect(new Set(demo.transactions.map((t) => t.id)).size).toBe(demo.transactions.length);
  });

  it("pairs every transfer correctly", () => {
    const groups = new Map<string, Transaction[]>();
    for (const t of demo.transactions) {
      if (t.transferGroupId) groups.set(t.transferGroupId, [...(groups.get(t.transferGroupId) ?? []), t]);
    }
    expect(groups.size).toBeGreaterThan(0);
    for (const sides of groups.values()) {
      expect(sides).toHaveLength(2);
      expect(validateTransferPair(sides[0], sides[1], ctx.accounts)).toEqual([]);
    }
  });

  it("never spends cash it does not have", () => {
    const cash = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.cash)!;
    let balance = cash.openingBalance;
    for (const t of demo.transactions) {
      if (t.accountId !== cash.id) continue;
      balance += t.amount;
      expect(balance).toBeGreaterThanOrEqual(0);
    }
  });

  it("pays interest on savings every month", () => {
    const interest = demo.transactions.filter((t) => t.categoryId === "cat_interest");
    const months = eachMonth("2025-06-01", "2026-11-30");
    expect(interest.map((t) => t.date)).toEqual(months.map((m) => endOfMonth(`${m}-01`)));
  });

  it("only marks the last few days as pending", () => {
    for (const t of demo.transactions) {
      const recent = compareDates(t.date, addDays("2026-11-30", -3)) > 0;
      expect(t.status).toBe(recent ? "pending" : "cleared");
    }
  });

  it("handles short and odd ranges", () => {
    const oneDay = generateDemoData({ start: "2026-02-28", end: "2026-02-28" });
    expect(oneDay.transactions.every((t) => t.date === "2026-02-28")).toBe(true);
    expect(() => generateDemoData({ start: "2026-03-01", end: "2026-02-01" })).toThrow(RangeError);
    expect(() => generateDemoData({ start: "2026-02-30" })).toThrow(RangeError);
  });
});

describe("Rng", () => {
  it("repeats for the same seed and stays in range", () => {
    const a = new Rng(99);
    const b = new Rng(99);
    for (let i = 0; i < 1000; i++) {
      const n = a.int(-3, 3);
      expect(n).toBe(b.int(-3, 3));
      expect(n).toBeGreaterThanOrEqual(-3);
      expect(n).toBeLessThanOrEqual(3);
    }
    expect(() => a.int(5, 1)).toThrow(RangeError);
    expect(() => a.pick([])).toThrow(RangeError);
  });
});
