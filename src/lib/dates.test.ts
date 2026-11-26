import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  compareDates,
  dayOfWeek,
  daysInMonth,
  diffDays,
  eachMonth,
  endOfMonth,
  isBetween,
  isISODate,
  monthKey,
  parseISODate,
  startOfMonth,
  todayISO,
} from "./dates";

describe("validation", () => {
  it("accepts only real calendar dates", () => {
    expect(isISODate("2024-02-29")).toBe(true);
    expect(isISODate("2026-02-29")).toBe(false);
    expect(isISODate("2026-13-01")).toBe(false);
    expect(isISODate("2026-04-31")).toBe(false);
    expect(isISODate("26-01-01")).toBe(false);
    expect(isISODate("2026-1-1")).toBe(false);
    expect(isISODate(20260101)).toBe(false);
    expect(() => parseISODate("not a date")).toThrow(RangeError);
  });

  it("knows month lengths, including leap years", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2026, 12)).toBe(31);
  });
});

describe("arithmetic", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDays("2026-03-28", 7)).toBe("2026-04-04");
  });

  it("adds months, clamping to shorter months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addMonths("2024-02-29", 12)).toBe("2025-02-28");
    expect(addMonths("2026-03-31", -13)).toBe("2025-02-28");
  });

  it("returns to the anchor day after a short month", () => {
    expect(addMonths("2026-02-28", 1, 31)).toBe("2026-03-31");
    expect(addMonths("2026-03-31", 1, 31)).toBe("2026-04-30");
  });

  it("measures distance in whole days", () => {
    expect(diffDays("2026-01-01", "2026-03-01")).toBe(59);
    expect(diffDays("2026-03-01", "2026-01-01")).toBe(-59);
    expect(diffDays("2026-03-07", "2026-03-09")).toBe(2);
  });
});

describe("helpers", () => {
  it("compares by calendar order", () => {
    expect(compareDates("2025-12-31", "2026-01-01")).toBe(-1);
    expect(compareDates("2026-01-01", "2026-01-01")).toBe(0);
    expect(isBetween("2026-01-15", "2026-01-01", "2026-01-31")).toBe(true);
    expect(isBetween("2026-02-01", "2026-01-01", "2026-01-31")).toBe(false);
  });

  it("finds the weekday", () => {
    expect(dayOfWeek("2026-01-01")).toBe(4); // Thursday
    expect(dayOfWeek("2026-11-26")).toBe(4); // Thursday
    expect(dayOfWeek("2026-11-29")).toBe(0); // Sunday
  });

  it("works with months", () => {
    expect(monthKey("2026-03-14")).toBe("2026-03");
    expect(startOfMonth("2026-03-14")).toBe("2026-03-01");
    expect(endOfMonth("2024-02-10")).toBe("2024-02-29");
    expect(eachMonth("2025-11-15", "2026-02-01")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(eachMonth("2026-05-31", "2026-05-01")).toEqual(["2026-05"]);
  });

  it("reads today from local time, not UTC", () => {
    expect(todayISO(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(todayISO(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
  });
});
