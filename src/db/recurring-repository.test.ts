import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "@/domain/demo-data";
import type { RecurringSchedule, Transaction } from "@/domain/types";
import { openDatabase, type Db } from "./client";
import { advanceSchedule, deleteSchedule, getSchedule, insertSchedule, listSchedules, postOccurrence } from "./recurring-repository";
import { LedgerValidationError, getTransaction, replaceLedger } from "./repository";

let db: Db;

const rent: RecurringSchedule = {
  id: "rec_rent",
  name: "Maple Court Apartments",
  kind: "expense",
  accountId: DEMO_ACCOUNT_IDS.checking,
  toAccountId: null,
  amount: 145000,
  categoryId: "cat_rent",
  memo: "",
  unit: "month",
  interval: 1,
  startDate: "2026-12-01",
  endDate: null,
  weekendRule: "none",
  nextIndex: 0,
  createdAt: "2026-11-26T00:00:00.000Z",
};

const posted: Transaction = {
  id: "tx_rent_dec",
  accountId: DEMO_ACCOUNT_IDS.checking,
  date: "2026-12-01",
  amount: -145000,
  payee: "Maple Court Apartments",
  memo: "",
  categoryId: "cat_rent",
  splits: [],
  status: "cleared",
  transferGroupId: null,
  createdAt: "2026-11-26T00:00:00.000Z",
};

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, generateDemoData({ start: "2026-01-01", end: "2026-11-30" }));
  insertSchedule(db, rent);
});

describe("recurring schedules", () => {
  it("round-trips through the database", () => {
    expect(listSchedules(db)).toEqual([rent]);
    expect(getSchedule(db, "rec_missing")).toBeNull();
  });

  it("advances only from the expected occurrence", () => {
    expect(advanceSchedule(db, rent.id, 0)).toBe(true);
    expect(advanceSchedule(db, rent.id, 0)).toBe(false); // a second click
    expect(getSchedule(db, rent.id)?.nextIndex).toBe(1);
  });

  it("posts an occurrence exactly once", () => {
    expect(postOccurrence(db, rent.id, 0, [posted])).toBe(true);
    expect(postOccurrence(db, rent.id, 0, [{ ...posted, id: "tx_rent_dec_again" }])).toBe(false);
    expect(getTransaction(db, posted.id)).toEqual(posted);
    expect(getTransaction(db, "tx_rent_dec_again")).toBeNull();
    expect(getSchedule(db, rent.id)?.nextIndex).toBe(1);
  });

  it("rolls the advance back when the transaction is invalid", () => {
    expect(() => postOccurrence(db, rent.id, 0, [{ ...posted, categoryId: "cat_gone" }])).toThrow(LedgerValidationError);
    expect(getSchedule(db, rent.id)?.nextIndex).toBe(0);
  });

  it("deletes schedules, and loses them with their account", () => {
    deleteSchedule(db, rent.id);
    expect(listSchedules(db)).toEqual([]);
    insertSchedule(db, rent);
    replaceLedger(db, generateDemoData({ start: "2026-01-01", end: "2026-01-31" }));
    expect(listSchedules(db)).toEqual([]);
  });
});
