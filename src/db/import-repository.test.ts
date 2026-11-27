import { beforeEach, describe, expect, it } from "vitest";
import { guessMapping } from "@/domain/csv-import";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "@/domain/demo-data";
import type { Transaction } from "@/domain/types";
import { parseCsv } from "@/lib/csv";
import { openDatabase, type Db } from "./client";
import { getImportProfile, listImportBatches, recordImport, saveImportProfile, undoImport } from "./import-repository";
import { getTransaction, listTransactions, replaceLedger, replaceTransactions } from "./repository";

let db: Db;

const tx = (id: string, amount: number): Transaction => ({
  id,
  accountId: DEMO_ACCOUNT_IDS.checking,
  date: "2026-11-24",
  amount,
  payee: "Books & Beans",
  memo: "",
  categoryId: null,
  splits: [],
  status: "cleared",
  transferGroupId: null,
  createdAt: "2026-11-26T00:00:00.000Z",
});

const batch = {
  id: "imp_1",
  accountId: DEMO_ACCOUNT_IDS.checking,
  fileName: "november.csv",
  duplicateCount: 2,
  errorCount: 1,
  createdAt: "2026-11-26T00:00:00.000Z",
};

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, generateDemoData({ start: "2026-11-01", end: "2026-11-30" }));
});

describe("imports", () => {
  it("records the batch with its transactions", () => {
    recordImport(db, batch, [tx("tx_a", -1475), tx("tx_b", -1475)]);
    expect(listImportBatches(db)).toEqual([{ ...batch, importedCount: 2, remaining: 2 }]);
    expect(getTransaction(db, "tx_a")).not.toBeNull();
  });

  it("writes nothing when one row is invalid", () => {
    expect(() => recordImport(db, batch, [tx("tx_a", -1475), { ...tx("tx_b", -1475), categoryId: "cat_gone" }])).toThrow();
    expect(listImportBatches(db)).toEqual([]);
    expect(getTransaction(db, "tx_a")).toBeNull();
  });

  it("undoes an import, keeping transactions edited since", () => {
    const before = listTransactions(db).length;
    recordImport(db, batch, [tx("tx_a", -1475), tx("tx_b", -1475), tx("tx_c", -650)]);
    // Editing re-writes the row, so it is no longer "as imported".
    replaceTransactions(db, ["tx_c"], [{ ...tx("tx_c", -650), memo: "parking downtown" }]);
    expect(listImportBatches(db)[0].remaining).toBe(2);

    expect(undoImport(db, "imp_1")).toBe(2);
    expect(listTransactions(db)).toHaveLength(before + 1);
    expect(getTransaction(db, "tx_c")?.memo).toBe("parking downtown");
    expect(listImportBatches(db)).toEqual([]);
  });

  it("refuses to undo when an imported row was reconciled", () => {
    recordImport(db, batch, [tx("tx_a", -1475)]);
    db.$client.prepare("update transactions set status = 'reconciled' where id = 'tx_a'").run();
    expect(() => undoImport(db, "imp_1")).toThrow(/locked/);
    expect(getTransaction(db, "tx_a")).not.toBeNull();
    expect(listImportBatches(db)).toHaveLength(1);
  });

  it("remembers the mapping per account", () => {
    const mapping = guessMapping(parseCsv("Date,Description,Amount\n11/01/2026,X,-1"), ",");
    expect(getImportProfile(db, DEMO_ACCOUNT_IDS.checking)).toBeNull();
    saveImportProfile(db, DEMO_ACCOUNT_IDS.checking, mapping, "2026-11-26T00:00:00.000Z");
    saveImportProfile(db, DEMO_ACCOUNT_IDS.checking, { ...mapping, invertSign: true }, "2026-11-27T00:00:00.000Z");
    expect(getImportProfile(db, DEMO_ACCOUNT_IDS.checking)).toEqual({ ...mapping, invertSign: true });
  });
});
