/**
 * Recurring schedules: when things are due, what is overdue, whether a bill
 * was already paid, how balances will look, and which payments in the
 * history look like they repeat.
 */
import { addDays, addMonths, compareDates, dayOfWeek, diffDays, isISODate, parseISODate, type ISODate } from "@/lib/dates";
import { parseAmount, toDecimalString, type CurrencyCode } from "@/lib/money";
import type {
  Account,
  Category,
  RecurrenceUnit,
  RecurringSchedule,
  ScheduleKind,
  Transaction,
  WeekendRule,
} from "./types";
import { RECURRENCE_UNITS, SCHEDULE_KINDS, WEEKEND_RULES } from "./types";
import type { TransactionFormValues } from "./transaction-form";

/* ---------- Dates ---------- */

/**
 * The calendar date of occurrence `n`, before any weekend adjustment.
 * Always computed from the start date, never from the previous occurrence,
 * so a bill on the 31st lands on Feb 28 and then goes back to Mar 31.
 */
export function nominalDate(s: Pick<RecurringSchedule, "startDate" | "unit" | "interval">, n: number): ISODate {
  const steps = n * s.interval;
  switch (s.unit) {
    case "day":
      return addDays(s.startDate, steps);
    case "week":
      return addDays(s.startDate, steps * 7);
    case "month":
      return addMonths(s.startDate, steps, parseISODate(s.startDate).day);
    case "year":
      return addMonths(s.startDate, steps * 12, parseISODate(s.startDate).day);
  }
}

/** Moves a Saturday or Sunday to the Friday before or the Monday after. */
export function adjustForWeekend(date: ISODate, rule: WeekendRule): ISODate {
  if (rule === "none") return date;
  const dow = dayOfWeek(date);
  if (dow === 6) return addDays(date, rule === "before" ? -1 : 2);
  if (dow === 0) return addDays(date, rule === "before" ? -2 : 1);
  return date;
}

export interface Occurrence {
  scheduleId: string;
  index: number;
  /** The date it would fall on without weekend adjustment. */
  nominal: ISODate;
  /** The date it is actually due. */
  due: ISODate;
}

/** Occurrence `n`, or null if it falls after the end date. */
export function occurrence(s: RecurringSchedule, n: number): Occurrence | null {
  const nominal = nominalDate(s, n);
  if (s.endDate !== null && compareDates(nominal, s.endDate) > 0) return null;
  return { scheduleId: s.id, index: n, nominal, due: adjustForWeekend(nominal, s.weekendRule) };
}

/** True once every occurrence up to the end date has been handled. */
export function isFinished(s: RecurringSchedule): boolean {
  return occurrence(s, s.nextIndex) === null;
}

/** Unhandled occurrences due on or before `until`, oldest first (capped, to be safe). */
export function pendingOccurrences(s: RecurringSchedule, until: ISODate, limit = 400): Occurrence[] {
  const out: Occurrence[] = [];
  for (let n = s.nextIndex; out.length < limit; n++) {
    const occ = occurrence(s, n);
    if (!occ || compareDates(occ.due, until) > 0) break;
    out.push(occ);
  }
  return out;
}

/** The next unhandled occurrence, however far away, or null when finished. */
export function nextOccurrence(s: RecurringSchedule): Occurrence | null {
  return occurrence(s, s.nextIndex);
}

const ORDINAL = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
};
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Every month on the 1st", "Every 2 weeks on Friday", "Every year on Mar 14" */
export function describeFrequency(s: Pick<RecurringSchedule, "unit" | "interval" | "startDate" | "weekendRule">): string {
  const { month, day } = parseISODate(s.startDate);
  const every = s.interval === 1 ? `Every ${s.unit}` : `Every ${s.interval} ${s.unit}s`;
  let when = "";
  if (s.unit === "week") when = ` on ${WEEKDAYS[dayOfWeek(s.startDate)]}`;
  if (s.unit === "month") when = day >= 29 ? ` on the ${ORDINAL(day)} (or last day)` : ` on the ${ORDINAL(day)}`;
  if (s.unit === "year") when = ` on ${MONTHS[month - 1]} ${day}`;
  const weekend = s.weekendRule === "before" ? ", earlier if on a weekend" : s.weekendRule === "after" ? ", later if on a weekend" : "";
  return `${every}${when}${weekend}`;
}

