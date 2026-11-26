import { describe, expect, it } from "vitest";
import {
  allocate,
  formatAmount,
  isCurrencyCode,
  parseAmount,
  splitEvenly,
  sumMinor,
  toDecimalString,
  type CurrencyCode,
} from "./money";
import { Rng } from "./random";

const VALID_USD: [string, number][] = [
    ["12", 1200],
    ["12.3", 1230],
    ["12.30", 1230],
    [".5", 50],
    ["0", 0],
    ["$1,234.56", 123456],
    ["1,234,567.89", 123456789],
    ["-12.30", -1230],
    ["12.30-", -1230],
    ["(12.30)", -1230],
    ["($12.30)", -1230],
    ["+5", 500],
    ["−7.00", -700],
    ["  42.10 USD ", 4210],
    ["1 234.50", 123450],
    ["12.340", 1234],
];

const INVALID_USD: [string][] = [
    [""],
    ["   "],
    ["abc"],
    ["$"],
    ["1,23"],
    ["12,3456"],
    ["12.345"],
    ["1.2.3"],
    ["--5"],
    ["12-3"],
    ["9007199254740992"],
];

const DECIMAL_STRINGS: [number, CurrencyCode, string][] = [
  [-1230, "USD", "-12.30"],
  [5, "USD", "0.05"],
  [0, "USD", "0.00"],
  [123456789, "USD", "1234567.89"],
  [1000, "JPY", "1000"],
  [1, "KWD", "0.001"],
];

describe("parseAmount", () => {
  it.each(VALID_USD)("USD %j -> %d", (input, expected) => {
    expect(parseAmount(input, "USD")).toBe(expected);
  });

  it.each(INVALID_USD)("USD %j is rejected", (input) => {
    expect(parseAmount(input, "USD")).toBeNull();
  });

  it("reads comma-decimal input when asked", () => {
    expect(parseAmount("1.234,56", "EUR", { decimalSeparator: "," })).toBe(123456);
    expect(parseAmount("1 234,50", "EUR", { decimalSeparator: "," })).toBe(123450);
    expect(parseAmount("-0,99 €", "EUR", { decimalSeparator: "," })).toBe(-99);
    expect(parseAmount("1,234.56", "EUR", { decimalSeparator: "," })).toBeNull();
  });

  it("accepts Swiss apostrophe grouping", () => {
    expect(parseAmount("CHF 1'234.50", "CHF")).toBe(123450);
  });

  it("respects each currency's decimal places", () => {
    expect(parseAmount("1,000", "JPY")).toBe(1000);
    expect(parseAmount("1000.5", "JPY")).toBeNull();
    expect(parseAmount("1000.0", "JPY")).toBe(1000);
    expect(parseAmount("1.234", "KWD")).toBe(1234);
    expect(parseAmount("1.2345", "KWD")).toBeNull();
  });

  it("never returns negative zero", () => {
    expect(Object.is(parseAmount("-0.00", "USD"), 0)).toBe(true);
  });
});

describe("toDecimalString", () => {
  it.each(DECIMAL_STRINGS)("%d %s -> %s", (minor, currency, expected) => {
    expect(toDecimalString(minor, currency)).toBe(expected);
  });

  it("round-trips through parseAmount", () => {
    const rng = new Rng(7);
    for (let i = 0; i < 500; i++) {
      const minor = rng.int(-10_000_000, 10_000_000);
      expect(parseAmount(toDecimalString(minor, "USD"), "USD")).toBe(minor);
    }
  });
});

describe("formatAmount", () => {
  it("formats for display", () => {
    expect(formatAmount(-1230, "USD")).toBe("-$12.30");
    expect(formatAmount(150000, "USD", { signDisplay: "always" })).toBe("+$1,500.00");
    expect(formatAmount(1000, "JPY")).toBe("¥1,000");
  });
});

describe("allocate", () => {
  it("hands leftover cents to the largest remainders", () => {
    expect(allocate(1000, [1, 1, 1])).toEqual([334, 333, 333]);
    expect(allocate(1, [1, 1, 1])).toEqual([1, 0, 0]);
    expect(allocate(100, [0, 1])).toEqual([0, 100]);
    expect(allocate(1000, [1, 2])).toEqual([333, 667]);
  });

  it("keeps the sign of negative totals", () => {
    expect(allocate(-500, [3, 1])).toEqual([-375, -125]);
    expect(splitEvenly(-1000, 3)).toEqual([-334, -333, -333]);
  });

  it("always sums exactly to the total", () => {
    const rng = new Rng(42);
    for (let i = 0; i < 1000; i++) {
      const total = rng.int(-1_000_000, 1_000_000);
      const weights = Array.from({ length: rng.int(1, 8) }, () => rng.int(0, 50));
      if (!weights.some((w) => w > 0)) weights[0] = 1;
      const parts = allocate(total, weights);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      parts.forEach((p, j) => {
        if (weights[j] === 0) expect(p).toBe(0);
      });
    }
  });

  it("rejects bad weights", () => {
    expect(() => allocate(100, [])).toThrow();
    expect(() => allocate(100, [0, 0])).toThrow();
    expect(() => allocate(100, [1, -1])).toThrow();
    expect(() => allocate(100, [1.5])).toThrow();
  });
});

describe("sumMinor and currency codes", () => {
  it("refuses fractional minor units", () => {
    expect(sumMinor([1, 2, 3])).toBe(6);
    expect(() => sumMinor([1, 0.5])).toThrow(RangeError);
  });

  it("knows its currencies", () => {
    expect(isCurrencyCode("USD")).toBe(true);
    expect(isCurrencyCode("XYZ")).toBe(false);
    expect(isCurrencyCode("toString")).toBe(false);
  });
});
