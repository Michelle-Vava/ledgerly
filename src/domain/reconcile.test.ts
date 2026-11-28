import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  adjustmentTransaction,
  candidates,
  describeDifference,
  readStatement,
  reconciledBalance,
  statementBalanceForDisplay,
  summarize,
  type Reconciliation,
} from "./reconcile";
import { validateTransaction } from "./validation";

const demo = generateDemoData({ start: "2026-01-01", end: "2026-03-31" });
const checking = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.checking)!;
const card = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.card)!;
const own = demo.transactions.filter((t) => t.accountId === checking.id);

describe("balances", () => {
  it("counts only reconciled transactions on top of the opening balance", () => {
    expect(reconciledBalance(checking, demo.transactions)).toBe(checking.openingBalance);
    const first = own[0];
    const marked = demo.transactions.map((t) => (t.id === first.id ? { ...t, status: "reconciled" as const } : t));
    expect(reconciledBalance(checking, marked)).toBe(checking.openingBalance + first.amount);
  });

  it("summarizes ticked transactions against the statement", () => {
    const january = own.filter((t) => t.date <= "2026-01-31");
    const expected = checking.openingBalance + january.reduce((s, t) => s + t.amount, 0);
    const all = summarize(checking, demo.transactions, new Set(january.map((t) => t.id)), expected);
    expect(all).toMatchObject({ cleared: expected, difference: 0, selectedCount: january.length });

    const missingOne = summarize(checking, demo.transactions, new Set(january.slice(1).map((t) => t.id)), expected);
    expect(missingOne.difference).toBe(january[0].amount);
  });

  it("ignores ticks on other accounts and on already reconciled rows", () => {
    const cardTx = demo.transactions.find((t) => t.accountId === card.id)!;
    expect(summarize(checking, demo.transactions, new Set([cardTx.id]), 0).selectedCount).toBe(0);
  });
});

describe("candidates", () => {
  it("lists unreconciled rows up to the statement date, oldest first", () => {
    const list = candidates(demo.transactions, checking.id, "2026-01-31");
    expect(list.every((t) => t.accountId === checking.id && t.date <= "2026-01-31")).toBe(true);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].date <= list[i].date).toBe(true);
    expect(candidates(demo.transactions, checking.id, "2026-01-31", true).length).toBe(own.length);
    const reconciled = demo.transactions.map((t) => (t.id === list[0].id ? { ...t, status: "reconciled" as const } : t));
    expect(candidates(reconciled, checking.id, "2026-01-31")).toHaveLength(list.length - 1);
  });
});

describe("readStatement", () => {
  const last: Reconciliation = {
    id: "r1",
    accountId: checking.id,
    statementDate: "2026-01-31",
    statementBalance: 0,
    status: "completed",
    adjustmentTransactionId: null,
    createdAt: "",
    completedAt: "",
  };

  it("reads a statement, treating card balances as amounts owed", () => {
    expect(readStatement({ date: "2026-02-28", balance: "1,234.56" }, checking, last)).toEqual({ ok: true, statementDate: "2026-02-28", statementBalance: 123456 });
    expect(readStatement({ date: "2026-02-28", balance: "321.00" }, card, null)).toEqual({ ok: true, statementDate: "2026-02-28", statementBalance: -32100 });
    expect(statementBalanceForDisplay(card, -32100)).toBe(32100);
    expect(statementBalanceForDisplay(checking, 500)).toBe(500);
  });

  it("refuses statements before the last one or the opening date, and bad balances", () => {
    const early = readStatement({ date: "2026-01-15", balance: "1" }, checking, last);
    expect(!early.ok && early.errors.date).toMatch(/2026-01-31/);
    const beforeOpening = readStatement({ date: "2025-12-31", balance: "1" }, checking, null);
    expect(!beforeOpening.ok && beforeOpening.errors.date).toMatch(/opened/);
    const blank = readStatement({ date: "2026-02-28", balance: "" }, checking, null);
    expect(!blank.ok && blank.errors.balance).toBeTruthy();
  });
});

describe("adjustments", () => {
  it("builds a valid uncategorized transaction for the gap", () => {
    const adj = adjustmentTransaction(checking, "2026-01-31", -1234, { id: "tx_adj", now: "2026-02-01T00:00:00.000Z" });
    expect(adj).toMatchObject({ amount: -1234, date: "2026-01-31", payee: "Reconciliation adjustment", categoryId: null, status: "cleared" });
    const ctx = { accounts: new Map(demo.accounts.map((a) => [a.id, a])), categories: new Map(demo.categories.map((c) => [c.id, c])) };
    expect(validateTransaction(adj, ctx)).toEqual([]);
  });

  it("explains the difference in words", () => {
    expect(describeDifference(0, "USD")).toBe("Balanced");
    expect(describeDifference(1050, "USD")).toMatch(/10\.50 higher/);
    expect(describeDifference(-1050, "USD")).toMatch(/10\.50 lower/);
  });
});
