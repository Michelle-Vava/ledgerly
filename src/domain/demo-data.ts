/**
 * Generates a believable but entirely fictional household ledger.
 *
 * Every payee, employer and institution name here is made up. The output
 * depends only on the options, so the same seed always produces exactly the
 * same accounts and transactions. Tests and screenshots rely on that.
 */
import {
  addDays,
  addMonths,
  compareDates,
  dayOfWeek,
  daysInMonth,
  parseISODate,
  type ISODate,
} from "@/lib/dates";
import { Rng } from "@/lib/random";
import { defaultCategories } from "./default-categories";
import type { Account, Category, Transaction, TransactionStatus } from "./types";

export interface DemoDataOptions {
  seed?: number;
  /** First day of generated activity. Defaults to 2025-06-01. */
  start?: ISODate;
  /** Last day of generated activity. Defaults to 2026-11-30. */
  end?: ISODate;
}

export interface DemoData {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
}

export const DEMO_ACCOUNT_IDS = {
  checking: "acc_checking",
  savings: "acc_savings",
  card: "acc_card",
  cash: "acc_cash",
} as const;

const GROCERS = ["Green Basket Market", "Corner Pantry", "Harvest Lane Grocers", "Fresh Fields Co-op"];
const RESTAURANTS = ["Blue Door Diner", "Noodle Theory", "Pepper & Thyme", "Slice Republic", "Taco Tidepool"];
const CAFES = ["Daily Grind Cafe", "Bean There", "Kettle & Crumb"];
const FUEL = ["Quickstop Fuel", "Ridgeway Gas"];
const SHOPS = ["Hearth & Home Goods", "Paper Lantern Books", "Northgate Outfitters", "Pixel Parade Electronics"];
const ENTERTAINMENT = ["Starlight Cinema", "Riverside Bowling", "Gallery Nine"];

const SALARY = 2_180_00;
const RENT = 1_450_00;
/** Moved to savings every payday. */
const SAVINGS_TRANSFER = 400_00;
/** Cash level below which the household visits an ATM. */
const ATM_THRESHOLD = 25_00;
const ATM_AMOUNTS = [60_00, 80_00, 100_00];
/** Savings interest, 4% a year expressed as basis points. */
const SAVINGS_RATE_BPS = 400;

/**
 * Monthly budgets for the demo household, one set per month in the range.
 * Some are deliberately tight (groceries, dining) so the budget page shows
 * every state: comfortably under, nearly used up, and over.
 */
export const DEMO_BUDGETS: Record<string, number> = {
  cat_rent: 1_450_00,
  cat_utilities: 120_00,
  cat_internet: 65_00,
  cat_phone: 45_00,
  cat_groceries: 750_00,
  cat_dining: 300_00,
  cat_coffee: 50_00,
  cat_fuel: 150_00,
  cat_transit: 90_00,
  cat_subscriptions: 16_00,
  cat_fitness: 39_00,
  cat_shopping: 150_00,
  cat_entertainment: 50_00,
};

/** Categories whose leftover money carries into the next month in the demo. */
export const DEMO_ROLLOVER_CATEGORIES = ["cat_groceries", "cat_shopping"] as const;

export function generateDemoBudgets(options: Pick<DemoDataOptions, "start" | "end"> = {}): { month: string; categoryId: string; amount: number }[] {
  const start = (options.start ?? "2025-06-01").slice(0, 7);
  const end = (options.end ?? "2026-11-30").slice(0, 7);
  const rows: { month: string; categoryId: string; amount: number }[] = [];
  for (let date = `${start}-01`; date.slice(0, 7) <= end; date = addMonths(date, 1)) {
    for (const [categoryId, amount] of Object.entries(DEMO_BUDGETS)) rows.push({ month: date.slice(0, 7), categoryId, amount });
  }
  return rows;
}

