import { describe, expect, it } from "vitest";
import { amortise } from "./loan";
import {
  buildBaseline,
  changeProblem,
  parseChanges,
  project,
  simulate,
  summarize,
  templateChanges,
  type Baseline,
  type Change,
} from "./scenario";
import type { Account, Category, RecurringSchedule, Transaction } from "./types";

const months = (from: number, count: number) => Array.from({ length: count }, (_, i) => `${2027 + Math.floor((from - 1 + i) / 12)}-${String(((from - 1 + i) % 12) + 1).padStart(2, "0")}`);

/** Pay 4,000, rent 1,500, groceries 600 and dining 200 a month: +1,700 a month. */
function baseline(overrides: Partial<Baseline> = {}): Baseline {
  return {
    currency: "USD",
    today: "2026-12-10",
    startMonth: "2027-01",
    cash: 5_000_00,
    investments: 10_000_00,
    loans: -2_000_00,
    schedules: [
      { id: "rec_pay", name: "Northwind payroll", amount: 4_000_00, months: months(1, 60) },
      { id: "rec_rent", name: "Maple Court Apartments", amount: -1_500_00, months: months(1, 60) },
    ],
    categories: [
      { id: "cat_groceries", name: "Groceries", mean: 600_00, sd: 0 },
      { id: "cat_dining", name: "Dining out", mean: 200_00, sd: 0 },
    ],
    irregularIncome: 0,
    ...overrides,
  };
}

const endCash = (b: Baseline, changes: Change[], horizon = 12) => summarize(project(b, changes, horizon)).endCash;

describe("project", () => {
  it("follows the baseline month by month with no changes", () => {
    const p = project(baseline(), [], 12);
    expect(p.rows).toHaveLength(12);
    expect(p.rows[0].month).toBe("2027-01");
    expect(p.rows[11].month).toBe("2027-12");
    expect(p.rows[0]).toMatchObject({ income: 4_000_00, spending: 2_300_00, cash: 6_700_00 });
    expect(p.rows[11].cash).toBe(5_000_00 + 12 * 1_700_00);
    // Investments and existing loans are held where they are.
    expect(p.rows[11].netWorth).toBe(p.rows[11].cash + 10_000_00 - 2_000_00);
    expect(p.totalInterest).toBe(0);
  });

  it("applies each kind of change", () => {
    const b = baseline();
    const base = endCash(b, []);
    expect(endCash(b, [{ id: "a", kind: "one_off", label: "Vet bill", month: "2027-03", amount: -1_000_00 }])).toBe(base - 1_000_00);
    expect(endCash(b, [{ id: "a", kind: "one_off", label: "Out of range", month: "2029-03", amount: -1_000_00 }])).toBe(base);
    expect(endCash(b, [{ id: "a", kind: "recurring", label: "Gym", startMonth: "2027-01", endMonth: "2027-06", monthlyAmount: -500_00 }])).toBe(base - 6 * 500_00);
    expect(endCash(b, [{ id: "a", kind: "recurring", label: "Tutoring", startMonth: "2027-10", endMonth: null, monthlyAmount: 300_00 }])).toBe(base + 3 * 300_00);
    expect(endCash(b, [{ id: "a", kind: "adjust_schedule", scheduleId: "rec_rent", percent: 10, startMonth: "2027-07" }])).toBe(base - 6 * 150_00);
    expect(endCash(b, [{ id: "a", kind: "category_change", categoryId: "cat_dining", percent: -50, startMonth: "2027-01" }])).toBe(base + 12 * 100_00);
    expect(endCash(b, [{ id: "a", kind: "category_change", categoryId: "cat_missing", percent: -50, startMonth: "2027-01" }])).toBe(base);
  });

  it("finds when a paycheck gap runs the cash out", () => {
    const changes: Change[] = [{ id: "a", kind: "pause_schedule", scheduleId: "rec_pay", startMonth: "2027-02", endMonth: "2027-04" }];
    const s = summarize(project(baseline(), changes, 12));
    // 6,700 after January, then 2,300 a month out: 4,400, 2,100, -200.
    expect(s.firstShortfall).toBe("2027-04");
    expect(s.lowestCash).toBe(-200_00);
    expect(s.lowestMonth).toBe("2027-04");
    expect(s.endCash).toBe(endCash(baseline(), []) - 3 * 4_000_00);
  });

  it("models a loan to the cent: money in, purchase out, payments from the next month", () => {
    const loan: Change = { id: "a", kind: "loan", label: "Car", principal: 15_000_00, aprBps: 790, termMonths: 60, startMonth: "2027-02", purchase: 18_000_00 };
    const schedule = amortise({ principal: 15_000_00, aprBps: 790, termMonths: 60 });
    const p = project(baseline(), [loan], 12);
    expect(p.rows[0].events).toBe(0);
    expect(p.rows[1]).toMatchObject({ events: -3_000_00, loanPayments: 0, newDebt: 15_000_00 });
    expect(p.rows[2].loanPayments).toBe(schedule.payment);
    // March to December: ten payments.
    const paid = schedule.months.slice(0, 10);
    expect(p.rows[11].newDebt).toBe(paid.at(-1)!.balance);
    expect(p.totalInterest).toBe(paid.reduce((s, m) => s + m.interest, 0));
    expect(p.rows[11].cash).toBe(endCash(baseline(), []) - 3_000_00 - 10 * schedule.payment);
    expect(p.rows[11].netWorth).toBe(p.rows[11].cash + 10_000_00 - 2_000_00 - p.rows[11].newDebt);
  });

  it("stacks changes to the same schedule", () => {
    const b = baseline();
    const both: Change[] = [
      { id: "a", kind: "adjust_schedule", scheduleId: "rec_rent", percent: 10, startMonth: "2027-01" },
      { id: "b", kind: "pause_schedule", scheduleId: "rec_rent", startMonth: "2027-06", endMonth: null },
    ];
    expect(endCash(b, both)).toBe(endCash(b, []) - 5 * 150_00 + 7 * 1_500_00);
  });
});

