/**
 * Calendar dates as plain "YYYY-MM-DD" strings.
 *
 * Bank transactions happen on a day, not at an instant. Storing them as
 * JavaScript Dates invites time-zone bugs, where a purchase on the 1st shows
 * up on the 31st for someone west of UTC. All arithmetic here is done in UTC
 * on the calendar parts, so results never depend on the machine's zone.
 *
 * Because the format is zero-padded, plain string comparison sorts dates
 * correctly.
 */

export type ISODate = string;

export interface DateParts {
  year: number;
  /** 1 to 12 */
  month: number;
  /** 1 to 31 */
  day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function daysInMonth(year: number, month: number): number {
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function partsOrNull(value: string): DateParts | null {
  const m = ISO_DATE.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function isISODate(value: unknown): value is ISODate {
  return typeof value === "string" && partsOrNull(value) !== null;
}

export function parseISODate(value: string): DateParts {
  const parts = partsOrNull(value);
  if (!parts) throw new RangeError(`Invalid date "${value}", expected YYYY-MM-DD`);
  return parts;
}

export function formatISODate(year: number, month: number, day: number): ISODate {
  const s = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (!isISODate(s)) throw new RangeError(`Invalid date parts ${year}-${month}-${day}`);
  return s;
}

function toUTCms(date: ISODate): number {
  const { year, month, day } = parseISODate(date);
  return Date.UTC(year, month - 1, day);
}

function fromUTCms(ms: number): ISODate {
  const d = new Date(ms);
  return formatISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function addDays(date: ISODate, days: number): ISODate {
  if (!Number.isInteger(days)) throw new RangeError(`days must be an integer, got ${days}`);
  return fromUTCms(toUTCms(date) + days * MS_PER_DAY);
}

/**
 * Adds calendar months, clamping to the end of shorter months.
 * Pass `anchorDay` to keep a schedule on its intended day: a bill due on
 * the 31st lands on Feb 28 and then goes back to Mar 31, instead of
 * drifting to the 28th forever.
 *
 *   addMonths("2026-01-31", 1)      -> "2026-02-28"
 *   addMonths("2026-02-28", 1, 31)  -> "2026-03-31"
 */
export function addMonths(date: ISODate, months: number, anchorDay?: number): ISODate {
  if (!Number.isInteger(months)) throw new RangeError(`months must be an integer, got ${months}`);
  const { year, month, day } = parseISODate(date);
  const index = year * 12 + (month - 1) + months;
  const newYear = Math.floor(index / 12);
  const newMonth = (((index % 12) + 12) % 12) + 1;
  const wanted = anchorDay ?? day;
  return formatISODate(newYear, newMonth, Math.min(wanted, daysInMonth(newYear, newMonth)));
}

export function compareDates(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((toUTCms(to) - toUTCms(from)) / MS_PER_DAY);
}

/** 0 = Sunday ... 6 = Saturday */
export function dayOfWeek(date: ISODate): number {
  return new Date(toUTCms(date)).getUTCDay();
}

/** "2026-03-14" -> "2026-03" */
export function monthKey(date: ISODate): string {
  parseISODate(date);
  return date.slice(0, 7);
}

export function startOfMonth(date: ISODate): ISODate {
  const { year, month } = parseISODate(date);
  return formatISODate(year, month, 1);
}

export function endOfMonth(date: ISODate): ISODate {
  const { year, month } = parseISODate(date);
  return formatISODate(year, month, daysInMonth(year, month));
}

/** Month keys from the month of `from` through the month of `to`, inclusive. */
export function eachMonth(from: ISODate, to: ISODate): string[] {
  const keys: string[] = [];
  let cursor = startOfMonth(from);
  const last = startOfMonth(to);
  while (compareDates(cursor, last) <= 0) {
    keys.push(monthKey(cursor));
    cursor = addMonths(cursor, 1);
  }
  return keys;
}

export function isBetween(date: ISODate, from: ISODate, to: ISODate): boolean {
  return compareDates(date, from) >= 0 && compareDates(date, to) <= 0;
}

/** Today's calendar date in the local time zone of `now`. */
export function todayISO(now: Date = new Date()): ISODate {
  return formatISODate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
