import { describe, expect, it } from "vitest";
import { accountIdFor, openingBalanceForInput, validateAccountInput, type AccountInput } from "./accounts";
import { generateDemoData } from "./demo-data";

const existing = generateDemoData().accounts;
const card = existing.find((a) => a.type === "credit_card")!;

const input = (overrides: Partial<AccountInput> = {}): AccountInput => ({
  name: "Holiday Fund",
  type: "savings",
  currency: "USD",
  openingBalance: "1,250.00",
  openingDate: "2026-11-01",
  institution: " Harbor Federal ",
  ...overrides,
});

describe("validateAccountInput", () => {
  it("accepts a new account and tidies it", () => {
    expect(validateAccountInput(input(), existing)).toEqual({
      ok: true,
      value: { name: "Holiday Fund", type: "savings", currency: "USD", openingBalance: 125000, openingDate: "2026-11-01", institution: "Harbor Federal" },
    });
  });

  it("stores what you owe on a card as a negative balance", () => {
    const result = validateAccountInput(input({ type: "credit_card", openingBalance: "300" }), existing);
    expect(result.ok && result.value.openingBalance).toBe(-30000);
    expect(openingBalanceForInput({ type: "credit_card", openingBalance: -30000 })).toBe(30000);
    expect(openingBalanceForInput({ type: "savings", openingBalance: -500 })).toBe(-500);
  });

  it.each([
    [{ name: "" }, "name"],
    [{ name: "everyday checking" }, "name"],
    [{ type: "piggy" }, "type"],
    [{ currency: "XYZ" }, "currency"],
    [{ openingBalance: "lots" }, "openingBalance"],
    [{ openingDate: "2026-02-30" }, "openingDate"],
  ])("rejects %j", (overrides, field) => {
    const result = validateAccountInput(input(overrides), existing);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toContain(field);
  });

  it("protects the history of an account that has transactions", () => {
    const editing = { id: card.id, current: card, history: { transactionCount: 120, firstTransactionDate: "2025-06-03" } };
    const base = input({ name: card.name, type: "credit_card" });
    expect(validateAccountInput({ ...base, openingDate: "2025-06-01" }, existing, editing).ok).toBe(true);

    const currency = validateAccountInput({ ...base, currency: "EUR", openingDate: "2025-06-01" }, existing, editing);
    expect(!currency.ok && currency.errors.currency).toMatch(/can't change/);

    const late = validateAccountInput({ ...base, openingDate: "2025-07-01" }, existing, editing);
    expect(!late.ok && late.errors.openingDate).toMatch(/2025-06-03/);
  });
});

describe("accountIdFor", () => {
  it("makes readable unique ids", () => {
    expect(accountIdFor("Holiday Fund", new Set())).toBe("acc_holiday_fund");
    expect(accountIdFor("Holiday Fund", new Set(["acc_holiday_fund"]))).toBe("acc_holiday_fund_2");
    expect(accountIdFor("💳", new Set())).toBe("acc_account");
  });
});