/* ---------- Validation ---------- */

export interface ScheduleInput {
  name: string;
  kind: string;
  accountId: string;
  toAccountId: string;
  amount: string;
  categoryId: string;
  memo: string;
  unit: string;
  interval: string;
  startDate: string;
  endDate: string;
  weekendRule: string;
}

export type ScheduleErrors = Partial<Record<keyof ScheduleInput | "form", string>>;

export type ValidSchedule = Omit<RecurringSchedule, "id" | "nextIndex" | "createdAt">;

export function validateScheduleInput(
  input: ScheduleInput,
  ctx: { accounts: ReadonlyMap<string, Account>; categories: ReadonlyMap<string, Category> },
): { ok: true; value: ValidSchedule } | { ok: false; errors: ScheduleErrors } {
  const errors: ScheduleErrors = {};
  const name = input.name.trim();
  const kind = (SCHEDULE_KINDS as readonly string[]).includes(input.kind) ? (input.kind as ScheduleKind) : null;
  const unit = (RECURRENCE_UNITS as readonly string[]).includes(input.unit) ? (input.unit as RecurrenceUnit) : null;
  const weekendRule = (WEEKEND_RULES as readonly string[]).includes(input.weekendRule) ? (input.weekendRule as WeekendRule) : "none";
  const account = ctx.accounts.get(input.accountId);
  const to = ctx.accounts.get(input.toAccountId);

  if (!kind) errors.kind = "Choose expense, income or transfer.";
  if (kind !== "transfer" && name === "") errors.name = "Enter a name, e.g. Rent.";
  if (name.length > 80) errors.name = "Keep the name under 80 characters.";
  if (!account) errors.accountId = "Choose an account.";
  if (kind === "transfer") {
    if (!to) errors.toAccountId = "Choose the account the money goes to.";
    else if (to.id === account?.id) errors.toAccountId = "Pick a different account.";
    else if (account && to.currency !== account.currency) errors.toAccountId = "Transfers between currencies are not supported yet.";
  }

  const amount = account ? parseAmount(input.amount, account.currency) : null;
  if (account && (amount === null || amount <= 0)) errors.amount = "Enter an amount greater than zero.";

  if (!unit) errors.unit = "Choose how often.";
  const interval = Number(input.interval);
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) errors.interval = "Use a whole number from 1 to 365.";

  if (!isISODate(input.startDate)) errors.startDate = "Enter the first due date.";
  else if (account && compareDates(input.startDate, account.openingDate) < 0) errors.startDate = `${account.name} opened on ${account.openingDate}.`;
  const endDate = input.endDate.trim() === "" ? null : input.endDate.trim();
  if (endDate !== null) {
    if (!isISODate(endDate)) errors.endDate = "Enter a valid end date or leave it blank.";
    else if (isISODate(input.startDate) && compareDates(endDate, input.startDate) < 0) errors.endDate = "The end date is before the first due date.";
  }

  let categoryId: string | null = null;
  if (kind !== "transfer" && input.categoryId !== "") {
    if (ctx.categories.has(input.categoryId)) categoryId = input.categoryId;
    else errors.categoryId = "That category no longer exists.";
  }

  if (Object.keys(errors).length > 0 || !kind || !unit || !account || amount === null) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: kind === "transfer" && name === "" ? `Transfer to ${to!.name}` : name,
      kind,
      accountId: account.id,
      toAccountId: kind === "transfer" ? to!.id : null,
      amount,
      categoryId,
      memo: input.memo.trim(),
      unit,
      interval,
      startDate: input.startDate,
      endDate,
      weekendRule,
    },
  };
}

/* ---------- Posting ---------- */

/**
 * Form values for entering one occurrence. Going through the transaction
 * form's builder means a posted bill obeys exactly the same rules as one
 * typed in by hand.
 */
