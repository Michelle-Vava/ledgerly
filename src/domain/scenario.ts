/**
 * The scenario engine: "what happens to my money if…?"
 *
 *   1. A baseline is learned from real data: today's balances, the recurring
 *      schedules (exact dates and amounts), and variable spending per
 *      category over the last six months, with its month-to-month spread.
 *   2. A scenario layers changes on top: a loan, a bill going up, income
 *      pausing, spending cut, one-off events.
 *   3. `project` gives the expected path month by month. `simulate` runs the
 *      variable spending many times (seeded, so results are repeatable) and
 *      reports the 10th/50th/90th percentile and the chance of cash running
 *      out, because a single line pretends to a precision the future doesn't
 *      have.
 *
 * Everything here is pure and serialisable, so the browser can recompute a
 * scenario instantly while it is being edited.
 */
import { compareDates, endOfMonth, monthKey, type ISODate } from "@/lib/dates";
import { Rng } from "@/lib/random";
import type { CurrencyCode } from "@/lib/money";
import { balancesByAccount } from "./balances";
import { monthRange, shiftMonth, type MonthKey } from "./budgets";
import { amortise, validateLoan } from "./loan";
import { occurrence } from "./recurring";
import type { Account, Category, RecurringSchedule, Transaction } from "./types";

export const HORIZONS = [12, 24, 36, 60] as const;
export const MAX_HORIZON = 60;
export const HISTORY_MONTHS = 6;

/* ---------- Baseline ---------- */

export interface BaselineSchedule {
  id: string;
  name: string;
  /** Signed effect on cash per occurrence. */
  amount: number;
  /** Month of each occurrence over the maximum horizon (repeats when it occurs twice in a month). */
  months: MonthKey[];
}

export interface BaselineCategory {
  id: string;
  name: string;
  /** Average monthly spending (positive), outside recurring bills. */
  mean: number;
  /** Month-to-month standard deviation. */
  sd: number;
}

export interface Baseline {
  currency: CurrencyCode;
  today: ISODate;
  /** The first projected month: next month. */
  startMonth: MonthKey;
  /** Checking, savings, cash and credit cards together: money you can spend. */
  cash: number;
  /** Investments: held constant (no growth is assumed). */
  investments: number;
  /** Existing loan accounts (negative): held constant. */
  loans: number;
  schedules: BaselineSchedule[];
  categories: BaselineCategory[];
  /** Average monthly income that no schedule explains (side gigs, refunds…). */
  irregularIncome: number;
}

const LIQUID = new Set(["checking", "savings", "cash", "credit_card"]);
const normalize = (s: string) => s.toLocaleLowerCase("en").replace(/[^a-z0-9]+/g, " ").trim();

function sd(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.round(Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1)));
}

export interface BaselineInput {
  today: ISODate;
  currency: CurrencyCode;
  accounts: readonly Account[];
  categories: readonly Category[];
  transactions: readonly Transaction[];
  schedules: readonly RecurringSchedule[];
}

