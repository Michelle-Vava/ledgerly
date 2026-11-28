/** Rules for creating and editing accounts. */
import { compareDates, isISODate, type ISODate } from "@/lib/dates";
import { isCurrencyCode, parseAmount, type CurrencyCode } from "@/lib/money";
import { ACCOUNT_TYPES, ACCOUNT_TYPE_INFO, type Account, type AccountType } from "./types";

export interface AccountInput {
  name: string;
  type: string;
  currency: string;
  /** As typed. For credit cards and loans, the amount owed is entered as a positive number. */
  openingBalance: string;
  openingDate: string;
  institution: string;
}

export type AccountErrors = Partial<Record<keyof AccountInput | "form", string>>;

export type ValidAccount = Pick<Account, "name" | "type" | "currency" | "openingBalance" | "openingDate" | "institution">;

/** What already exists for an account being edited; changes must respect it. */
export interface AccountHistory {
  transactionCount: number;
  firstTransactionDate: ISODate | null;
}

/**
 * Validates a new or edited account. People think of a card balance as
 * "I owe $300", so liabilities are entered as positive and stored negative.
 * An account with history can't change currency (every amount would change
 * meaning) or start after its first transaction.
 */
export function validateAccountInput(
  input: AccountInput,
  existing: readonly Account[],
  editing: { id: string; history: AccountHistory; current: Account } | null = null,
): { ok: true; value: ValidAccount } | { ok: false; errors: AccountErrors } {
  const errors: AccountErrors = {};
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name === "") errors.name = "Enter a name, e.g. Everyday Checking.";
  else if (name.length > 60) errors.name = "Keep the name under 60 characters.";
  else if (existing.some((a) => a.id !== editing?.id && a.name.toLocaleLowerCase("en") === name.toLocaleLowerCase("en"))) {
    errors.name = "You already have an account with that name.";
  }

  const type = (ACCOUNT_TYPES as readonly string[]).includes(input.type) ? (input.type as AccountType) : null;
  if (!type) errors.type = "Choose an account type.";

  const currency = isCurrencyCode(input.currency) ? (input.currency as CurrencyCode) : null;
  if (!currency) errors.currency = "Choose a currency.";
  else if (editing && editing.history.transactionCount > 0 && currency !== editing.current.currency) {
    errors.currency = "This account has transactions, so its currency can't change.";
  }

  let openingBalance = 0;
  if (currency) {
    const parsed = input.openingBalance.trim() === "" ? 0 : parseAmount(input.openingBalance, currency);
    if (parsed === null) errors.openingBalance = "Enter an amount, e.g. 1,250.00";
    else openingBalance = type && ACCOUNT_TYPE_INFO[type].liability ? -Math.abs(parsed) : parsed;
  }

  if (!isISODate(input.openingDate)) errors.openingDate = "Enter the date the balance above was correct.";
  else if (editing?.history.firstTransactionDate && compareDates(input.openingDate, editing.history.firstTransactionDate) > 0) {
    errors.openingDate = `The first transaction is on ${editing.history.firstTransactionDate}; the opening date must be on or before it.`;
  }

  const institution = input.institution.trim();
  if (institution.length > 80) errors.institution = "Keep this under 80 characters.";

  if (Object.keys(errors).length > 0 || !type || !currency) return { ok: false, errors };
  return { ok: true, value: { name, type, currency, openingBalance, openingDate: input.openingDate, institution: institution || null } };
}

/** A readable id: "Holiday Fund" -> "acc_holiday_fund", "acc_holiday_fund_2" if taken. */
export function accountIdFor(name: string, takenIds: ReadonlySet<string>): string {
  const slug =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "account";
  let id = `acc_${slug}`;
  for (let n = 2; takenIds.has(id); n++) id = `acc_${slug}_${n}`;
  return id;
}

/** The opening balance as people enter it: amounts owed shown positive. */
export function openingBalanceForInput(account: Pick<Account, "type" | "openingBalance">): number {
  return ACCOUNT_TYPE_INFO[account.type].liability ? Math.abs(account.openingBalance) : account.openingBalance;
}