describe("simulate", () => {
  it("collapses to the expected path when spending never varies", () => {
    const sim = simulate(baseline(), [], 12, 50);
    const p = project(baseline(), [], 12);
    expect(sim.bands.map((b) => [b.p10, b.p50, b.p90])).toEqual(p.rows.map((r) => [r.cash, r.cash, r.cash]));
    expect(sim.shortfallChance).toBe(0);
  });

  it("is repeatable for a seed and ordered by percentile", () => {
    const noisy = baseline({ categories: [{ id: "cat_dining", name: "Dining out", mean: 1_000_00, sd: 400_00 }] });
    const a = simulate(noisy, [], 24, 300, 7);
    expect(simulate(noisy, [], 24, 300, 7)).toEqual(a);
    expect(simulate(noisy, [], 24, 300, 8)).not.toEqual(a);
    for (const band of a.bands) {
      expect(band.p10).toBeLessThanOrEqual(band.p50);
      expect(band.p50).toBeLessThanOrEqual(band.p90);
    }
    // The spread widens as uncertainty compounds.
    expect(a.bands[23].p90 - a.bands[23].p10).toBeGreaterThan(a.bands[0].p90 - a.bands[0].p10);
  });

  it("puts a number on the risk of running short", () => {
    // Spending averages 2,500 a month against 2,500 of net income, starting with almost nothing.
    const tight = baseline({ cash: 100_00, categories: [{ id: "cat_dining", name: "Dining out", mean: 2_500_00, sd: 300_00 }] });
    const sim = simulate(tight, [], 12, 400);
    expect(sim.shortfallChance).toBeGreaterThan(0.3);
    expect(sim.shortfallChance).toBeLessThanOrEqual(1);
    const cut = simulate(tight, [{ id: "a", kind: "category_change", categoryId: "cat_dining", percent: -20, startMonth: "2027-01" }], 12, 400);
    expect(cut.shortfallChance).toBeLessThan(sim.shortfallChance);
  });
});

describe("changes", () => {
  it("explains what is wrong with a change", () => {
    expect(changeProblem({ id: "a", kind: "one_off", label: "", month: "2027-01", amount: 1 })).toMatch(/name/);
    expect(changeProblem({ id: "a", kind: "one_off", label: "X", month: "2027-13", amount: 1 })).toMatch(/month/);
    expect(changeProblem({ id: "a", kind: "one_off", label: "X", month: "2027-01", amount: 0 })).toMatch(/amount/);
    expect(changeProblem({ id: "a", kind: "one_off", label: "X", month: "2027-01", amount: NaN })).toMatch(/amount/);
    expect(changeProblem({ id: "a", kind: "recurring", label: "X", startMonth: "2027-05", endMonth: "2027-04", monthlyAmount: 1 })).toMatch(/ends before/);
    expect(changeProblem({ id: "a", kind: "adjust_schedule", scheduleId: "rec_pay", percent: -101, startMonth: "2027-01" })).toMatch(/-100%/);
    expect(changeProblem({ id: "a", kind: "loan", label: "X", principal: 100, aprBps: 500, termMonths: 0, startMonth: "2027-01", purchase: 0 })).toMatch(/term/);
    expect(changeProblem({ id: "a", kind: "pause_schedule", scheduleId: "rec_pay", startMonth: "2027-01", endMonth: null })).toBeNull();
  });

  it("reads stored changes, dropping anything malformed", () => {
    const good: Change = { id: "a", kind: "one_off", label: "Vet bill", month: "2027-03", amount: -1_000_00 };
    const json = JSON.stringify([good, { id: "b", kind: "teleport" }, { kind: "one_off" }, null, { ...good, id: "c", amount: 0 }]);
    expect(parseChanges(json)).toEqual([good]);
    expect(parseChanges("not json")).toEqual([]);
    expect(parseChanges('{"a":1}')).toEqual([]);
  });

  it("fits templates to the household's own bills and categories", () => {
    let n = 0;
    const id = () => `chg_${++n}`;
    const b = baseline();
    expect(templateChanges("rent_up", b, id)).toEqual([{ id: "chg_1", kind: "adjust_schedule", scheduleId: "rec_rent", percent: 8, startMonth: "2027-03" }]);
    expect(templateChanges("income_gap", b, id)).toEqual([{ id: "chg_2", kind: "pause_schedule", scheduleId: "rec_pay", startMonth: "2027-02", endMonth: "2027-04" }]);
    expect(templateChanges("cut_dining", b, id)[0]).toMatchObject({ categoryId: "cat_dining", percent: -25 });
    expect(templateChanges("car_loan", b, id)[0]).toMatchObject({ kind: "loan", startMonth: "2027-02" });
    for (const t of ["rent_up", "income_gap", "cut_dining", "car_loan"] as const) {
      for (const c of templateChanges(t, b, id)) expect(changeProblem(c)).toBeNull();
    }
    expect(templateChanges("income_gap", baseline({ schedules: [] }), id)).toEqual([]);
  });
});

