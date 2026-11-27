import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  describeRule,
  findMatchingRule,
  isRuleEligible,
  planRuleApplication,
  ruleMatches,
  suggestRules,
  validateRuleInput,
  type RuleInput,
} from "./rules";
import type { CategoryRule, Transaction } from "./types";

const demo = generateDemoData();
const accounts = new Map(demo.accounts.map((a) => [a.id, a]));
const categories = new Map(demo.categories.map((c) => [c.id, c]));

let n = 0;
function rule(overrides: Partial<CategoryRule>): CategoryRule {
  n += 1;
  return {
    id: `rule_${n}`,
    field: "payee",
    operator: "contains",
    pattern: "pantry",
    caseSensitive: false,
    direction: "any",
    accountId: null,
    categoryId: "cat_groceries",
    priority: n,
    enabled: true,
    createdAt: `2026-01-01T00:00:${String(n % 60).padStart(2, "0")}.000Z`,
    ...overrides,
  };
}

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: "tx_t",
    accountId: DEMO_ACCOUNT_IDS.card,
    date: "2026-06-01",
    amount: -2500,
    payee: "Corner Pantry",
    memo: "",
    categoryId: null,
    splits: [],
    status: "cleared",
    transferGroupId: null,
    createdAt: "2026-06-01T12:00:00.000Z",
    ...overrides,
  };
}

describe("ruleMatches", () => {
  it.each([
    [{ operator: "contains" as const, pattern: "PANTRY" }, "Corner Pantry", true],
    [{ operator: "contains" as const, pattern: "PANTRY", caseSensitive: true }, "Corner Pantry", false],
    [{ operator: "equals" as const, pattern: "corner pantry" }, "  Corner Pantry ", true],
    [{ operator: "equals" as const, pattern: "corner" }, "Corner Pantry", false],
    [{ operator: "starts_with" as const, pattern: "corner" }, "Corner Pantry", true],
    [{ operator: "starts_with" as const, pattern: "pantry" }, "Corner Pantry", false],
    [{ operator: "regex" as const, pattern: "^(uber|lyft)\\b" }, "Lyft ride 4821", true],
    [{ operator: "regex" as const, pattern: "^(uber|lyft)\\b" }, "Flyft", false],
    [{ operator: "regex" as const, pattern: "([unclosed" }, "anything", false],
  ])("%j on %j -> %s", (overrides, payee, expected) => {
    expect(ruleMatches(rule(overrides), tx({ payee }))).toBe(expected);
  });

  it("checks memo, direction, account and enabled", () => {
    expect(ruleMatches(rule({ field: "memo", pattern: "refund" }), tx({ memo: "Refund #12" }))).toBe(true);
    expect(ruleMatches(rule({ field: "memo" }), tx({}))).toBe(false);
    expect(ruleMatches(rule({ direction: "inflow" }), tx({}))).toBe(false);
    expect(ruleMatches(rule({ direction: "outflow" }), tx({}))).toBe(true);
    expect(ruleMatches(rule({ direction: "outflow" }), tx({ amount: 2500 }))).toBe(false);
    expect(ruleMatches(rule({ accountId: DEMO_ACCOUNT_IDS.checking }), tx({}))).toBe(false);
    expect(ruleMatches(rule({ accountId: DEMO_ACCOUNT_IDS.card }), tx({}))).toBe(true);
    expect(ruleMatches(rule({ enabled: false }), tx({}))).toBe(false);
  });
});

