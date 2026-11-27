import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  DEFAULT_FILTER,
  TRANSFERS,
  UNCATEGORIZED,
  applyFilter,
  isFiltered,
  parseFilter,
  toQueryString,
  totalsByCurrency,
  type TransactionFilter,
} from "./transaction-filter";
import type { Transaction } from "./types";

const demo = generateDemoData();
const accounts = new Map(demo.accounts.map((a) => [a.id, a]));
const filter = (overrides: Partial<TransactionFilter>): TransactionFilter => ({ ...DEFAULT_FILTER, ...overrides });

describe("parseFilter", () => {
  it("returns defaults for an empty query", () => {
    expect(parseFilter({})).toEqual(DEFAULT_FILTER);
    expect(isFiltered(parseFilter({}))).toBe(false);
  });

  it("reads every field", () => {
    expect(
      parseFilter({
        q: "  rent ",
        account: "acc_checking",
        category: "cat_rent",
        status: "cleared",
        from: "2026-01-01",
        to: "2026-03-31",
        sort: "amount",
        dir: "asc",
      }),
    ).toEqual({
      search: "rent",
      accountId: "acc_checking",
      category: "cat_rent",
      status: "cleared",
      from: "2026-01-01",
      to: "2026-03-31",
      sort: "amount",
      direction: "asc",
    });
  });

  it("drops invalid values instead of failing", () => {
    const f = parseFilter({ status: "lost", from: "2026-02-30", to: "yesterday", sort: "colour", dir: "sideways" });
    expect(f).toEqual(DEFAULT_FILTER);
  });

  it("uses the first of repeated parameters", () => {
    expect(parseFilter({ q: ["a", "b"] }).search).toBe("a");
  });

  it("swaps a reversed date range", () => {
    const f = parseFilter({ from: "2026-05-01", to: "2026-01-01" });
    expect([f.from, f.to]).toEqual(["2026-01-01", "2026-05-01"]);
  });

  it("round-trips through the query string", () => {
    const f = filter({ search: "coffee & cake", category: TRANSFERS, from: "2026-01-01", sort: "payee", direction: "asc" });
    const params = Object.fromEntries(new URLSearchParams(toQueryString(f).slice(1)));
    expect(parseFilter(params)).toEqual(f);
    expect(toQueryString(DEFAULT_FILTER)).toBe("");
    expect(toQueryString(DEFAULT_FILTER, { page: 2 })).toBe("?page=2");
  });
});

describe("applyFilter", () => {
  it("returns everything, newest first, by default", () => {
    const result = applyFilter(demo.transactions, DEFAULT_FILTER, accounts);
    expect(result).toHaveLength(demo.transactions.length);
    expect(result[0].date >= result[result.length - 1].date).toBe(true);
  });

  it("does not modify its input", () => {
    const copy = [...demo.transactions];
    applyFilter(demo.transactions, filter({ sort: "amount" }), accounts);
    expect(demo.transactions).toEqual(copy);
  });

  it("filters by account, status and date range", () => {
    const result = applyFilter(
      demo.transactions,
      filter({ accountId: DEMO_ACCOUNT_IDS.card, status: "cleared", from: "2026-03-01", to: "2026-03-31" }),
      accounts,
    );
    expect(result.length).toBeGreaterThan(0);
    for (const t of result) {
      expect(t.accountId).toBe(DEMO_ACCOUNT_IDS.card);
      expect(t.status).toBe("cleared");
      expect(t.date >= "2026-03-01" && t.date <= "2026-03-31").toBe(true);
    }
  });

  it("searches payee and memo without caring about case", () => {
    const result = applyFilter(demo.transactions, filter({ search: "MAPLE court" }), accounts);
    expect(result.length).toBe(18); // one rent payment a month for 18 months
    expect(applyFilter(demo.transactions, filter({ search: "direct dep" }), accounts).length).toBeGreaterThan(30);
  });

  it("finds an exact amount, whichever sign it has", () => {
    const result = applyFilter(demo.transactions, filter({ search: "1,450.00" }), accounts);
    expect(result).toHaveLength(18);
    expect(result.every((t) => t.amount === -145000)).toBe(true);
    expect(applyFilter(demo.transactions, filter({ search: "2180" }), accounts).every((t) => t.amount === 218000)).toBe(true);
  });

  it("filters by category, including splits, transfers and uncategorized", () => {
    const split: Transaction = {
      ...demo.transactions[0],
      id: "tx_split",
      categoryId: null,
      transferGroupId: null,
      splits: [
        { categoryId: "cat_gifts", amount: -1000, memo: "birthday card" },
        { categoryId: "cat_groceries", amount: -500, memo: "" },
      ],
      amount: -1500,
    };
    const blank: Transaction = { ...demo.transactions[0], id: "tx_blank", categoryId: null, transferGroupId: null };
    const all = [...demo.transactions, split, blank];

    expect(applyFilter(all, filter({ category: "cat_gifts" }), accounts).map((t) => t.id)).toEqual(["tx_split"]);
    expect(applyFilter(all, filter({ category: UNCATEGORIZED }), accounts).map((t) => t.id)).toEqual(["tx_blank"]);
    expect(applyFilter(all, filter({ search: "birthday" }), accounts).map((t) => t.id)).toEqual(["tx_split"]);

    const transfers = applyFilter(all, filter({ category: TRANSFERS }), accounts);
    expect(transfers.length).toBeGreaterThan(0);
    expect(transfers.every((t) => t.transferGroupId !== null)).toBe(true);
  });

  it("sorts by amount and payee, breaking ties by date", () => {
    const byAmount = applyFilter(demo.transactions, filter({ sort: "amount", direction: "asc" }), accounts);
    for (let i = 1; i < byAmount.length; i++) expect(byAmount[i].amount).toBeGreaterThanOrEqual(byAmount[i - 1].amount);

    const byPayee = applyFilter(demo.transactions, filter({ sort: "payee", direction: "asc" }), accounts);
    for (let i = 1; i < byPayee.length; i++) {
      const cmp = byPayee[i - 1].payee.localeCompare(byPayee[i].payee, "en", { sensitivity: "base" });
      expect(cmp).toBeLessThanOrEqual(0);
      if (cmp === 0) expect(byPayee[i - 1].date <= byPayee[i].date).toBe(true);
    }
  });
});

describe("totalsByCurrency", () => {
  it("counts transfers but leaves them out of inflow and outflow", () => {
    const [t] = totalsByCurrency(demo.transactions, accounts);
    const nonTransfers = demo.transactions.filter((x) => x.transferGroupId === null);
    expect(t.currency).toBe("USD");
    expect(t.count).toBe(demo.transactions.length);
    expect(t.inflow).toBe(nonTransfers.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0));
    expect(t.outflow).toBe(nonTransfers.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0));
    expect(totalsByCurrency([], accounts)).toEqual([]);
  });
});