export function occurrenceFormValues(s: RecurringSchedule, occ: Occurrence, currency: CurrencyCode): TransactionFormValues {
  const amount = toDecimalString(s.amount, currency);
  return {
    kind: s.kind,
    accountId: s.accountId,
    toAccountId: s.toAccountId ?? "",
    date: occ.due,
    payee: s.name,
    memo: s.memo,
    amount,
    categoryId: s.categoryId ?? "",
    status: "cleared",
    splits: [],
  };
}

/** Signed effect of one occurrence on an account (0 if it does not touch it). */
export function effectOn(s: RecurringSchedule, accountId: string): number {
  if (s.kind === "transfer") {
    if (s.accountId === accountId) return -s.amount;
    if (s.toAccountId === accountId) return s.amount;
    return 0;
  }
  if (s.accountId !== accountId) return 0;
  return s.kind === "expense" ? -s.amount : s.amount;
}

/* ---------- Matching payments already entered ---------- */

export const MATCH_WINDOW_DAYS = 4;
/** Bills like electricity vary; accept amounts within this share of the usual one. */
export const MATCH_AMOUNT_TOLERANCE = 0.1;

const normalize = (s: string) => s.toLocaleLowerCase("en").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A transaction already in the ledger that looks like this occurrence was
 * paid: same account and direction, a similar amount, a similar payee,
 * within a few days of the due date. The closest date wins.
 */
export function findLikelyPayment(
  s: RecurringSchedule,
  occ: Occurrence,
  transactions: readonly Transaction[],
  alreadyClaimed: ReadonlySet<string> = new Set(),
): Transaction | null {
  const name = normalize(s.name);
  const wanted = s.kind === "expense" ? -s.amount : s.amount;
  let best: { tx: Transaction; distance: number } | null = null;
  for (const tx of transactions) {
    if (alreadyClaimed.has(tx.id) || tx.accountId !== s.accountId) continue;
    if (s.kind === "transfer" ? tx.transferGroupId === null : tx.transferGroupId !== null) continue;
    if (Math.sign(tx.amount) !== Math.sign(s.kind === "transfer" ? -1 : wanted)) continue;
    const target = s.kind === "transfer" ? s.amount : Math.abs(wanted);
    if (Math.abs(Math.abs(tx.amount) - target) > target * MATCH_AMOUNT_TOLERANCE) continue;
    const distance = Math.abs(diffDays(occ.due, tx.date));
    if (distance > MATCH_WINDOW_DAYS) continue;
    const payee = normalize(tx.payee);
    if (s.kind !== "transfer" && !(payee.includes(name) || name.includes(payee))) continue;
    if (!best || distance < best.distance) best = { tx, distance };
  }
  return best?.tx ?? null;
}

/* ---------- Forecast ---------- */

export interface AccountForecast {
  accountId: string;
  today: number;
  /** Lowest projected balance in the window, and when it happens. */
  lowest: number;
  lowestOn: ISODate;
  end: number;
  /** Projected to drop below zero (for liabilities: owe more than now is normal, so never flagged). */
  goesNegative: boolean;
}

/**
 * Projects each account's balance forward through every unhandled
 * occurrence up to `today + days`. Overdue items count as happening today,
 * since they still have to be paid.
 */
export function forecastBalances(
  accounts: readonly Account[],
  balances: ReadonlyMap<string, number>,
  schedules: readonly RecurringSchedule[],
  today: ISODate,
  days: number,
  isLiability: (a: Account) => boolean,
): AccountForecast[] {
  const until = addDays(today, days);
  const events: { date: ISODate; schedule: RecurringSchedule }[] = [];
  for (const s of schedules) {
    for (const occ of pendingOccurrences(s, until)) {
      events.push({ date: compareDates(occ.due, today) < 0 ? today : occ.due, schedule: s });
    }
  }
  events.sort((a, b) => compareDates(a.date, b.date));

  return accounts.map((account) => {
    const start = balances.get(account.id) ?? 0;
    let running = start;
    let lowest = start;
    let lowestOn = today;
    for (const e of events) {
      const delta = effectOn(e.schedule, account.id);
      if (delta === 0) continue;
      running += delta;
      if (running < lowest) {
        lowest = running;
        lowestOn = e.date;
      }
    }
    return { accountId: account.id, today: start, lowest, lowestOn, end: running, goesNegative: !isLiability(account) && lowest < 0 };
  });
}

