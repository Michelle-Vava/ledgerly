/**
 * Turns what a person types into the transaction form into ledger rows, and
 * back again for editing.
 *
 * The form speaks in human terms: a kind (expense, income or transfer) and a
 * positive amount. The ledger speaks in signed minor units, and a transfer is
 * two rows. Keeping the translation here, as pure functions, means the rules
 * are tested without a browser or a database.
 */
import { isISODate, type ISODate } from "@/lib/dates";
import { parseAmount, toDecimalString, type CurrencyCode } from "@/lib/money";
import type { Account, Category, Split, Transaction, TransactionStatus } from "./types";

export const TRANSACTION_KINDS = ["expense", "income", "transfer"] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

const STATUSES: readonly TransactionStatus[] = ["pending", "cleared", "reconciled"];

export interface SplitFormValues {
  categoryId: string;
  /** Relative to the transaction: "12.00" means the same direction as the total. */
  amount: string;
  memo: string;
}

export interface TransactionFormValues {
  kind: TransactionKind;
  accountId: string;
  /** Destination account, transfers only. */
  toAccountId: string;
  date: string;
  payee: string;
  memo: string;
  /** Always entered as a positive number; `kind` gives the direction. */
  amount: string;
  categoryId: string;
  status: TransactionStatus;
  splits: SplitFormValues[];
}

export type FormField =
  | "kind"
  | "accountId"
  | "toAccountId"
  | "date"
  | "payee"
  | "amount"
  | "categoryId"
  | "splits"
  | "form";

export type FormErrors = Partial<Record<FormField, string>>;

export function emptyFormValues(accountId: string, date: ISODate): TransactionFormValues {
  return {
    kind: "expense",
    accountId,
    toAccountId: "",
    date,
    payee: "",
    memo: "",
    amount: "",
    categoryId: "",
    status: "cleared",
    splits: [],
  };
}

/**
 * Reads the form's fields. Takes accessor functions rather than FormData so
 * it can be tested with plain objects. Split lines arrive as parallel lists;
 * lines left completely blank are dropped.
 */
export function readFormValues(get: (name: string) => string, getAll: (name: string) => string[]): TransactionFormValues {
  const kindRaw = get("kind");
  const statusRaw = get("status");
  const categories = getAll("splitCategory");
  const amounts = getAll("splitAmount");
  const memos = getAll("splitMemo");
  const splits: SplitFormValues[] = [];
  for (let i = 0; i < Math.max(categories.length, amounts.length, memos.length); i++) {
    const line = { categoryId: categories[i] ?? "", amount: (amounts[i] ?? "").trim(), memo: (memos[i] ?? "").trim() };
    if (line.categoryId || line.amount || line.memo) splits.push(line);
  }
  return {
    kind: (TRANSACTION_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as TransactionKind) : "expense",
    accountId: get("accountId"),
    toAccountId: get("toAccountId"),
    date: get("date").trim(),
    payee: get("payee").trim(),
    memo: get("memo").trim(),
    amount: get("amount").trim(),
    categoryId: get("categoryId"),
    status: (STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as TransactionStatus) : "cleared",
    splits,
  };
}

export interface BuildContext {
  accounts: ReadonlyMap<string, Account>;
  categories: ReadonlyMap<string, Category>;
  newId: () => string;
  newTransferGroupId: () => string;
  /** ISO timestamp for createdAt on new rows. */
  now: string;
}

export type BuildResult = { ok: true; transactions: Transaction[] } | { ok: false; errors: FormErrors };

/**
 * Builds the ledger rows for `values`. When editing, pass the rows being
 * replaced as `existing` (one row, or both sides of a transfer): their ids,
 * transfer group and creation time are kept, so links and ordering survive
 * an edit, even one that turns an expense into a transfer or back.
 */