describe("findMatchingRule and planRuleApplication", () => {
  it("lets the lowest priority win, whatever the array order", () => {
    const general = rule({ pattern: "corner", categoryId: "cat_shopping", priority: 2 });
    const specific = rule({ pattern: "corner pantry", categoryId: "cat_groceries", priority: 1 });
    expect(findMatchingRule([general, specific], tx({}))?.id).toBe(specific.id);
  });

  it("only fills in missing categories", () => {
    expect(isRuleEligible(tx({}))).toBe(true);
    expect(isRuleEligible(tx({ categoryId: "cat_dining" }))).toBe(false);
    expect(isRuleEligible(tx({ transferGroupId: "trf_1" }))).toBe(false);
    expect(isRuleEligible(tx({ status: "reconciled" }))).toBe(false);
    expect(isRuleEligible(tx({ splits: [{ categoryId: "cat_dining", amount: -2500, memo: "" }] }))).toBe(false);
  });

  it("plans assignments for the demo data once categories are cleared", () => {
    const stripped = demo.transactions.map((t) => (t.transferGroupId ? t : { ...t, categoryId: null }));
    const rules = [rule({ operator: "equals", pattern: "Maple Court Apartments", categoryId: "cat_rent" })];
    const plan = planRuleApplication(rules, stripped);
    expect(plan).toHaveLength(18);
    expect(plan.every((a) => a.categoryId === "cat_rent" && a.ruleId === rules[0].id)).toBe(true);
    // Applying the plan gives back exactly the original categories for rent.
    const original = new Map(demo.transactions.map((t) => [t.id, t.categoryId]));
    expect(plan.every((a) => original.get(a.transactionId) === "cat_rent")).toBe(true);
  });
});

describe("validateRuleInput", () => {
  const good: RuleInput = {
    field: "payee",
    operator: "contains",
    pattern: "  Corner Pantry ",
    caseSensitive: false,
    direction: "any",
    accountId: "",
    categoryId: "cat_groceries",
  };
  const ctx = { accounts, categories };

  it("accepts and normalizes a good rule", () => {
    const result = validateRuleInput(good, ctx);
    expect(result).toEqual({ ok: true, value: { ...good, pattern: "Corner Pantry", accountId: null } });
  });

  it.each([
    [{ field: "amount" }, "field"],
    [{ operator: "fuzzy" }, "operator"],
    [{ direction: "sideways" }, "direction"],
    [{ pattern: "   " }, "pattern"],
    [{ pattern: "x".repeat(201) }, "pattern"],
    [{ operator: "regex", pattern: "(" }, "pattern"],
    [{ accountId: "acc_gone" }, "accountId"],
    [{ categoryId: "" }, "categoryId"],
  ])("rejects %j", (overrides, fieldName) => {
    const result = validateRuleInput({ ...good, ...overrides }, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toContain(fieldName);
  });
});

describe("describeRule", () => {
  it("reads like a sentence", () => {
    expect(describeRule(rule({ pattern: "Corner Pantry" }), accounts)).toBe("Payee contains “Corner Pantry”");
    expect(
      describeRule(rule({ operator: "regex", pattern: "^uber", direction: "outflow", accountId: DEMO_ACCOUNT_IDS.card, caseSensitive: true }), accounts),
    ).toBe("Payee matches /^uber/ (money out, Rewards Card, exact case)");
  });
});

describe("suggestRules", () => {
  it("suggests consistent, frequent payees not already covered", () => {
    const suggestions = suggestRules(demo.transactions, [], 3, 100);
    const rent = suggestions.find((s) => s.payee === "Maple Court Apartments");
    expect(rent).toEqual({ payee: "Maple Court Apartments", categoryId: "cat_rent", count: 18 });
    // Shops appear as both purchases and refunds, but both are Shopping, so they still qualify.
    expect(suggestions.every((s) => s.count >= 3)).toBe(true);
    for (let i = 1; i < suggestions.length; i++) expect(suggestions[i - 1].count).toBeGreaterThanOrEqual(suggestions[i].count);

    const covered = suggestRules(demo.transactions, [rule({ operator: "equals", pattern: "maple court apartments", categoryId: "cat_rent" })], 3, 100);
    expect(covered.some((s) => s.payee === "Maple Court Apartments")).toBe(false);
  });

  it("skips payees with mixed categories", () => {
    const mixed = [
      tx({ id: "a", categoryId: "cat_groceries" }),
      tx({ id: "b", categoryId: "cat_groceries" }),
      tx({ id: "c", categoryId: "cat_dining" }),
    ];
    expect(suggestRules(mixed, [], 2)).toEqual([]);
    expect(suggestRules(mixed.slice(0, 2), [], 2)).toEqual([{ payee: "Corner Pantry", categoryId: "cat_groceries", count: 2 }]);
  });
});