/* ---------- Detecting repeating payments ---------- */

interface Rhythm {
  unit: RecurrenceUnit;
  interval: number;
  min: number;
  max: number;
  /** Typical days between occurrences. */
  days: number;
}

const RHYTHMS: Rhythm[] = [
  { unit: "week", interval: 1, min: 6, max: 8, days: 7 },
  { unit: "week", interval: 2, min: 13, max: 15, days: 14 },
  { unit: "month", interval: 1, min: 27, max: 33, days: 30 },
  { unit: "month", interval: 3, min: 86, max: 96, days: 91 },
  { unit: "year", interval: 1, min: 355, max: 375, days: 365 },
];

export interface ScheduleSuggestion {
  name: string;
  kind: "expense" | "income";
  accountId: string;
  /** Median amount, positive minor units. */
  amount: number;
  amountVaries: boolean;
  categoryId: string | null;
  unit: RecurrenceUnit;
  interval: number;
  lastDate: ISODate;
  count: number;
}

/**
 * Finds payees paid (or paying) on a steady rhythm: at least `minCount`
 * times, with at least 80% of the gaps fitting one rhythm, and still active
 * (the last one within two periods of `today`). Transfers and payees that
 * already have a schedule are left out.
 */
export function detectRecurring(
  transactions: readonly Transaction[],
  schedules: readonly RecurringSchedule[],
  today: ISODate,
  minCount = 3,
): ScheduleSuggestion[] {
  const scheduled = new Set(schedules.map((s) => `${s.accountId}|${normalize(s.name)}`));
  const groups = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (tx.transferGroupId !== null || tx.amount === 0) continue;
    const key = `${tx.accountId}|${normalize(tx.payee)}|${tx.amount < 0 ? "out" : "in"}`;
    groups.set(key, [...(groups.get(key) ?? []), tx]);
  }

  const suggestions: ScheduleSuggestion[] = [];
  for (const [key, txs] of groups) {
    if (txs.length < minCount) continue;
    const [accountId, name] = key.split("|");
    if (scheduled.has(`${accountId}|${name}`)) continue;

    const sorted = [...txs].sort((a, b) => compareDates(a.date, b.date));
    const gaps = sorted.slice(1).map((t, i) => diffDays(sorted[i].date, t.date));
    const rhythm = RHYTHMS.find((r) => gaps.filter((g) => g >= r.min && g <= r.max).length >= Math.ceil(gaps.length * 0.8));
    if (!rhythm) continue;

    const last = sorted[sorted.length - 1];
    if (diffDays(last.date, today) > rhythm.days * 2) continue;

    const amounts = sorted.map((t) => Math.abs(t.amount)).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)];
    const categoryCounts = new Map<string, number>();
    for (const t of sorted) if (t.categoryId) categoryCounts.set(t.categoryId, (categoryCounts.get(t.categoryId) ?? 0) + 1);
    const categoryId = [...categoryCounts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    suggestions.push({
      name: last.payee.trim(),
      kind: last.amount < 0 ? "expense" : "income",
      accountId,
      amount: median,
      amountVaries: amounts[0] !== amounts[amounts.length - 1],
      categoryId,
      unit: rhythm.unit,
      interval: rhythm.interval,
      lastDate: last.date,
      count: sorted.length,
    });
  }
  return suggestions.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Turns a suggestion into a schedule anchored on its last payment, with
 * that payment already counted as handled.
 */
export function scheduleFromSuggestion(s: ScheduleSuggestion): ValidSchedule & { nextIndex: number } {
  return {
    name: s.name,
    kind: s.kind,
    accountId: s.accountId,
    toAccountId: null,
    amount: s.amount,
    categoryId: s.categoryId,
    memo: "",
    unit: s.unit,
    interval: s.interval,
    startDate: s.lastDate,
    endDate: null,
    weekendRule: "none",
    nextIndex: 1,
  };
}