export function buildBaseline(input: BaselineInput): Baseline {
  const { today, currency } = input;
  const accounts = input.accounts.filter((a) => a.currency === currency);
  const ids = new Set(accounts.map((a) => a.id));
  const balances = balancesByAccount(accounts, input.transactions, today);
  const sum = (pred: (a: Account) => boolean) => accounts.filter(pred).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);

  const startMonth = shiftMonth(monthKey(today), 1);
  const horizonEnd = endOfMonth(`${shiftMonth(startMonth, MAX_HORIZON - 1)}-01`);
  const firstDay = `${startMonth}-01`;

  // Recurring schedules: every occurrence from next month to the horizon. Transfers move money between
  // your own accounts, so they don't change the total.
  const schedules: BaselineSchedule[] = [];
  for (const s of input.schedules) {
    if (s.kind === "transfer" || !ids.has(s.accountId)) continue;
    const months: MonthKey[] = [];
    for (let n = s.nextIndex, guard = 0; guard < 2000; n++, guard++) {
      const occ = occurrence(s, n);
      if (!occ || compareDates(occ.due, horizonEnd) > 0) break;
      if (compareDates(occ.due, firstDay) >= 0) months.push(monthKey(occ.due));
    }
    schedules.push({ id: s.id, name: s.name, amount: s.kind === "income" ? s.amount : -s.amount, months });
  }

  // Variable spending: the last six full months, leaving out payments a schedule already covers.
  const history = monthRange(shiftMonth(monthKey(today), -HISTORY_MONTHS), shiftMonth(monthKey(today), -1));
  const inHistory = new Set(history);
  const scheduled = new Set(input.schedules.map((s) => `${s.accountId}|${normalize(s.name)}`));
  const byId = new Map(input.categories.map((c) => [c.id, c]));
  const spend = new Map<string, Map<MonthKey, number>>();
  const incomeByMonth = new Map<MonthKey, number>();
  const add = (categoryId: string, month: MonthKey, amount: number) => {
    const m = spend.get(categoryId) ?? new Map<MonthKey, number>();
    m.set(month, (m.get(month) ?? 0) + amount);
    spend.set(categoryId, m);
  };
  for (const tx of input.transactions) {
    const month = monthKey(tx.date);
    if (!inHistory.has(month) || tx.transferGroupId !== null || !ids.has(tx.accountId)) continue;
    if (scheduled.has(`${tx.accountId}|${normalize(tx.payee)}`)) continue;
    const parts = tx.splits.length > 0 ? tx.splits.map((s) => ({ id: s.categoryId, amount: s.amount })) : [{ id: tx.categoryId, amount: tx.amount }];
    for (const p of parts) {
      const category = p.id ? byId.get(p.id) : undefined;
      if (category?.kind === "income" || (!category && p.amount > 0)) incomeByMonth.set(month, (incomeByMonth.get(month) ?? 0) + p.amount);
      else add(category?.id ?? "uncategorized", month, -p.amount);
    }
  }

  const categories: BaselineCategory[] = [...spend]
    .map(([id, months]) => {
      const series = history.map((m) => months.get(m) ?? 0);
      return {
        id,
        name: id === "uncategorized" ? "Uncategorized" : (byId.get(id)?.name ?? "Deleted category"),
        mean: Math.max(0, Math.round(series.reduce((s, v) => s + v, 0) / history.length)),
        sd: sd(series),
      };
    })
    .filter((c) => c.mean > 0)
    .sort((a, b) => b.mean - a.mean || a.name.localeCompare(b.name));

  return {
    currency,
    today,
    startMonth,
    cash: sum((a) => LIQUID.has(a.type)),
    investments: sum((a) => a.type === "investment"),
    loans: sum((a) => a.type === "loan"),
    schedules,
    categories,
    irregularIncome: Math.round(history.reduce((s, m) => s + (incomeByMonth.get(m) ?? 0), 0) / history.length),
  };
}

/* ---------- Changes ---------- */

export type Change =
  | { id: string; kind: "one_off"; label: string; month: MonthKey; amount: number }
  | { id: string; kind: "recurring"; label: string; startMonth: MonthKey; endMonth: MonthKey | null; monthlyAmount: number }
  | { id: string; kind: "adjust_schedule"; scheduleId: string; percent: number; startMonth: MonthKey }
  | { id: string; kind: "pause_schedule"; scheduleId: string; startMonth: MonthKey; endMonth: MonthKey | null }
  | { id: string; kind: "category_change"; categoryId: string; percent: number; startMonth: MonthKey }
  | { id: string; kind: "loan"; label: string; principal: number; aprBps: number; termMonths: number; startMonth: MonthKey; purchase: number };

export type ChangeKind = Change["kind"];

export const CHANGE_KINDS: Record<ChangeKind, string> = {
  loan: "Take a loan",
  adjust_schedule: "A bill or paycheck changes",
  pause_schedule: "A bill or paycheck stops",
  category_change: "Spend more or less on something",
  recurring: "New monthly income or cost",
  one_off: "One-off event",
};

