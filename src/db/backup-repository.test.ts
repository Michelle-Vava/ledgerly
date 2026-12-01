import { beforeEach, describe, expect, it } from "vitest";
import { makeBackup, parseBackup } from "@/domain/backup";
import { DEMO_ACCOUNT_IDS } from "@/domain/demo-data";
import { loadDemoData } from "@/server/demo";
import { accountHistory, createAccount, deleteEmptyAccount, preferredCurrency, setSetting } from "./account-repository";
import { clearEverything, exportAll, restoreAll } from "./backup-repository";
import { openDatabase, type Db } from "./client";
import { addRule } from "./category-repository";
import { listAccounts, listTransactions } from "./repository";
import { listScenarios, saveScenario } from "./scenario-repository";

let db: Db;

beforeEach(() => {
  db = openDatabase(":memory:");
  loadDemoData(db, "2026-11-26");
  setSetting(db, "mainCurrency", "USD");
  addRule(
    db,
    "rule_rent",
    { field: "payee", operator: "contains", pattern: "maple", caseSensitive: false, direction: "any", accountId: null, categoryId: "cat_rent" },
    "2026-11-26T00:00:00.000Z",
  );
});

const roundTrip = (data: ReturnType<typeof exportAll>) => {
  const parsed = parseBackup(JSON.stringify(makeBackup(data, "2026-11-26T00:00:00.000Z")));
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.backup.data;
};

describe("backup and restore", () => {
  it("restores exactly what was exported, through JSON", () => {
    const before = exportAll(db);
    expect(before.transactions.length).toBeGreaterThan(700);
    expect(before.schedules.length).toBeGreaterThan(3);
    expect(before.budgets.length).toBeGreaterThan(100);

    const data = roundTrip(before);
    clearEverything(db);
    expect(listAccounts(db)).toEqual([]);

    restoreAll(db, data);
    expect(exportAll(db)).toEqual(before);
  });

  it("carries saved scenarios, and still reads backups made before they existed", () => {
    // The full-ledger round trip is covered above; an empty ledger keeps the two restores here fast.
    clearEverything(db);
    saveScenario(db, {
      id: "scn_car",
      name: "New car",
      horizonMonths: 36,
      changes: [{ id: "chg_1", kind: "loan", label: "Car", principal: 15_000_00, aprBps: 790, termMonths: 60, startMonth: "2027-02", purchase: 18_000_00 }],
      createdAt: "2026-11-26T00:00:00.000Z",
      updatedAt: "2026-11-26T00:00:00.000Z",
    });
    const before = exportAll(db);
    expect(before.scenarios).toHaveLength(1);
    restoreAll(db, roundTrip(before));
    expect(exportAll(db)).toEqual(before);

    const older = { ...before };
    delete older.scenarios;
    restoreAll(db, roundTrip(older));
    expect(listScenarios(db)).toEqual([]);

    const tampered = makeBackup({ ...before, scenarios: [{ ...before.scenarios![0], horizonMonths: 7 }] }, "x");
    expect(parseBackup(JSON.stringify(tampered))).toMatchObject({ ok: false, error: expect.stringContaining("scenarios[0] (scn_car): invalid horizonMonths") });
    const badChange = JSON.parse(JSON.stringify(makeBackup(before, "x")));
    badChange.data.scenarios[0].changes[0].termMonths = 0;
    expect(parseBackup(JSON.stringify(badChange))).toMatchObject({ ok: false, error: expect.stringContaining("invalid changes") });
  });

  it("leaves current data untouched when the backup is invalid", () => {
    const before = exportAll(db);
    const data = roundTrip(before);
    const broken = { ...data, rules: [{ ...data.rules[0], categoryId: "cat_missing" }] };
    expect(() => restoreAll(db, broken)).toThrow();
    expect(exportAll(db)).toEqual(before);

    const lopsided = { ...data, transactions: data.transactions.filter((t) => t.id !== data.transactions.find((x) => x.transferGroupId)!.id) };
    expect(() => restoreAll(db, lopsided)).toThrow(/exactly two/);
    expect(exportAll(db)).toEqual(before);
  });
});

describe("parseBackup", () => {
  it("rejects files that are not backups, or are damaged", () => {
    expect(parseBackup("not json")).toMatchObject({ ok: false, error: expect.stringMatching(/JSON/) });
    expect(parseBackup("{}")).toMatchObject({ ok: false, error: expect.stringMatching(/isn't a Ledgerly backup/) });
    const good = makeBackup(exportAll(db), "x");
    expect(parseBackup(JSON.stringify({ ...good, version: 99 }))).toMatchObject({ ok: false, error: expect.stringMatching(/version 99/) });

    const badAmount = structuredClone(good);
    (badAmount.data.transactions[0] as unknown as { amount: number }).amount = 12.5;
    expect(parseBackup(JSON.stringify(badAmount))).toMatchObject({ ok: false, error: expect.stringMatching(/invalid amount/) });

    const dupe = structuredClone(good);
    dupe.data.accounts.push(dupe.data.accounts[0]);
    expect(parseBackup(JSON.stringify(dupe))).toMatchObject({ ok: false, error: expect.stringMatching(/duplicate ids/) });
  });

  it("drops unknown fields rather than storing them", () => {
    const good = makeBackup(exportAll(db), "x");
    const extra = structuredClone(good) as unknown as { data: { accounts: Record<string, unknown>[] } };
    extra.data.accounts[0].__proto_payload = "ignored";
    const parsed = parseBackup(JSON.stringify(extra));
    expect(parsed.ok && Object.keys(parsed.backup.data.accounts[0])).not.toContain("__proto_payload");
  });
});

describe("accounts and settings", () => {
  it("only deletes empty accounts", () => {
    expect(deleteEmptyAccount(db, DEMO_ACCOUNT_IDS.checking)).toBe(false);
    createAccount(db, { ...listAccounts(db)[0], id: "acc_new", name: "New", createdAt: "2026-11-26T00:00:00.000Z" });
    expect(accountHistory(db, "acc_new")).toEqual({ transactionCount: 0, firstTransactionDate: null });
    expect(deleteEmptyAccount(db, "acc_new")).toBe(true);
    expect(listAccounts(db).some((a) => a.id === "acc_new")).toBe(false);
    expect(listTransactions(db).length).toBeGreaterThan(0);
  });

  it("remembers and clears the main currency", () => {
    expect(preferredCurrency(db)).toBe("USD");
    setSetting(db, "mainCurrency", "EUR");
    expect(preferredCurrency(db)).toBe("EUR");
    setSetting(db, "mainCurrency", "XYZ");
    expect(preferredCurrency(db)).toBeNull();
    setSetting(db, "mainCurrency", null);
    expect(preferredCurrency(db)).toBeNull();
  });
});
