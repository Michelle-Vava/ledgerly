import type { ISODate } from "@/lib/dates";
import type { CurrencyCode } from "@/lib/money";

/* ---------- Accounts ---------- */

export const ACCOUNT_TYPES = [
  "checking",
  "savings",
  "credit_card",
  "cash",
  "investment",
  "loan",
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_INFO: Record<AccountType, { label: string; liability: boolean }> = {
  checking: { label: "Checking", liability: false },
  savings: { label: "Savings", liability: false },
  credit_card: { label: "Credit card", liability: true },
  cash: { label: "Cash", liability: false },
  investment: { label: "Investment", liability: false },
  loan: { label: "Loan", liability: true },
};

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  /**
   * Balance on `openingDate`, in minor units. For liabilities (credit cards,
   * loans) money owed is negative, so net worth is a plain sum.
   */
  openingBalance: number;
  openingDate: ISODate;
  institution: string | null;
  archived: boolean;
  createdAt: string;
}

/* ---------- Categories ---------- */

export type CategoryKind = "income" | "expense";

export interface Category {
  id: string;
  name: string;
  /** Display group, e.g. "Housing" or "Food". */
  group: string;
  kind: CategoryKind;
  /** Hex colour used in charts. */
  color: string;
  archived: boolean;
}

/* ---------- Categorization rules ---------- */

export const RULE_FIELDS = ["payee", "memo"] as const;
export type RuleField = (typeof RULE_FIELDS)[number];

export const RULE_OPERATORS = ["contains", "equals", "starts_with", "regex"] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

export const RULE_DIRECTIONS = ["any", "outflow", "inflow"] as const;
export type RuleDirection = (typeof RULE_DIRECTIONS)[number];

/**
 * "When the payee contains 'Corner Pantry', categorize as Groceries."
 * Rules are checked in `priority` order (lowest first); the first match wins.
 */
export interface CategoryRule {
  id: string;
  field: RuleField;
  operator: RuleOperator;
  pattern: string;
  caseSensitive: boolean;
  /** Only money out, only money in, or either. */
  direction: RuleDirection;
  /** Limit the rule to one account, or null for all accounts. */
  accountId: string | null;
  categoryId: string;
  priority: number;
  enabled: boolean;
  createdAt: string;
}

/* ---------- Transactions ---------- */

export type TransactionStatus = "pending" | "cleared" | "reconciled";

/** One part of a transaction spread across several categories. */
export interface Split {
  categoryId: string;
  /** Minor units, same sign convention as the parent transaction. */
  amount: number;
  memo: string;
}

export interface Transaction {
  id: string;
  accountId: string;
  date: ISODate;
  /** Minor units. Negative is money leaving the account, positive is money arriving. */
  amount: number;
  payee: string;
  memo: string;
  /** Null for transfers, split transactions and uncategorized rows. */
  categoryId: string | null;
  /** When non-empty, the splits carry the categories and must sum to `amount`. */
  splits: Split[];
  status: TransactionStatus;
  /**
   * Both sides of a transfer between two of the user's accounts share this
   * id. Transfers are not income or spending, so reports skip them.
   */
  transferGroupId: string | null;
  createdAt: string;
}
