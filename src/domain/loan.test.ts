import { describe, expect, it } from "vitest";
import { amortise, formatRate, monthlyPayment, parseRate, validateLoan } from "./loan";

describe("monthlyPayment", () => {
  it("matches the standard annuity payment, rounded to the cent", () => {
    expect(monthlyPayment({ principal: 15_000_00, aprBps: 790, termMonths: 60 })).toBe(303_43);
    expect(monthlyPayment({ principal: 200_000_00, aprBps: 600, termMonths: 360 })).toBe(1_199_10);
  });

  it("divides evenly at 0%", () => {
    expect(monthlyPayment({ principal: 10_000_00, aprBps: 0, termMonths: 10 })).toBe(1_000_00);
  });
});

describe("amortise", () => {
  it("ends at exactly zero, with every cent accounted for", () => {
    for (const terms of [
      { principal: 15_000_00, aprBps: 790, termMonths: 60 },
      { principal: 200_000_00, aprBps: 600, termMonths: 360 },
      { principal: 999_99, aprBps: 2499, termMonths: 7 },
      { principal: 100_00, aprBps: 0, termMonths: 3 },
    ]) {
      const a = amortise(terms);
      expect(a.months).toHaveLength(terms.termMonths);
      expect(a.months.at(-1)!.balance).toBe(0);
      expect(a.months.reduce((s, m) => s + m.principal, 0)).toBe(terms.principal);
      expect(a.months.reduce((s, m) => s + m.payment, 0)).toBe(a.totalPaid);
      for (const m of a.months) {
        expect(Number.isInteger(m.interest)).toBe(true);
        expect(m.payment).toBe(m.interest + m.principal);
      }
      // Only the last payment absorbs the rounding.
      for (const m of a.months.slice(0, -1)) expect(m.payment).toBe(a.payment);
      expect(Math.abs(a.months.at(-1)!.payment - a.payment)).toBeLessThan(terms.termMonths);
    }
  });

  it("charges the first month's interest on the full balance", () => {
    const a = amortise({ principal: 15_000_00, aprBps: 790, termMonths: 60 });
    expect(a.months[0].interest).toBe(Math.round(15_000_00 * 0.079 / 12));
    expect(a.totalInterest).toBeGreaterThan(3_200_00);
    expect(a.totalInterest).toBeLessThan(3_220_00);
  });

  it("refuses impossible terms", () => {
    expect(() => amortise({ principal: 0, aprBps: 500, termMonths: 12 })).toThrow(RangeError);
    expect(validateLoan({ principal: 100, aprBps: -1, termMonths: 12 })).toMatch(/rate/);
    expect(validateLoan({ principal: 100, aprBps: 500, termMonths: 0 })).toMatch(/term/);
    expect(validateLoan({ principal: 100, aprBps: 500, termMonths: 1.5 })).toMatch(/term/);
  });
});

describe("rates", () => {
  it("reads and writes percentages as basis points", () => {
    expect(parseRate("7.9")).toBe(790);
    expect(parseRate("7.9%")).toBe(790);
    expect(parseRate(" 12,25 % ")).toBe(1225);
    expect(parseRate("0")).toBe(0);
    expect(parseRate("101")).toBeNull();
    expect(parseRate("7.999")).toBeNull();
    expect(parseRate("abc")).toBeNull();
    expect(formatRate(790)).toBe("7.9%");
    expect(formatRate(1225)).toBe("12.25%");
    expect(formatRate(500)).toBe("5%");
  });
});
