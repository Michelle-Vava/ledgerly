import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  adjustForWeekend,
  describeFrequency,
  detectRecurring,
  effectOn,
  findLikelyPayment,
  forecastBalances,
  isFinished,
  nextOccurrence,
  nominalDate,
  occurrence,
  occurrenceFormValues,
  pendingOccurrences,
  scheduleFromSuggestion,
  validateScheduleInput,
  type ScheduleInput,
} from "./recurring";
import { buildTransactions } from "./transaction-form";
import { ACCOUNT_TYPE_INFO, type RecurringSchedule } from "./types";

const demo = generateDemoData();
const accounts = new Map(demo.accounts.map((a) => [a.id, a]));
const categories = new Map(demo.categories.map((c) => [c.id, c]));

function schedule(overrides: Partial<RecurringSchedule> = {}): RecurringSchedule {
  return {
    id: "rec_1",
    name: "Maple Court Apartments",
    kind: "expense",
    accountId: DEMO_ACCOUNT_IDS.checking,
    toAccountId: null,
    amount: 145000,
    categoryId: "cat_rent",
    memo: "",
    unit: "month",
    interval: 1,
    startDate: "2025-06-01",
    endDate: null,
    weekendRule: "none",
    nextIndex: 0,
    createdAt: "2025-06-01T09:00:00.000Z",
    ...overrides,
  };
}