export function generateDemoData(options: DemoDataOptions = {}): DemoData {
  const seed = options.seed ?? 20250601;
  const start = options.start ?? "2025-06-01";
  const end = options.end ?? "2026-11-30";
  parseISODate(start);
  parseISODate(end);
  if (compareDates(start, end) > 0) {
    throw new RangeError(`start (${start}) must not be after end (${end})`);
  }

  const rng = new Rng(seed);
  const createdAt = `${start}T09:00:00.000Z`;
  const ids = DEMO_ACCOUNT_IDS;

  const accounts: Account[] = [
    {
      id: ids.checking,
      name: "Everyday Checking",
      type: "checking",
      currency: "USD",
      openingBalance: 2_450_00,
      openingDate: start,
      institution: "Harbor Federal Credit Union",
      archived: false,
      createdAt,
    },
    {
      id: ids.savings,
      name: "Rainy Day Savings",
      type: "savings",
      currency: "USD",
      openingBalance: 8_000_00,
      openingDate: start,
      institution: "Harbor Federal Credit Union",
      archived: false,
      createdAt,
    },
    {
      id: ids.card,
      name: "Rewards Card",
      type: "credit_card",
      currency: "USD",
      openingBalance: 0,
      openingDate: start,
      institution: "Summit Ridge Bank",
      archived: false,
      createdAt,
    },
    {
      id: ids.cash,
      name: "Wallet",
      type: "cash",
      currency: "USD",
      openingBalance: 60_00,
      openingDate: start,
      institution: null,
      archived: false,
      createdAt,
    },
  ];
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const balances = new Map(accounts.map((a) => [a.id, a.openingBalance]));
  const transactions: Transaction[] = [];

  // The last few days are still pending, like a real bank feed.
  const pendingAfter = addDays(end, -3);
  const statusFor = (date: ISODate): TransactionStatus =>
    compareDates(date, pendingAfter) > 0 ? "pending" : "cleared";

  let txCount = 0;
  let transferCount = 0;
  let pendingRefunds: { date: ISODate; amount: number; shop: string }[] = [];

  const emit = (
    accountId: string,
    date: ISODate,
    amount: number,
    payee: string,
    categoryId: string | null,
    memo = "",
    transferGroupId: string | null = null,
  ): void => {
    txCount += 1;
    transactions.push({
      id: `tx_${String(txCount).padStart(6, "0")}`,
      accountId,
      date,
      amount,
      payee,
      memo,
      categoryId,
      splits: [],
      status: statusFor(date),
      transferGroupId,
      createdAt: `${date}T12:00:00.000Z`,
    });
    balances.set(accountId, (balances.get(accountId) ?? 0) + amount);
  };

  const transfer = (from: string, to: string, amount: number, date: ISODate, memo: string): void => {
    if (amount <= 0) return;
    transferCount += 1;
    const group = `trf_${String(transferCount).padStart(5, "0")}`;
    emit(from, date, -amount, `Transfer to ${accountNames.get(to)}`, null, memo, group);
    emit(to, date, amount, `Transfer from ${accountNames.get(from)}`, null, memo, group);
  };

  const balance = (accountId: string): number => balances.get(accountId) ?? 0;

  // Paid every other Friday, starting with the first Friday on or after `start`.
  let payday = start;
  while (dayOfWeek(payday) !== 5) payday = addDays(payday, 1);
  let nextFuel = addDays(start, rng.int(0, 6));

  for (let date = start; compareDates(date, end) <= 0; date = addDays(date, 1)) {
    const { year, month, day } = parseISODate(date);
    const weekday = dayOfWeek(date);
    const weekend = weekday === 0 || weekday === 6;

    /* --- Fixed schedule --- */

    if (date === payday) {
      emit(ids.checking, date, SALARY, "Fernleaf Studio Payroll", "cat_salary", "Direct deposit");
      transfer(ids.checking, ids.savings, SAVINGS_TRANSFER, date, "Savings plan");
      payday = addDays(payday, 14);
    }
    if (day === 1) emit(ids.checking, date, -RENT, "Maple Court Apartments", "cat_rent", "Monthly rent");
    // Top up the wallet at an ATM when it runs low, like people actually do.
    if (balance(ids.cash) < ATM_THRESHOLD && rng.chance(0.5)) {
      transfer(ids.checking, ids.cash, rng.pick(ATM_AMOUNTS), date, "ATM withdrawal");
    }
    if (day === 3) emit(ids.card, date, -15_49, "StreamBox", "cat_subscriptions");
    if (day === 5) emit(ids.checking, date, -39_00, "Ironworks Gym", "cat_fitness");
    if (day === 8) emit(ids.card, date, -45_00, "Lumen Mobile", "cat_phone");
    if (day === 12) emit(ids.card, date, -90_00, "Metro Transit Authority", "cat_transit", "Monthly pass");
    if (day === 15) {
      // Electricity costs more in winter and summer.
      const [lo, hi] = month === 12 || month <= 2 ? [120_00, 165_00] : month >= 6 && month <= 8 ? [95_00, 140_00] : [55_00, 90_00];
      emit(ids.checking, date, -rng.int(lo, hi), "Cedar Valley Power", "cat_utilities");
    }
    if (day === 20) emit(ids.card, date, -65_00, "Bytewave Internet", "cat_internet");
    if (day === 25) {
      // Pay the card's full balance from checking.
      const owed = -balance(ids.card);
      transfer(ids.checking, ids.card, owed, date, "Card payment");
    }
    if (day === daysInMonth(year, month)) {
      const interest = Math.round((balance(ids.savings) * SAVINGS_RATE_BPS) / 10_000 / 12);
      if (interest > 0) {
        emit(ids.savings, date, interest, "Harbor Federal Credit Union", "cat_interest", "Interest paid");
      }
    }

    /* --- Everyday spending --- */

    if (rng.chance(weekend ? 0.45 : 0.18)) {
      emit(ids.card, date, -rng.int(35_00, 160_00), rng.pick(GROCERS), "cat_groceries");
    }
    if (rng.chance(weekday === 5 || weekday === 6 ? 0.5 : 0.2)) {
      emit(ids.card, date, -rng.int(12_00, 65_00), rng.pick(RESTAURANTS), "cat_dining");
    }
    if (rng.chance(0.3)) {
      const price = rng.int(3_50, 6_25);
      const cafe = rng.pick(CAFES);
      if (balance(ids.cash) >= price) emit(ids.cash, date, -price, cafe, "cat_coffee");
    }
    if (date === nextFuel) {
      emit(ids.card, date, -rng.int(30_00, 62_00), rng.pick(FUEL), "cat_fuel");
      nextFuel = addDays(date, rng.int(8, 11));
    }
    if (rng.chance(0.06)) {
      const shop = rng.pick(SHOPS);
      const amount = rng.int(20_00, 180_00);
      emit(ids.card, date, -amount, shop, "cat_shopping");
      // Now and then something goes back to the store a few days later.
      if (rng.chance(0.15)) {
        const refundDate = addDays(date, rng.int(3, 10));
        if (compareDates(refundDate, end) <= 0) {
          pendingRefunds.push({ date: refundDate, amount, shop });
        }
      }
    }
    if (rng.chance(weekend ? 0.08 : 0.02)) {
      emit(ids.card, date, -rng.int(15_00, 60_00), rng.pick(ENTERTAINMENT), "cat_entertainment");
    }

    for (const refund of pendingRefunds) {
      if (refund.date === date) {
        emit(ids.card, date, refund.amount, refund.shop, "cat_shopping", "Refund");
      }
    }
    pendingRefunds = pendingRefunds.filter((r) => r.date !== date);
  }

  return { accounts, categories: defaultCategories(), transactions };
}