export function buildTransactions(
  values: TransactionFormValues,
  ctx: BuildContext,
  existing: readonly Transaction[] = [],
): BuildResult {
  const errors: FormErrors = {};

  const account = ctx.accounts.get(values.accountId);
  if (!account) errors.accountId = "Choose an account.";

  if (!isISODate(values.date)) errors.date = "Enter a valid date.";
  else if (account && values.date < account.openingDate) {
    errors.date = `${account.name} was opened on ${account.openingDate}; pick that day or later.`;
  }

  const total = account ? parsePositive(values.amount, account.currency) : null;
  if (account && typeof total === "string") errors.amount = total;

  // Reuse ids from the rows being replaced: the money-out side first.
  const reusable = [...existing].sort((a, b) => a.amount - b.amount).map((t) => t.id);
  const takeId = () => reusable.shift() ?? ctx.newId();
  const createdAt = existing[0]?.createdAt ?? ctx.now;

  if (values.kind === "transfer") {
    const to = ctx.accounts.get(values.toAccountId);
    if (!to) errors.toAccountId = "Choose the account the money goes to.";
    else if (account && to.id === account.id) errors.toAccountId = "Pick a different account to transfer to.";
    else if (account && to.currency !== account.currency) {
      errors.toAccountId = "Transfers between different currencies are not supported yet.";
    } else if (to && isISODate(values.date) && values.date < to.openingDate) {
      errors.date = `${to.name} was opened on ${to.openingDate}; pick that day or later.`;
    }
    if (Object.keys(errors).length > 0 || !account || !to || typeof total !== "number") return { ok: false, errors };

    const groupId = existing.find((t) => t.transferGroupId !== null)?.transferGroupId ?? ctx.newTransferGroupId();
    const shared = {
      date: values.date,
      memo: values.memo,
      categoryId: null,
      splits: [],
      status: values.status,
      transferGroupId: groupId,
      createdAt,
    };
    return {
      ok: true,
      transactions: [
        { ...shared, id: takeId(), accountId: account.id, amount: -total, payee: `Transfer to ${to.name}` },
        { ...shared, id: takeId(), accountId: to.id, amount: total, payee: `Transfer from ${account.name}` },
      ],
    };
  }

  if (values.payee === "") errors.payee = "Enter who you paid or who paid you.";

  const sign = values.kind === "expense" ? -1 : 1;
  const splits: Split[] = [];
  let categoryId: string | null = null;

  if (values.splits.length > 0) {
    if (values.splits.length < 2) {
      errors.splits = "A split needs at least two lines. Add another line or remove the split.";
    } else if (account) {
      const problems: string[] = [];
      values.splits.forEach((line, i) => {
        if (!ctx.categories.has(line.categoryId)) problems.push(`line ${i + 1} needs a category`);
        const parsed = parseAmount(line.amount, account.currency);
        if (parsed === null || parsed === 0) problems.push(`line ${i + 1} needs an amount`);
        else splits.push({ categoryId: line.categoryId, amount: parsed * sign, memo: line.memo });
      });
      if (problems.length > 0) {
        errors.splits = `Fix the split: ${problems.join(", ")}.`;
      } else if (typeof total === "number") {
        const sum = splits.reduce((s, x) => s + x.amount, 0) * sign;
        if (sum !== total) {
          const diff = toDecimalString(total - sum, account.currency);
          errors.splits = `Split lines add up to ${toDecimalString(sum, account.currency)}, but the amount is ${toDecimalString(total, account.currency)} (${diff} unassigned).`;
        }
      }
    }
  } else if (values.categoryId !== "") {
    if (ctx.categories.has(values.categoryId)) categoryId = values.categoryId;
    else errors.categoryId = "That category no longer exists.";
  }

  if (Object.keys(errors).length > 0 || !account || typeof total !== "number") return { ok: false, errors };

  return {
    ok: true,
    transactions: [
      {
        id: takeId(),
        accountId: account.id,
        date: values.date,
        amount: total * sign,
        payee: values.payee,
        memo: values.memo,
        categoryId,
        splits,
        status: values.status,
        transferGroupId: null,
        createdAt,
      },
    ],
  };
}

/** Parses a positive amount, or returns a message explaining what is wrong. */
function parsePositive(input: string, currency: CurrencyCode): number | string {
  if (input === "") return "Enter an amount.";
  const parsed = parseAmount(input, currency);
  if (parsed === null) return "That doesn't look like an amount, e.g. 42.50";
  if (parsed < 0) return "Enter the amount without a minus sign; choose Expense or Income instead.";
  if (parsed === 0) return "The amount must be more than zero.";
  return parsed;
}

/** Form values for editing existing rows (one row, or both sides of a transfer). */
export function toFormValues(rows: readonly Transaction[], accounts: ReadonlyMap<string, Account>): TransactionFormValues {
  if (rows.length === 0) throw new RangeError("toFormValues needs at least one transaction");
  const primary = [...rows].sort((a, b) => a.amount - b.amount)[0];
  const currency = accounts.get(primary.accountId)?.currency ?? "USD";
  const magnitude = (minor: number) => toDecimalString(Math.abs(minor), currency);

  if (primary.transferGroupId !== null) {
    const other = rows.find((r) => r.id !== primary.id);
    return {
      ...emptyFormValues(primary.accountId, primary.date),
      kind: "transfer",
      toAccountId: other?.accountId ?? "",
      memo: primary.memo,
      amount: magnitude(primary.amount),
      status: primary.status,
    };
  }

  const sign = primary.amount < 0 ? -1 : 1;
  return {
    kind: sign < 0 ? "expense" : "income",
    accountId: primary.accountId,
    toAccountId: "",
    date: primary.date,
    payee: primary.payee,
    memo: primary.memo,
    amount: magnitude(primary.amount),
    categoryId: primary.categoryId ?? "",
    status: primary.status,
    // Split lines are shown relative to the total, so a refund line inside
    // an expense keeps its minus sign.
    splits: primary.splits.map((s) => ({
      categoryId: s.categoryId,
      amount: toDecimalString(s.amount * sign, currency),
      memo: s.memo,
    })),
  };
}

/** Only allow redirects to paths on this site, never to another origin. */
export function safeReturnPath(value: string | null | undefined, fallback = "/transactions"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  return value;
}
