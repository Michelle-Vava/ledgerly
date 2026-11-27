import { describe, expect, it } from "vitest";
import { accountBalance } from "./balances";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import { buildRegister, categoryLabel, paginate } from "./register";
import type { Transaction } from "./types";

const demo = generateDemoData();
const categories = new Map(demo.categories.map((c) => [c.id, c]));

describe("buildRegister", () => {
  for (const account of demo.accounts) {
    it(`matches the plain balance for ${account.name}`, () => {
      const { rows, totals } = buildRegister(account, demo.transactions, categories);
      expect(totals.balance).toBe(accountBalance(account, demo.transactions));
      expect(rows[0]?.runningBalance ?? account.openingBalance).toBe(totals.balance);
      expect(rows.every((r) => r.transaction.accountId === account.id)).toBe(true);
    });
  }

  it("lists newest first, and each running balance follows from the one before", () => {
    const account = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.checking)!;
    const { rows } = buildRegister(account, demo.transactions, categories);
    for (let i = 0; i < rows.length - 1; i++) {
      const newer = rows[i];
      const older = rows[i + 1];
      expect(newer.transaction.date >= older.transaction.date).toBe(true);
      expect(newer.runningBalance).toBe(older.runningBalance + newer.transaction.amount);
    }
    const oldest = rows[rows.length - 1];
    expect(oldest.runningBalance).toBe(account.openingBalance + oldest.transaction.amount);
  });

  it("separates cleared from pending", () => {
    const account = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.card)!;
    const { totals } = buildRegister(account, demo.transactions, categories);
    const pending = demo.transactions.filter((t) => t.accountId === account.id && t.status === "pending");
    expect(totals.pendingCount).toBe(pending.length);
    expect(totals.clearedBalance).toBe(totals.balance - pending.reduce((s, t) => s + t.amount, 0));
  });

  it("handles an account with no transactions", () => {
    const account = { ...demo.accounts[0], id: "acc_empty" };
    const { rows, totals } = buildRegister(account, demo.transactions, categories);
    expect(rows).toEqual([]);
    expect(totals).toEqual({ balance: account.openingBalance, clearedBalance: account.openingBalance, pendingCount: 0 });
  });
});

describe("categoryLabel", () => {
  const base: Transaction = demo.transactions.find((t) => t.categoryId === "cat_rent")!;

  it("names the category, transfers, splits and blanks", () => {
    expect(categoryLabel(base, categories)).toBe("Rent");
    expect(categoryLabel({ ...base, categoryId: null, transferGroupId: "trf_1" }, categories)).toBe("Transfer");
    expect(categoryLabel({ ...base, categoryId: null }, categories)).toBe("Uncategorized");
    expect(categoryLabel({ ...base, categoryId: "cat_gone" }, categories)).toBe("Unknown category");
    expect(
      categoryLabel(
        {
          ...base,
          categoryId: null,
          splits: [
            { categoryId: "cat_rent", amount: -100, memo: "" },
            { categoryId: "cat_utilities", amount: -50, memo: "" },
          ],
        },
        categories,
      ),
    ).toBe("Split (2)");
  });
});

describe("paginate", () => {
  const items = Array.from({ length: 120 }, (_, i) => i);

  it("slices 1-based pages", () => {
    expect(paginate(items, 1, 50)).toMatchObject({ page: 1, pageCount: 3, total: 120 });
    expect(paginate(items, 3, 50).items).toEqual(items.slice(100));
  });

  it("clamps bad page numbers instead of failing", () => {
    expect(paginate(items, 0, 50).page).toBe(1);
    expect(paginate(items, 99, 50).page).toBe(3);
    expect(paginate(items, 1.5, 50).page).toBe(1);
    expect(paginate([], 4, 50)).toEqual({ items: [], page: 1, pageCount: 1, total: 0 });
  });
});
