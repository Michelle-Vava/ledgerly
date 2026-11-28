import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDatabase } from "@/db/client";
import { insertAccounts, listAccounts, listTransactions, replaceLedger } from "@/db/repository";
import { generateDemoData } from "@/domain/demo-data";
import { adoptLegacyLedger, closeHouseholdDb, householdDbPath, openHouseholdDb } from "./storage";

let dir: string;
const before = process.env.LEDGERLY_DATA_DIR;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledgerly-storage-"));
  process.env.LEDGERLY_DATA_DIR = dir;
});

afterAll(() => {
  for (const id of ["hh_household-aaaa", "hh_household-bbbb", "hh_adopted-cccc"]) closeHouseholdDb(id);
  process.env.LEDGERLY_DATA_DIR = before;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("one database per household", () => {
  it("keeps households' data completely apart", () => {
    const a = openHouseholdDb("hh_household-aaaa");
    const b = openHouseholdDb("hh_household-bbbb");
    replaceLedger(a, generateDemoData({ start: "2026-01-01", end: "2026-01-31" }));
    insertAccounts(b, [{ ...generateDemoData().accounts[0], id: "acc_b_only", name: "B only" }]);

    expect(listAccounts(a).map((x) => x.id)).not.toContain("acc_b_only");
    expect(listAccounts(b).map((x) => x.name)).toEqual(["B only"]);
    expect(listTransactions(b)).toEqual([]);
    expect(householdDbPath("hh_household-aaaa")).not.toBe(householdDbPath("hh_household-bbbb"));
    expect(fs.existsSync(householdDbPath("hh_household-aaaa"))).toBe(true);
  });

  it("refuses ids that could point outside the data folder", () => {
    for (const bad of ["../app", "hh_../../etc", "hh_A", "household", "hh_x/y", "hh_short"]) {
      expect(() => householdDbPath(bad)).toThrow(RangeError);
    }
  });

  it("adopts the pre-household ledger into the first household, keeping every transaction", async () => {
    const legacy = openDatabase(path.join(dir, "ledgerly.db"));
    const demo = generateDemoData({ start: "2026-01-01", end: "2026-02-28" });
    replaceLedger(legacy, demo);
    legacy.$client.close();

    expect(await adoptLegacyLedger("hh_adopted-cccc")).toBe(true);
    expect(listTransactions(openHouseholdDb("hh_adopted-cccc"))).toEqual(demo.transactions);
    // Never twice, and never over an existing household file.
    expect(await adoptLegacyLedger("hh_adopted-cccc")).toBe(false);
  });
});