const isMonth = (v: unknown): v is MonthKey => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);
const isText = (v: unknown, max = 80): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Why a change is invalid, or null. Checked on load, on save, and in the editor. */
export function changeProblem(c: Change): string | null {
  switch (c.kind) {
    case "one_off":
      if (!isText(c.label)) return "Give the event a name.";
      if (!isMonth(c.month)) return "Choose a month.";
      if (!isInt(c.amount) || c.amount === 0) return "Enter an amount (negative for a cost).";
      return null;
    case "recurring":
      if (!isText(c.label)) return "Give it a name.";
      if (!isMonth(c.startMonth) || (c.endMonth !== null && !isMonth(c.endMonth))) return "Choose the months.";
      if (c.endMonth !== null && c.endMonth < c.startMonth) return "It ends before it starts.";
      if (!isInt(c.monthlyAmount) || c.monthlyAmount === 0) return "Enter a monthly amount (negative for a cost).";
      return null;
    case "adjust_schedule":
    case "category_change":
      if (!isText(c.kind === "adjust_schedule" ? c.scheduleId : c.categoryId, 200)) return "Choose what changes.";
      if (!isMonth(c.startMonth)) return "Choose a month.";
      if (typeof c.percent !== "number" || !Number.isFinite(c.percent) || c.percent < -100 || c.percent > 1000 || c.percent === 0) return "Use a change between -100% and +1000%.";
      return null;
    case "pause_schedule":
      if (!isText(c.scheduleId, 200)) return "Choose what stops.";
      if (!isMonth(c.startMonth) || (c.endMonth !== null && !isMonth(c.endMonth))) return "Choose the months.";
      if (c.endMonth !== null && c.endMonth < c.startMonth) return "It resumes before it stops.";
      return null;
    case "loan":
      if (!isText(c.label)) return "Give the loan a name.";
      if (!isMonth(c.startMonth)) return "Choose when it starts.";
      if (!isInt(c.purchase) || c.purchase < 0) return "Enter what you'd spend (0 if nothing).";
      return validateLoan({ principal: c.principal, aprBps: c.aprBps, termMonths: c.termMonths });
  }
}

/** Reads stored changes, dropping anything malformed rather than failing the whole scenario. */
export function parseChanges(json: string): Change[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter((c): c is Change => typeof c === "object" && c !== null && typeof (c as Change).kind === "string" && (c as Change).kind in CHANGE_KINDS && typeof (c as Change).id === "string" && changeProblem(c as Change) === null);
}

/* ---------- Projection ---------- */

export interface MonthRow {
  month: MonthKey;
  income: number;
  spending: number;
  /** One-offs and loan money in or out (purchase, proceeds), not monthly payments. */
  events: number;
  loanPayments: number;
  cash: number;
  /** Outstanding balance of loans taken in the scenario. */
  newDebt: number;
  netWorth: number;
}

export interface Projection {
  rows: MonthRow[];
  totalInterest: number;
}

interface Plan {
  months: MonthKey[];
  /** Fixed money per month: schedules, recurring changes, events, loan flows. */
  fixed: { income: number; spending: number; events: number; loanPayments: number; newDebt: number }[];
  /** Per variable category: monthly multiplier (1 = unchanged). */
  factors: { category: BaselineCategory; byMonth: number[] }[];
  totalInterest: number;
}

