import { describe, expect, it } from "vitest";
import { formatAxisMoney, labelStride, monthLabel, niceStep, niceTicks } from "./chart-scale";

describe("niceStep and niceTicks", () => {
  it("rounds steps to 1, 2, 2.5 or 5 times a power of ten", () => {
    expect(niceStep(87_500)).toBe(100_000);
    expect(niceStep(1_900)).toBe(2_000);
    expect(niceStep(2_400)).toBe(2_500);
    expect(niceStep(0.3)).toBe(0.5);
    expect(niceStep(0)).toBe(1);
  });

  it("always includes zero and covers the data", () => {
    expect(niceTicks(0, 350_000)).toEqual([0, 100_000, 200_000, 300_000, 400_000]);
    expect(niceTicks(-50_000, 120_000)).toEqual([-50_000, 0, 50_000, 100_000, 150_000]);
    expect(niceTicks(40_000, 90_000)).toContain(0);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
  });
});

describe("axis labels", () => {
  it("uses full numbers below 10,000 and compact ones above, one style per axis", () => {
    expect(formatAxisMoney(250_000, "USD", 350_000)).toBe("$2,500");
    expect(formatAxisMoney(0, "USD", 350_000)).toBe("$0");
    expect(formatAxisMoney(2_500_000, "USD", 3_500_000)).toBe("$25K");
    expect(formatAxisMoney(0, "USD", 3_500_000)).toBe("$0");
    expect(formatAxisMoney(120_000_000, "USD", 120_000_000)).toBe("$1.2M");
    expect(formatAxisMoney(1_000_000, "JPY", 1_000_000)).toBe("¥1M");
  });

  it("names months and thins out crowded labels", () => {
    expect(monthLabel("2026-01", true)).toBe("Jan 2026");
    expect(monthLabel("2026-11", false)).toBe("Nov");
    expect(labelStride(18, 400)).toBe(2);
    expect(labelStride(6, 600)).toBe(1);
    expect(labelStride(0, 600)).toBe(1);
  });
});