describe("buildBaseline", () => {
  const account = (id: string, type: Account["type"], openingBalance: number, currency: Account["currency"] = "USD"): Account => ({
    id,
    name: id,
    type,
    currency,
    openingBalance,
    openingDate: "2026-01-01",
    institution: null,
    archived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
  });
  const accounts = [
    account("acc_checking", "checking", 3_000_00),
    account("acc_savings", "savings", 10_000_00),
    account("acc_brokerage", "investment", 20_000_00),
    account("acc_student", "loan", -8_000_00),
    account("acc_euro", "checking", 99_999_00, "EUR"),
  ];
  const categories: Category[] = [
    { id: "cat_groceries", name: "Groceries", group: "Food", kind: "expense", color: "#000", archived: false },
    { id: "cat_rent", name: "Rent", group: "Housing", kind: "expense", color: "#000", archived: false },
  ];
  const rent: RecurringSchedule = {
    id: "rec_rent",
    name: "Maple Court Apartments",
    kind: "expense",
    accountId: "acc_checking",
    toAccountId: null,
    amount: 1_450_00,
    categoryId: "cat_rent",
    memo: "",
    unit: "month",
    interval: 1,
    startDate: "2026-01-01",
    endDate: null,
    weekendRule: "none",
    nextIndex: 12,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const tx = (id: string, date: string, amount: number, payee: string, categoryId: string | null, extra: Partial<Transaction> = {}): Transaction => ({
    id,
    accountId: "acc_checking",
    date,
    amount,
    payee,
    memo: "",
    categoryId,
    splits: [],
    status: "cleared",
    transferGroupId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  });
  const history = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  const transactions: Transaction[] = [
    ...history.map((m, i) => tx(`rent_${i}`, `${m}-01`, -1_450_00, "Maple Court Apartments", "cat_rent")),
    ...history.map((m, i) => tx(`gro_${i}`, `${m}-12`, -(500_00 + i * 20_00), "Corner Pantry", "cat_groceries")),
    tx("side", "2026-08-20", 600_00, "Craft fair", null),
    tx("old", "2026-02-10", -9_000_00, "Too old to count", "cat_groceries"),
    tx("move_out", "2026-09-02", -1_000_00, "To savings", null, { transferGroupId: "tg_1" }),
    tx("move_in", "2026-09-02", 1_000_00, "From checking", null, { transferGroupId: "tg_1", accountId: "acc_savings" }),
  ];
  const b = buildBaseline({ today: "2026-12-10", currency: "USD", accounts, categories, transactions, schedules: [rent] });

  it("sums today's balances by what they're for, in one currency", () => {
    const spent = transactions.filter((t) => t.accountId === "acc_checking").reduce((s, t) => s + t.amount, 0);
    expect(b.cash).toBe(3_000_00 + 10_000_00 + spent + 1_000_00);
    expect(b.investments).toBe(20_000_00);
    expect(b.loans).toBe(-8_000_00);
    expect(b.startMonth).toBe("2027-01");
  });

  it("learns variable spending without double-counting scheduled bills or transfers", () => {
    expect(b.categories.map((c) => c.id)).toEqual(["cat_groceries"]);
    // 500, 520, … 600: mean 550, sample standard deviation ≈ 37.42.
    expect(b.categories[0].mean).toBe(550_00);
    expect(b.categories[0].sd).toBe(3742);
    expect(b.irregularIncome).toBe(100_00);
  });

  it("lays out the schedule's future occurrences", () => {
    expect(b.schedules).toHaveLength(1);
    expect(b.schedules[0]).toMatchObject({ id: "rec_rent", amount: -1_450_00 });
    expect(b.schedules[0].months[0]).toBe("2027-01");
    expect(b.schedules[0].months).toHaveLength(60);
  });
});