/** Everything about a scenario that doesn't depend on chance, laid out month by month. */
function plan(baseline: Baseline, changes: readonly Change[], horizon: number): Plan {
  const months = monthRange(baseline.startMonth, shiftMonth(baseline.startMonth, horizon - 1));
  const index = new Map(months.map((m, i) => [m, i]));
  const fixed = months.map(() => ({ income: baseline.irregularIncome, spending: 0, events: 0, loanPayments: 0, newDebt: 0 }));
  const inRange = (m: MonthKey, from: MonthKey, to: MonthKey | null) => m >= from && (to === null || m <= to);

  for (const s of baseline.schedules) {
    for (const m of s.months) {
      const i = index.get(m);
      if (i === undefined) continue;
      let amount = s.amount;
      for (const c of changes) {
        if (c.kind === "adjust_schedule" && c.scheduleId === s.id && m >= c.startMonth) amount = Math.round(amount * (1 + c.percent / 100));
        if (c.kind === "pause_schedule" && c.scheduleId === s.id && inRange(m, c.startMonth, c.endMonth)) amount = 0;
      }
      if (amount > 0) fixed[i].income += amount;
      else fixed[i].spending -= amount;
    }
  }

  let totalInterest = 0;
  for (const c of changes) {
    if (c.kind === "one_off") {
      const i = index.get(c.month);
      if (i !== undefined) fixed[i].events += c.amount;
    } else if (c.kind === "recurring") {
      months.forEach((m, i) => {
        if (!inRange(m, c.startMonth, c.endMonth)) return;
        if (c.monthlyAmount > 0) fixed[i].income += c.monthlyAmount;
        else fixed[i].spending -= c.monthlyAmount;
      });
    } else if (c.kind === "loan") {
      const schedule = amortise({ principal: c.principal, aprBps: c.aprBps, termMonths: c.termMonths });
      const start = index.get(c.startMonth);
      // The money arrives (and is spent) in the start month; payments begin the month after.
      if (start !== undefined) fixed[start].events += c.principal - c.purchase;
      const firstPayment = shiftMonth(c.startMonth, 1);
      months.forEach((m, i) => {
        if (m < c.startMonth) return;
        const paid = schedule.months.filter((p) => shiftMonth(firstPayment, p.n - 1) <= m);
        const due = schedule.months.find((p) => shiftMonth(firstPayment, p.n - 1) === m);
        if (due) {
          fixed[i].loanPayments += due.payment;
          totalInterest += due.interest;
        }
        fixed[i].newDebt += paid.length > 0 ? paid[paid.length - 1].balance : c.principal;
      });
    }
  }

  const factors = baseline.categories.map((category) => ({
    category,
    byMonth: months.map((m) =>
      changes.reduce((f, c) => (c.kind === "category_change" && c.categoryId === category.id && m >= c.startMonth ? f * (1 + c.percent / 100) : f), 1),
    ),
  }));

  return { months, fixed, factors, totalInterest };
}

function walk(baseline: Baseline, p: Plan, spendFor: (f: Plan["factors"][number], i: number) => number): MonthRow[] {
  let cash = baseline.cash;
  return p.months.map((month, i) => {
    const f = p.fixed[i];
    const variable = p.factors.reduce((s, factor) => s + spendFor(factor, i), 0);
    const spending = f.spending + variable;
    cash += f.income - spending + f.events - f.loanPayments;
    return {
      month,
      income: f.income,
      spending,
      events: f.events,
      loanPayments: f.loanPayments,
      cash,
      newDebt: f.newDebt,
      netWorth: cash + baseline.investments + baseline.loans - f.newDebt,
    };
  });
}

/** The expected path: variable spending at its average every month. */
export function project(baseline: Baseline, changes: readonly Change[], horizon: number): Projection {
  const p = plan(baseline, changes, horizon);
  return { rows: walk(baseline, p, (f, i) => Math.round(f.category.mean * f.byMonth[i])), totalInterest: p.totalInterest };
}

export interface Band {
  month: MonthKey;
  p10: number;
  p50: number;
  p90: number;
}

export interface Simulation {
  runs: number;
  bands: Band[];
  /** Share of runs in which cash went below zero at some point. */
  shortfallChance: number;
}

/** A normal draw (Box–Muller) from a seeded generator. */
function normal(rng: Rng): number {
  const u = Math.max(rng.next(), Number.EPSILON);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next());
}

/**
 * Runs the scenario `runs` times with variable spending drawn from each
 * category's own spread (never below zero), and reports percentiles of cash
 * per month. Seeded: the same inputs always give the same answer.
 */
export function simulate(baseline: Baseline, changes: readonly Change[], horizon: number, runs = 500, seed = 1): Simulation {
  const p = plan(baseline, changes, horizon);
  const rng = new Rng(seed);
  const cashByMonth: number[][] = p.months.map(() => []);
  let shortfalls = 0;
  for (let r = 0; r < runs; r++) {
    const rows = walk(baseline, p, (f, i) => Math.max(0, Math.round((f.category.mean + f.category.sd * normal(rng)) * f.byMonth[i])));
    rows.forEach((row, i) => cashByMonth[i].push(row.cash));
    if (rows.some((row) => row.cash < 0)) shortfalls++;
  }
  const pick = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
  return {
    runs,
    shortfallChance: shortfalls / runs,
    bands: p.months.map((month, i) => {
      const sorted = cashByMonth[i].sort((a, b) => a - b);
      return { month, p10: pick(sorted, 0.1), p50: pick(sorted, 0.5), p90: pick(sorted, 0.9) };
    }),
  };
}

