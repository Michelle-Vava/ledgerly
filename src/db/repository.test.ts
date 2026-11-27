import { beforeEach, describe, expect, it } from "vitest";
import { compareDates } from "@/lib/dates";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "@/domain/demo-data";
import type { Transaction } from "@/domain/types";
import { openDatabase, type Db } from "./client";
import {
  LedgerValidationError,
  getTransaction,
  getTransactionGroup,
  replaceTransactions,
  insertTransactions,
  listAccounts,
  listCategories,
  listTransactions,
  replaceLedger,
} from "./repository";
import { accounts } from "./schema";
import { eq } from "drizzle-orm";

const demo = generateDemoData();
let db: Db;

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, demo);
});

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: "tx_new",
    accountId: DEMO_ACCOUNT_IDS.checking,
    date: "2026-11-30",
    amount: -10000,
    payee: "Hearth & Home Goods",
    memo: "",
    categoryId: null,
    splits: [],
    status: "pending",
    transferGroupId: null,
    createdAt: "2026-11-30T15:00:00.000Z",
    ...overrides,
  };
}

describe("round trip", () => {
  it("returns exactly what was stored", () => {
    expect(listAccounts(db)).toEqual(demo.accounts);
    const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
    expect([...listCategories(db)].sort(byId)).toEqual([...demo.categories].sort(byId));
    expect(listTransactions(db)).toEqual(demo.transactions);
  });

  it("keeps splits and their order", () => {
    const split = tx({
      splits: [
        { categoryId: "cat_shopping", amount: -6000, memo: "Lamp" },
        { categoryId: "cat_groceries", amount: -2500, memo: "" },
        { categoryId: "cat_gifts", amount: -1500, memo: "Card" },
      ],
    });
    insertTransactions(db, [split]);
    expect(getTransaction(db, "tx_new")).toEqual(split);
  });

  it("returns null for a missing transaction", () => {
    expect(getTransaction(db, "tx_missing")).toBeNull();
  });
});

describe("queries", () => {
  it("filters by account and date range", () => {
    const from = "2026-01-01";
    const to = "2026-03-31";
    const expected = demo.transactions.filter(
      (t) =>
        t.accountId === DEMO_ACCOUNT_IDS.card &&
        compareDates(t.date, from) >= 0 &&
        compareDates(t.date, to) <= 0,
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(listTransactions(db, { accountId: DEMO_ACCOUNT_IDS.card, from, to })).toEqual(expected);
  });
});

describe("integrity", () => {
  it("rejects invalid rows and stores nothing from the batch", () => {
    const before = listTransactions(db).length;
    const good = tx({ id: "tx_good", categoryId: "cat_shopping" });
    const bad = tx({
      id: "tx_bad",
      splits: [
        { categoryId: "cat_shopping", amount: -6000, memo: "" },
        { categoryId: "cat_gifts", amount: -3000, memo: "" },
      ],
    });
    expect(() => insertTransactions(db, [good, bad])).toThrow(LedgerValidationError);
    expect(listTransactions(db)).toHaveLength(before);
  });

  it("rejects a transfer with only one side", () => {
    const half = tx({ id: "tx_half", transferGroupId: "trf_new" });
    expect(() => insertTransactions(db, [half])).toThrow(/exactly two/);
  });

  it("will not delete an account that still has transactions", () => {
    let error: unknown;
    try {
      db.delete(accounts).where(eq(accounts.id, DEMO_ACCOUNT_IDS.checking)).run();
    } catch (e) {
      error = e;
    }
    // Drizzle wraps driver errors; SQLite's own message is on `cause`.
    const messages = [error, (error as { cause?: unknown } | undefined)?.cause].map(String).join(" ");
    expect(messages).toMatch(/FOREIGN KEY constraint failed/);
    expect(listAccounts(db)).toHaveLength(demo.accounts.length);
  });

  it("edits a transaction in place, keeping its id", () => {
    const rent = listTransactions(db).find((t) => t.categoryId === "cat_rent")!;
    const edited = { ...rent, amount: -150000, memo: "New lease" };
    replaceTransactions(db, [rent.id], [edited]);
    expect(getTransaction(db, rent.id)).toEqual(edited);
  });

  it("deletes both sides of a transfer together, and refuses to orphan one", () => {
    const [first] = listTransactions(db).filter((t) => t.transferGroupId !== null);
    const group = getTransactionGroup(db, first.id);
    expect(group).toHaveLength(2);

    expect(() => replaceTransactions(db, [first.id], [])).toThrow(/Both sides/);
    expect(getTransactionGroup(db, first.id)).toHaveLength(2);

    replaceTransactions(db, group.map((t) => t.id), []);
    expect(getTransactionGroup(db, first.id)).toEqual([]);
  });

  it("rolls back the delete when the replacement is invalid", () => {
    const rent = listTransactions(db).find((t) => t.categoryId === "cat_rent")!;
    expect(() => replaceTransactions(db, [rent.id], [{ ...rent, categoryId: "cat_missing" }])).toThrow(LedgerValidationError);
    expect(getTransaction(db, rent.id)).toEqual(rent);
  });

  it("locks reconciled transactions and reports missing ones", () => {
    const rent = listTransactions(db).find((t) => t.categoryId === "cat_rent")!;
    replaceTransactions(db, [rent.id], [{ ...rent, status: "reconciled" }]);
    expect(() => replaceTransactions(db, [rent.id], [])).toThrow(/locked/);
    expect(() => replaceTransactions(db, ["tx_missing"], [])).toThrow(/not found/);
  });

  it("replaces the whole ledger atomically", () => {
    const other = generateDemoData({ seed: 2, start: "2026-01-01", end: "2026-01-31" });
    replaceLedger(db, other);
    expect(listTransactions(db)).toEqual(other.transactions);
  });
});
