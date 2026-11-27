/**
 * Categorization rules: matching, applying, describing, and learning
 * suggestions from history.
 */
import type { Account, Category, CategoryRule, RuleDirection, RuleField, RuleOperator, Transaction } from "./types";
import { RULE_DIRECTIONS, RULE_FIELDS, RULE_OPERATORS } from "./types";

/** Longest pattern accepted; keeps regexes from being pathological. */
export const MAX_PATTERN_LENGTH = 200;

export interface RuleInput {
  field: string;
  operator: string;
  pattern: string;
  caseSensitive: boolean;
  direction: string;
  accountId: string;
  categoryId: string;
}

export type RuleErrors = Partial<Record<"field" | "operator" | "pattern" | "direction" | "accountId" | "categoryId", string>>;

export interface ValidRuleInput {
  field: RuleField;
  operator: RuleOperator;
  pattern: string;
  caseSensitive: boolean;
  direction: RuleDirection;
  accountId: string | null;
  categoryId: string;
}

export function validateRuleInput(
  input: RuleInput,
  ctx: { accounts: ReadonlyMap<string, Account>; categories: ReadonlyMap<string, Category> },
): { ok: true; value: ValidRuleInput } | { ok: false; errors: RuleErrors } {
  const errors: RuleErrors = {};
  const field = (RULE_FIELDS as readonly string[]).includes(input.field) ? (input.field as RuleField) : null;
  if (!field) errors.field = "Choose payee or memo.";
  const operator = (RULE_OPERATORS as readonly string[]).includes(input.operator) ? (input.operator as RuleOperator) : null;
  if (!operator) errors.operator = "Choose how to match.";
  const direction = (RULE_DIRECTIONS as readonly string[]).includes(input.direction) ? (input.direction as RuleDirection) : null;
  if (!direction) errors.direction = "Choose a direction.";

  const pattern = operator === "regex" ? input.pattern : input.pattern.trim();
  if (pattern === "") errors.pattern = "Enter the text to look for.";
  else if (pattern.length > MAX_PATTERN_LENGTH) errors.pattern = `Keep it under ${MAX_PATTERN_LENGTH} characters.`;
  else if (operator === "regex") {
    try {
      new RegExp(pattern);
    } catch (e) {
      errors.pattern = `Not a valid regular expression: ${(e as Error).message}`;
    }
  }

  const accountId = input.accountId === "" ? null : input.accountId;
  if (accountId !== null && !ctx.accounts.has(accountId)) errors.accountId = "That account no longer exists.";
  const category = ctx.categories.get(input.categoryId);
  if (!category) errors.categoryId = "Choose a category.";
  else if (category.archived) errors.categoryId = "That category is archived.";

  if (Object.keys(errors).length > 0 || !field || !operator || !direction) return { ok: false, errors };
  return {
    ok: true,
    value: { field, operator, pattern, caseSensitive: input.caseSensitive, direction, accountId, categoryId: input.categoryId },
  };
}

type Matcher = (text: string) => boolean;
const matcherCache = new WeakMap<CategoryRule, Matcher>();

function matcherFor(rule: CategoryRule): Matcher {
  const cached = matcherCache.get(rule);
  if (cached) return cached;
  let matcher: Matcher;
  if (rule.operator === "regex") {
    let re: RegExp | null = null;
    try {
      re = new RegExp(rule.pattern, rule.caseSensitive ? "" : "i");
    } catch {
      re = null; // A broken stored regex matches nothing rather than crashing.
    }
    matcher = (text) => (re ? re.test(text) : false);
  } else {
    const fold = (s: string) => (rule.caseSensitive ? s : s.toLocaleLowerCase("en"));
    const needle = fold(rule.pattern.trim());
    matcher =
      rule.operator === "equals"
        ? (text) => fold(text.trim()) === needle
        : rule.operator === "starts_with"
          ? (text) => fold(text.trim()).startsWith(needle)
          : (text) => fold(text).includes(needle);
  }
  matcherCache.set(rule, matcher);
  return matcher;
}

export function ruleMatches(rule: CategoryRule, tx: Transaction): boolean {
  if (!rule.enabled) return false;
  if (rule.accountId !== null && rule.accountId !== tx.accountId) return false;
  if (rule.direction === "outflow" && tx.amount >= 0) return false;
  if (rule.direction === "inflow" && tx.amount <= 0) return false;
  return matcherFor(rule)(rule.field === "payee" ? tx.payee : tx.memo);
}