/* ---------- Summary ---------- */

export interface ScenarioSummary {
  endCash: number;
  endNetWorth: number;
  lowestCash: number;
  lowestMonth: MonthKey;
  /** The first month cash goes below zero on the expected path, or null. */
  firstShortfall: MonthKey | null;
  totalInterest: number;
}

export function summarize(projection: Projection): ScenarioSummary {
  const rows = projection.rows;
  const last = rows[rows.length - 1];
  const lowest = rows.reduce((lo, r) => (r.cash < lo.cash ? r : lo), rows[0]);
  return {
    endCash: last.cash,
    endNetWorth: last.netWorth,
    lowestCash: lowest.cash,
    lowestMonth: lowest.month,
    firstShortfall: rows.find((r) => r.cash < 0)?.month ?? null,
    totalInterest: projection.totalInterest,
  };
}

/* ---------- Templates ---------- */

export const TEMPLATES = {
  car_loan: "Take a car loan",
  rent_up: "Rent goes up 8%",
  cut_dining: "Cut dining out by 25%",
  income_gap: "Three months without a paycheck",
} as const;

export type TemplateId = keyof typeof TEMPLATES;

/** Ready-made changes for a template, fitted to this household's own schedules and categories. */
export function templateChanges(id: TemplateId, baseline: Baseline, newId: () => string): Change[] {
  const in2 = shiftMonth(baseline.startMonth, 1);
  const biggest = (sign: 1 | -1, match?: RegExp) =>
    [...baseline.schedules].filter((s) => Math.sign(s.amount) === sign && (!match || match.test(s.name))).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
  switch (id) {
    case "car_loan":
      return [{ id: newId(), kind: "loan", label: "Car loan", principal: 15_000_00, aprBps: 790, termMonths: 60, startMonth: in2, purchase: 18_000_00 }];
    case "rent_up": {
      const rent = biggest(-1, /rent|apartment|mortgage|landlord/i) ?? biggest(-1);
      return rent ? [{ id: newId(), kind: "adjust_schedule", scheduleId: rent.id, percent: 8, startMonth: shiftMonth(baseline.startMonth, 2) }] : [];
    }
    case "cut_dining": {
      const dining = baseline.categories.find((c) => /dining|restaurant|takeaway|eating out/i.test(c.name)) ?? baseline.categories[0];
      return dining ? [{ id: newId(), kind: "category_change", categoryId: dining.id, percent: -25, startMonth: baseline.startMonth }] : [];
    }
    case "income_gap": {
      const pay = biggest(1);
      return pay ? [{ id: newId(), kind: "pause_schedule", scheduleId: pay.id, startMonth: in2, endMonth: shiftMonth(in2, 2) }] : [];
    }
  }
}

/** Ten words or so describing a change, for lists. */
export function describeScenarioChange(c: Change, baseline: Baseline, format: (minor: number) => string): string {
  const scheduleName = (id: string) => baseline.schedules.find((s) => s.id === id)?.name ?? "a removed schedule";
  const categoryName = (id: string) => baseline.categories.find((s) => s.id === id)?.name ?? "a category";
  const pct = (p: number) => `${p > 0 ? "+" : ""}${p}%`;
  switch (c.kind) {
    case "one_off":
      return `${c.label}: ${format(c.amount)} in ${c.month}`;
    case "recurring":
      return `${c.label}: ${format(c.monthlyAmount)} a month from ${c.startMonth}${c.endMonth ? ` to ${c.endMonth}` : ""}`;
    case "adjust_schedule":
      return `${scheduleName(c.scheduleId)} ${pct(c.percent)} from ${c.startMonth}`;
    case "pause_schedule":
      return `${scheduleName(c.scheduleId)} stops from ${c.startMonth}${c.endMonth ? ` until ${c.endMonth}` : ""}`;
    case "category_change":
      return `${categoryName(c.categoryId)} ${pct(c.percent)} from ${c.startMonth}`;
    case "loan":
      return `${c.label}: borrow ${format(c.principal)} at ${(c.aprBps / 100).toFixed(2)}% over ${c.termMonths} months from ${c.startMonth}`;
  }
}