describe("dates", () => {
  it("keeps month-end schedules on their day", () => {
    const s = schedule({ startDate: "2026-01-31" });
    expect([0, 1, 2, 3].map((n) => nominalDate(s, n))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("handles yearly leap days, weeks and days", () => {
    const leap = schedule({ unit: "year", startDate: "2024-02-29" });
    expect(nominalDate(leap, 1)).toBe("2025-02-28");
    expect(nominalDate(leap, 4)).toBe("2028-02-29");
    expect(nominalDate(schedule({ unit: "week", interval: 2, startDate: "2026-01-02" }), 3)).toBe("2026-02-13");
    expect(nominalDate(schedule({ unit: "day", interval: 10, startDate: "2026-01-25" }), 1)).toBe("2026-02-04");
    expect(nominalDate(schedule({ unit: "month", interval: 3, startDate: "2025-11-30" }), 1)).toBe("2026-02-28");
  });

  it("moves weekend due dates when asked", () => {
    // 2026-11-28 is a Saturday, 2026-11-29 a Sunday.
    expect(adjustForWeekend("2026-11-28", "before")).toBe("2026-11-27");
    expect(adjustForWeekend("2026-11-28", "after")).toBe("2026-11-30");
    expect(adjustForWeekend("2026-11-29", "before")).toBe("2026-11-27");
    expect(adjustForWeekend("2026-11-29", "after")).toBe("2026-11-30");
    expect(adjustForWeekend("2026-11-28", "none")).toBe("2026-11-28");
    expect(adjustForWeekend("2026-11-26", "after")).toBe("2026-11-26");
  });

  it("stops at the end date", () => {
    const s = schedule({ startDate: "2026-01-15", endDate: "2026-03-15" });
    expect(occurrence(s, 2)?.due).toBe("2026-03-15");
    expect(occurrence(s, 3)).toBeNull();
    expect(isFinished({ ...s, nextIndex: 3 })).toBe(true);
    expect(nextOccurrence({ ...s, nextIndex: 3 })).toBeNull();
  });

  it("lists pending occurrences from where the schedule left off", () => {
    const s = schedule({ startDate: "2026-01-01", nextIndex: 2 });
    expect(pendingOccurrences(s, "2026-05-15").map((o) => o.due)).toEqual(["2026-03-01", "2026-04-01", "2026-05-01"]);
    expect(pendingOccurrences(s, "2026-02-15")).toEqual([]);
  });

  it("describes frequencies in plain words", () => {
    expect(describeFrequency(schedule())).toBe("Every month on the 1st");
    expect(describeFrequency(schedule({ unit: "week", interval: 2, startDate: "2026-01-02" }))).toBe("Every 2 weeks on Friday");
    expect(describeFrequency(schedule({ unit: "year", startDate: "2026-03-14" }))).toBe("Every year on Mar 14");
    expect(describeFrequency(schedule({ startDate: "2026-01-31", weekendRule: "before" }))).toBe(
      "Every month on the 31st (or last day), earlier if on a weekend",
    );
    expect(describeFrequency(schedule({ startDate: "2026-01-22" }))).toBe("Every month on the 22nd");
    expect(describeFrequency(schedule({ startDate: "2026-01-12" }))).toBe("Every month on the 12th");
  });
});

describe("validateScheduleInput", () => {
  const good: ScheduleInput = {
    name: " Rent ",
    kind: "expense",
    accountId: DEMO_ACCOUNT_IDS.checking,
    toAccountId: "",
    amount: "1,450",
    categoryId: "cat_rent",
    memo: "",
    unit: "month",
    interval: "1",
    startDate: "2026-12-01",
    endDate: "",
    weekendRule: "after",
  };
  const ctx = { accounts, categories };

  it("accepts a bill and names transfers automatically", () => {
    const bill = validateScheduleInput(good, ctx);
    expect(bill.ok && bill.value).toMatchObject({ name: "Rent", amount: 145000, endDate: null, weekendRule: "after" });

    const transfer = validateScheduleInput({ ...good, kind: "transfer", name: "", toAccountId: DEMO_ACCOUNT_IDS.savings }, ctx);
    expect(transfer.ok && transfer.value).toMatchObject({ name: "Transfer to Rainy Day Savings", categoryId: null });
  });

  it.each([
    [{ name: "" }, "name"],
    [{ amount: "0" }, "amount"],
    [{ amount: "-5" }, "amount"],
    [{ interval: "0" }, "interval"],
    [{ interval: "1.5" }, "interval"],
    [{ unit: "fortnight" }, "unit"],
    [{ startDate: "" }, "startDate"],
    [{ startDate: "2020-01-01" }, "startDate"],
    [{ endDate: "2026-11-01" }, "endDate"],
    [{ kind: "transfer", toAccountId: DEMO_ACCOUNT_IDS.checking }, "toAccountId"],
    [{ categoryId: "cat_gone" }, "categoryId"],
  ])("rejects %j", (overrides, field) => {
    const result = validateScheduleInput({ ...good, ...overrides }, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toContain(field);
  });
});

describe("posting", () => {
  it("builds the same transaction a person would type", () => {
    const s = schedule();
    const occ = occurrence(s, 18)!;
    const built = buildTransactions(occurrenceFormValues(s, occ, "USD"), {
      accounts,
      categories,
      newId: () => "tx_new",
      newTransferGroupId: () => "trf_new",
      now: "2026-11-26T00:00:00.000Z",
    });
    expect(built.ok && built.transactions).toEqual([
      expect.objectContaining({ date: "2026-12-01", amount: -145000, payee: "Maple Court Apartments", categoryId: "cat_rent" }),
    ]);
  });

  it("knows each kind's effect on each account", () => {
    const t = schedule({ kind: "transfer", toAccountId: DEMO_ACCOUNT_IDS.savings, amount: 40000 });
    expect(effectOn(t, DEMO_ACCOUNT_IDS.checking)).toBe(-40000);
    expect(effectOn(t, DEMO_ACCOUNT_IDS.savings)).toBe(40000);
    expect(effectOn(t, DEMO_ACCOUNT_IDS.cash)).toBe(0);
    expect(effectOn(schedule({ kind: "income", amount: 218000 }), DEMO_ACCOUNT_IDS.checking)).toBe(218000);
  });
});

describe("findLikelyPayment", () => {
  const nov = occurrence(schedule(), 17)!; // 2026-11-01

  it("finds the rent already entered for November", () => {
    expect(nov.due).toBe("2026-11-01");
    const match = findLikelyPayment(schedule({ name: "Maple Court" }), nov, demo.transactions);
    expect(match).toMatchObject({ date: "2026-11-01", amount: -145000 });
  });

  it("ignores payments with a different amount, date, payee or that are already claimed", () => {
    expect(findLikelyPayment(schedule({ amount: 120000 }), nov, demo.transactions)).toBeNull();
    expect(findLikelyPayment(schedule({ name: "Someone Else" }), nov, demo.transactions)).toBeNull();
    expect(findLikelyPayment(schedule(), { ...nov, due: "2026-11-10" }, demo.transactions)).toBeNull();
    const first = findLikelyPayment(schedule(), nov, demo.transactions)!;
    expect(findLikelyPayment(schedule(), nov, demo.transactions, new Set([first.id]))).toBeNull();
  });

  it("tolerates small differences for variable bills", () => {
    const power = demo.transactions.find((t) => t.payee === "Cedar Valley Power" && t.date === "2026-10-15")!;
    const s = schedule({ name: "Cedar Valley Power", amount: Math.round(Math.abs(power.amount) * 1.05), startDate: "2026-10-15" });
    expect(findLikelyPayment(s, occurrence(s, 0)!, demo.transactions)?.id).toBe(power.id);
  });
});

describe("forecastBalances", () => {
  const liability = (a: { type: keyof typeof ACCOUNT_TYPE_INFO }) => ACCOUNT_TYPE_INFO[a.type].liability;

  it("finds the lowest point and warns before an overdraft", () => {
    const balances = new Map([
      [DEMO_ACCOUNT_IDS.checking, 100000],
      [DEMO_ACCOUNT_IDS.savings, 0],
    ]);
    const rent = schedule({ startDate: "2026-12-01" });
    const pay = schedule({ id: "rec_pay", name: "Payroll", kind: "income", amount: 218000, unit: "week", interval: 2, startDate: "2026-12-04" });
    const [checking] = forecastBalances([accounts.get(DEMO_ACCOUNT_IDS.checking)!], balances, [rent, pay], "2026-11-26", 30, liability);
    expect(checking).toMatchObject({ today: 100000, lowest: -45000, lowestOn: "2026-12-01", goesNegative: true });
    expect(checking.end).toBe(100000 - 145000 + 218000 * 2);
  });

  it("counts overdue items as due today", () => {
    const overdue = schedule({ startDate: "2026-11-01" });
    const [checking] = forecastBalances([accounts.get(DEMO_ACCOUNT_IDS.checking)!], new Map([[DEMO_ACCOUNT_IDS.checking, 200000]]), [overdue], "2026-11-26", 3, liability);
    expect(checking).toMatchObject({ lowest: 55000, lowestOn: "2026-11-26" });
  });

  it("never flags a credit card for going more negative", () => {
    const card = accounts.get(DEMO_ACCOUNT_IDS.card)!;
    const sub = schedule({ accountId: card.id, amount: 5000, startDate: "2026-12-01" });
    const [result] = forecastBalances([card], new Map([[card.id, -1000]]), [sub], "2026-11-26", 30, liability);
    expect(result.lowest).toBe(-6000);
    expect(result.goesNegative).toBe(false);
  });
});

describe("detectRecurring", () => {
  const found = detectRecurring(demo.transactions, [], "2026-11-30");
  const byName = (name: string) => found.find((s) => s.name === name);

  it("finds the household's regular bills and paychecks", () => {
    expect(byName("Maple Court Apartments")).toMatchObject({ unit: "month", interval: 1, amount: 145000, kind: "expense", amountVaries: false, categoryId: "cat_rent" });
    expect(byName("Fernleaf Studio Payroll")).toMatchObject({ unit: "week", interval: 2, amount: 218000, kind: "income" });
    expect(byName("Cedar Valley Power")).toMatchObject({ unit: "month", amountVaries: true });
    expect(byName("StreamBox")).toMatchObject({ unit: "month", accountId: DEMO_ACCOUNT_IDS.card });
  });

  it("ignores irregular spending and transfers", () => {
    for (const name of ["Daily Grind Cafe", "Corner Pantry", "Noodle Theory", "Quickstop Fuel"]) expect(byName(name)).toBeUndefined();
    expect(found.some((s) => s.name.startsWith("Transfer"))).toBe(false);
  });

  it("skips payees that already have a schedule, and patterns that stopped long ago", () => {
    const withRent = detectRecurring(demo.transactions, [schedule({ name: "maple court apartments" })], "2026-11-30");
    expect(withRent.some((s) => s.name === "Maple Court Apartments")).toBe(false);
    expect(detectRecurring(demo.transactions, [], "2030-01-01")).toEqual([]);
  });

  it("turns a suggestion into a schedule whose next date follows the last payment", () => {
    const rent = scheduleFromSuggestion(byName("Maple Court Apartments")!);
    expect(rent).toMatchObject({ startDate: "2026-11-01", nextIndex: 1 });
    expect(nextOccurrence({ ...schedule(), ...rent })?.due).toBe("2026-12-01");
  });
});
