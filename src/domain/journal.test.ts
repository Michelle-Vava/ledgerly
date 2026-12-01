import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  LEDGER,
  changesOf,
  compareBalances,
  describeChange,
  expectedBalances,
  isBalanced,
  openingPostings,
  postingsFor,
  sameApartFromStatus,
  sourceKey,
} from "./journal";
import type { Transaction } from "./types";

const demo = generateDemoData({ start: "2026-01-01", end: "2026-03-31" });
const usd = () => "USD" as const;
const names = { accounts: new Map(demo.accounts.map((a) => [a.id, a])), categories: new Map(demo.categories.map((c) => [c.id, c])) };

const tx = (o: Partial<Transaction> = {}): Transaction => ({
  id: "tx_1",
  accountId: DEMO_ACCOUNT_IDS.checking,
  date: "2026-02-01",
  amount: -4250,
  payee: "Corner Pantry",
  memo: "",
  categoryId: "cat_groceries",
  splits: [],
  status: "cleared",
  transferGroupId: null,
  createdAt: "2026-02-01T00:00:00.000Z",
  ...o,
});

describe("postings", () => {
  it("move an expense from the account into its category", () => {
    expect(postingsFor([tx()], usd)).toEqual([
      { ledgerAccount: LEDGER.account(DEMO_ACCOUNT_IDS.checking), amount: -4250, currency: "USD" },
      { ledgerAccount: LEDGER.category("cat_groceries"), amount: 4250, currency: "USD" },
    ]);
  });

  it("post each split line to its own category", () => {
    const split = tx({ amount: -10000, categoryId: null, splits: [
      { categoryId: "cat_groceries", amount: -7000, memo: "" },
      { categoryId: "cat_shopping", amount: -3500, memo: "" },
      { categoryId: "cat_shopping", amount: 500, memo: "coupon" },
    ] });
    const postings = postingsFor([split], usd);
    expect(postings).toHaveLength(4);
    expect(isBalanced(postings)).toBe(true);
  });

  it("park uncategorized money in suspense, and move transfers between accounts only", () => {
    expect(postingsFor([tx({ categoryId: null })], usd)[1].ledgerAccount).toBe(LEDGER.uncategorized);
    const out = tx({ id: "a", amount: -25000, categoryId: null, transferGroupId: "trf_1" });
    const into = tx({ id: "b", accountId: DEMO_ACCOUNT_IDS.savings, amount: 25000, categoryId: null, transferGroupId: "trf_1" });
    expect(postingsFor([out, into], usd).map((p) => p.ledgerAccount)).toEqual([LEDGER.account(out.accountId), LEDGER.account(into.accountId)]);
    expect(sourceKey(out)).toBe("trf_1");
  });

  it("balance opening balances against equity, and detect imbalance", () => {
    expect(isBalanced(openingPostings(demo.accounts[0]))).toBe(true);
    expect(isBalanced([{ ledgerAccount: "x", amount: 1, currency: "USD" }])).toBe(false);
    // Separate currencies must each balance on their own.
    expect(isBalanced([{ ledgerAccount: "x", amount: 1, currency: "USD" }, { ledgerAccount: "y", amount: -1, currency: "EUR" }])).toBe(false);
  });

  it("always balance for every demo transaction", () => {
    const groups = new Map<string, Transaction[]>();
    for (const t of demo.transactions) groups.set(sourceKey(t), [...(groups.get(sourceKey(t)) ?? []), t]);
    for (const rows of groups.values()) expect(isBalanced(postingsFor(rows, usd))).toBe(true);
  });
});

describe("expected balances", () => {
  it("agree with account balances and sum to zero", () => {
    const balances = expectedBalances(demo.accounts, demo.transactions);
    const checking = demo.accounts.find((a) => a.id === DEMO_ACCOUNT_IDS.checking)!;
    const fromRows = checking.openingBalance + demo.transactions.filter((t) => t.accountId === checking.id).reduce((s, t) => s + t.amount, 0);
    expect(balances.get(`${LEDGER.account(checking.id)}|USD`)).toBe(fromRows);
    expect([...balances.values()].reduce((s, v) => s + v, 0)).toBe(0);
  });

  it("report differences readably", () => {
    expect(compareBalances(new Map([["account:a|USD", 100]]), new Map([["account:a|USD", 100]]))).toEqual([]);
    expect(compareBalances(new Map([["account:a|USD", 100]]), new Map())[0]).toMatch(/account:a should be \$1\.00 but the journal says \$0\.00/);
  });
});

describe("describing changes", () => {
  const before = tx();
  const after = tx({ amount: -4500, categoryId: "cat_dining", memo: "with friends" });

  it("pairs reversals with new entries per source", () => {
    const changes = changesOf([
      { sourceId: "tx_1", kind: "reversal", rows: [before] },
      { sourceId: "tx_1", kind: "post", rows: [after] },
      { sourceId: "tx_2", kind: "post", rows: [tx({ id: "tx_2" })] },
      { sourceId: "tx_3", kind: "reversal", rows: [tx({ id: "tx_3" })] },
      { sourceId: "opening:acc", kind: "post", rows: [] },
    ]);
    expect(changes.map((c) => [c.sourceId, c.kind])).toEqual([
      ["tx_1", "edited"],
      ["tx_2", "created"],
      ["tx_3", "deleted"],
    ]);
  });

  it("says what changed in plain words", () => {
    expect(describeChange({ kind: "created", sourceId: "tx_1", before: [], after: [before] }, names)).toBe("Added Corner Pantry -$42.50");
    expect(describeChange({ kind: "edited", sourceId: "tx_1", before: [before], after: [after] }, names)).toBe(
      "Changed Corner Pantry -$42.50: amount -$42.50 → -$45.00; category Groceries → Dining out; memo",
    );
    const out = tx({ id: "a", amount: -25000, categoryId: null, transferGroupId: "trf_1" });
    const into = tx({ id: "b", accountId: DEMO_ACCOUNT_IDS.savings, amount: 25000, categoryId: null, transferGroupId: "trf_1" });
    expect(describeChange({ kind: "deleted", sourceId: "trf_1", before: [into, out], after: [] }, names)).toBe(
      "Deleted transfer of $250.00 from Everyday Checking to Rainy Day Savings",
    );
  });

  it("ignores status when comparing snapshots", () => {
    expect(sameApartFromStatus([before], [{ ...before, status: "reconciled" }])).toBe(true);
    expect(sameApartFromStatus([before], [after])).toBe(false);
  });
});