export function sortRules(rules: readonly CategoryRule[]): CategoryRule[] {
  return [...rules].sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt));
}

/** The first matching rule, in priority order, or null. */
export function findMatchingRule(rules: readonly CategoryRule[], tx: Transaction): CategoryRule | null {
  for (const rule of sortRules(rules)) if (ruleMatches(rule, tx)) return rule;
  return null;
}

/**
 * Rules only fill in a category that is missing. They never overwrite a
 * category someone chose, split a transaction, categorize a transfer, or
 * touch a reconciled row.
 */
export function isRuleEligible(tx: Transaction): boolean {
  return tx.categoryId === null && tx.splits.length === 0 && tx.transferGroupId === null && tx.status !== "reconciled";
}

export interface RuleAssignment {
  transactionId: string;
  categoryId: string;
  ruleId: string;
}

/** What applying the rules would change, without changing anything. */
export function planRuleApplication(rules: readonly CategoryRule[], transactions: readonly Transaction[]): RuleAssignment[] {
  const ordered = sortRules(rules);
  const plan: RuleAssignment[] = [];
  for (const tx of transactions) {
    if (!isRuleEligible(tx)) continue;
    const rule = ordered.find((r) => ruleMatches(r, tx));
    if (rule) plan.push({ transactionId: tx.id, categoryId: rule.categoryId, ruleId: rule.id });
  }
  return plan;
}

const OPERATOR_TEXT: Record<RuleOperator, string> = {
  contains: "contains",
  equals: "is",
  starts_with: "starts with",
  regex: "matches",
};

/** "Payee contains “Corner Pantry” (money out, Rewards Card) → Groceries" */
export function describeRule(
  rule: Pick<CategoryRule, "field" | "operator" | "pattern" | "direction" | "accountId" | "caseSensitive">,
  accounts: ReadonlyMap<string, Account>,
): string {
  const subject = rule.field === "payee" ? "Payee" : "Memo";
  const pattern = rule.operator === "regex" ? `/${rule.pattern}/` : `“${rule.pattern}”`;
  const conditions: string[] = [];
  if (rule.direction === "outflow") conditions.push("money out");
  if (rule.direction === "inflow") conditions.push("money in");
  if (rule.accountId) conditions.push(accounts.get(rule.accountId)?.name ?? "deleted account");
  if (rule.caseSensitive) conditions.push("exact case");
  return `${subject} ${OPERATOR_TEXT[rule.operator]} ${pattern}${conditions.length ? ` (${conditions.join(", ")})` : ""}`;
}

export interface RuleSuggestion {
  payee: string;
  categoryId: string;
  /** How many past transactions agree. */
  count: number;
}

/**
 * Payees that were categorized the same way at least `minCount` times, with
 * no disagreement, and that no existing rule already handles.
 */
export function suggestRules(
  transactions: readonly Transaction[],
  rules: readonly CategoryRule[],
  minCount = 3,
  limit = 10,
): RuleSuggestion[] {
  const byPayee = new Map<string, { payee: string; categories: Map<string, number> }>();
  for (const tx of transactions) {
    if (tx.transferGroupId !== null || tx.splits.length > 0 || tx.categoryId === null) continue;
    const key = tx.payee.trim().toLocaleLowerCase("en");
    if (!key) continue;
    const entry = byPayee.get(key) ?? { payee: tx.payee.trim(), categories: new Map() };
    entry.categories.set(tx.categoryId, (entry.categories.get(tx.categoryId) ?? 0) + 1);
    byPayee.set(key, entry);
  }

  const suggestions: RuleSuggestion[] = [];
  for (const { payee, categories } of byPayee.values()) {
    if (categories.size !== 1) continue;
    const [[categoryId, count]] = [...categories];
    if (count < minCount) continue;
    // Skip payees an existing rule would already categorize.
    const probe: Transaction = {
      id: "probe",
      accountId: "",
      date: "2000-01-01",
      amount: -1,
      payee,
      memo: "",
      categoryId: null,
      splits: [],
      status: "cleared",
      transferGroupId: null,
      createdAt: "",
    };
    const coveredOut = rules.some((r) => r.accountId === null && ruleMatches(r, probe));
    const coveredIn = rules.some((r) => r.accountId === null && ruleMatches(r, { ...probe, amount: 1 }));
    if (coveredOut || coveredIn) continue;
    suggestions.push({ payee, categoryId, count });
  }
  return suggestions.sort((a, b) => b.count - a.count || a.payee.localeCompare(b.payee)).slice(0, limit);
}
