import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import { CSV_HEADER, safeTextCell, transactionsToCsv } from "./export";
import type { Transaction } from "./types";

const demo = generateDemoData({ start: "2026-11-01", end: "2026-11-30" });

describe("safeTextCell", () => {
  it("neutralises spreadsheet formulas in text", () => {
    expect(safeTextCell("=HYPERLINK(\"http://evil\")")).toBe("'=HYPERLINK(\"http://evil\")");
    expect(safeTextCell("+1 234")).toBe("'+1 234");
    expect(safeTextCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(safeTextCell("-cmd")).toBe("'-cmd");
    expect(safeTextCell("Corner Pantry")).toBe("Corner Pantry");
  });
});

describe("transactionsToCsv", () => {
  it("writes one row per transaction with exact amounts", () => {
    const rows = parseCsv(transactionsToCsv(demo.transactions, demo.accounts, demo.categories));
    expect(rows[0]).toEqual(CSV_HEADER);
    expect(rows).toHaveLength(demo.transactions.length + 1);
    const rent = rows.find((r) => r[2] === "Maple Court Apartments")!;
    expect(rent).toEqual(expect.arrayContaining(["2026-11-01", "Everyday Checking", "Rent", "-1450.00", "USD", "Expense"]));
    expect(rows.filter((r) => r[8] === "Transfer").every((r) => r[3] === "Transfer")).toBe(true);
  });

  it("writes split lines as separate rows sharing the transaction id", () => {
    const split: Transaction = {
      ...demo.transactions[0],
      id: "tx_split",
      accountId: DEMO_ACCOUNT_IDS.card,
      amount: -10000,
      categoryId: null,
      transferGroupId: null,
      memo: "Big shop",
      splits: [
        { categoryId: "cat_groceries", amount: -7000, memo: "" },
        { categoryId: "cat_shopping", amount: -3000, memo: "Lamp" },
      ],
    };
    const rows = parseCsv(transactionsToCsv([split], demo.accounts, demo.categories)).slice(1);
    expect(rows.map((r) => [r[3], r[4], r[5], r[9]])).toEqual([
      ["Groceries", "Big shop", "-70.00", "tx_split"],
      ["Shopping", "Lamp", "-30.00", "tx_split"],
    ]);
  });

  it("protects text cells but leaves amounts as numbers", () => {
    const evil: Transaction = { ...demo.transactions[0], id: "tx_evil", payee: "=1+1", memo: "@x", amount: -500, transferGroupId: null, categoryId: null, splits: [] };
    const [, row] = parseCsv(transactionsToCsv([evil], demo.accounts, demo.categories));
    expect(row[2]).toBe("'=1+1");
    expect(row[4]).toBe("'@x");
    expect(row[5]).toBe("-5.00");
  });
});
