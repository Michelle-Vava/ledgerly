import { parseISODate, type ISODate } from "./dates";

const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * "2026-11-26" -> "Nov 26, 2026". Formats in UTC because ISO dates carry no
 * time zone; formatting in local time could show the previous day.
 */
export function formatDisplayDate(date: ISODate): string {
  const { year, month, day } = parseISODate(date);
  return shortDate.format(new Date(Date.UTC(year, month - 1, day)));
}
