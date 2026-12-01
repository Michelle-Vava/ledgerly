/**
 * Double-entry bookkeeping behind the ledger.
 *
 * Every change to money is recorded as journal entries whose postings sum to
 * zero, per currency. Money never appears or disappears: it moves between
 * ledger accounts.
 *
 *   Chart of accounts
 *     account:<id>              your bank accounts, cards, cash, loans
 *     category:<id>             income and expense categories
 *     equity:opening-balances   where opening balances come from
 *     suspense:uncategorized    money not yet given a category
 *
 *   Paying $42.50 for groceries from Checking:
 *     account:acc_checking      -42.50
 *     category:cat_groceries    +42.50
 *
 * Sign convention: a posting's amount is the change seen from that ledger
 * account's side, so an expense category grows positive as money is spent
 * and an income category grows negative as money comes in. Together they
 * always net to zero.
 *
 * The transactions table is the read model the app shows; the journal is the
 * append-only record of how it got that way. `expectedBalances` derives
 * what the journal must say from the read model, so the two can be checked
 * against each other at any time.
 */
import type { CurrencyCode } from "@/lib/money";
import { formatAmount } from "@/lib/money";
import type { Account, Category, Transaction } from "./types";

export const LEDGER = {
  account: (id: string) => `account:${id}`,
  category: (id: string) => `category:${id}`,
  opening: "equity:opening-balances",
  uncategorized: "suspense:uncategorized",
} as const;

export interface Posting {
  ledgerAccount: string;
  amount: number;
  currency: CurrencyCode;
}

/** The key a set of rows is journaled under: a transfer's group, or the transaction itself. */
export function sourceKey(tx: Pick<Transaction, "id" | "transferGroupId">): string {
  return tx.transferGroupId ?? tx.id;
}

export function openingSourceKey(accountId: string): string {
  return `opening:${accountId}`;
}

/**
 * Postings for one journal source: a single transaction (with its category
 * or split lines on the other side) or both sides of a transfer.
 */
export function postingsFor(rows: readonly Transaction[], currencyOf: (accountId: string) => CurrencyCode): Posting[] {
  if (rows.length === 0) return [];
  if (rows[0].transferGroupId !== null) {
    return rows.map((r) => ({ ledgerAccount: LEDGER.account(r.accountId), amount: r.amount, currency: currencyOf(r.accountId) }));
  }
  const [tx] = rows;
  const currency = currencyOf(tx.accountId);
  const postings: Posting[] = [{ ledgerAccount: LEDGER.account(tx.accountId), amount: tx.amount, currency }];
  if (tx.splits.length > 0) {
    for (const s of tx.splits) postings.push({ ledgerAccount: LEDGER.category(s.categoryId), amount: -s.amount, currency });
  } else {
    postings.push({ ledgerAccount: tx.categoryId ? LEDGER.category(tx.categoryId) : LEDGER.uncategorized, amount: -tx.amount, currency });
  }
  return postings;
}

export function openingPostings(account: Pick<Account, "id" | "openingBalance" | "currency">): Posting[] {
  return [
    { ledgerAccount: LEDGER.account(account.id), amount: account.openingBalance, currency: account.currency },
    { ledgerAccount: LEDGER.opening, amount: -account.openingBalance, currency: account.currency },
  ];
}

export function negate(postings: readonly Posting[]): Posting[] {
  return postings.map((p) => ({ ...p, amount: -p.amount }));
}

/** True when the postings sum to zero in every currency. */
export function isBalanced(postings: readonly Posting[]): boolean {
  const totals = new Map<string, number>();
  for (const p of postings) totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.amount);
  return [...totals.values()].every((t) => t === 0);
}

/**
 * What every ledger account's balance must be, derived from the read model
 * (accounts and transactions). The journal's trial balance must match this
 * exactly; any difference means the two have drifted apart.
 */
export function expectedBalances(accounts: readonly Account[], transactions: readonly Transaction[]): Map<string, number> {
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
  const totals = new Map<string, number>();
  const add = (postings: Posting[]) => {
    for (const p of postings) totals.set(`${p.ledgerAccount}|${p.currency}`, (totals.get(`${p.ledgerAccount}|${p.currency}`) ?? 0) + p.amount);
  };
  for (const a of accounts) add(openingPostings(a));
  const groups = new Map<string, Transaction[]>();
  for (const tx of transactions) groups.set(sourceKey(tx), [...(groups.get(sourceKey(tx)) ?? []), tx]);
  for (const rows of groups.values()) add(postingsFor(rows, (id) => currencyOf.get(id) ?? "USD"));
  for (const [key, value] of totals) if (value === 0) totals.delete(key);
  return totals;
}

/** Differences between two balance maps, as readable lines. */
export function compareBalances(expected: ReadonlyMap<string, number>, actual: ReadonlyMap<string, number>): string[] {
  const problems: string[] = [];
  for (const key of new Set([...expected.keys(), ...actual.keys()])) {
    const e = expected.get(key) ?? 0;
    const a = actual.get(key) ?? 0;
    if (e !== a) {
      const [ledgerAccount, currency] = key.split("|");
      problems.push(`${ledgerAccount} should be ${formatAmount(e, currency as CurrencyCode)} but the journal says ${formatAmount(a, currency as CurrencyCode)}.`);
    }
  }
  return problems;
}

/* ---------- Describing changes for the activity log ---------- */

export type ChangeKind = "created" | "edited" | "deleted";

export interface Change {
  kind: ChangeKind;
  sourceId: string;
  /** Rows as they were (edits and deletes). */
  before: Transaction[];
  /** Rows as they became (creates and edits). */
  after: Transaction[];
}

export interface NameLookup {
  accounts: ReadonlyMap<string, Pick<Account, "name" | "currency">>;
  categories: ReadonlyMap<string, Pick<Category, "name">>;
}

/** Pairs what an operation reversed with what it posted, per source. */
export function changesOf(entries: readonly { sourceId: string; kind: "post" | "reversal"; rows: Transaction[] }[]): Change[] {
  const bySource = new Map<string, { before: Transaction[]; after: Transaction[] }>();
  for (const e of entries) {
    if (e.sourceId.startsWith("opening:")) continue;
    const slot = bySource.get(e.sourceId) ?? { before: [], after: [] };
    if (e.kind === "reversal") slot.before = e.rows;
    else slot.after = e.rows;
    bySource.set(e.sourceId, slot);
  }
  return [...bySource].map(([sourceId, { before, after }]) => ({
    sourceId,
    before,
    after,
    kind: before.length === 0 ? "created" : after.length === 0 ? "deleted" : "edited",
  }));
}

function label(rows: readonly Transaction[], names: NameLookup): string {
  if (rows.length === 0) return "";
  const out = [...rows].sort((a, b) => a.amount - b.amount)[0];
  const currency = names.accounts.get(out.accountId)?.currency ?? "USD";
  if (out.transferGroupId !== null) {
    const into = rows.find((r) => r.id !== out.id);
    const from = names.accounts.get(out.accountId)?.name ?? "an account";
    const to = into ? (names.accounts.get(into.accountId)?.name ?? "an account") : "an account";
    return `transfer of ${formatAmount(Math.abs(out.amount), currency)} from ${from} to ${to}`;
  }
  return `${out.payee} ${formatAmount(out.amount, currency)}`;
}

function categoryText(tx: Transaction, names: NameLookup): string {
  if (tx.transferGroupId !== null) return "Transfer";
  if (tx.splits.length > 0) return `Split (${tx.splits.length})`;
  return tx.categoryId ? (names.categories.get(tx.categoryId)?.name ?? "deleted category") : "Uncategorized";
}

/** One readable sentence per change: "Added Corner Pantry -$42.50". */
export function describeChange(change: Change, names: NameLookup): string {
  if (change.kind === "created") return `Added ${label(change.after, names)}`;
  if (change.kind === "deleted") return `Deleted ${label(change.before, names)}`;

  const [b] = [...change.before].sort((x, y) => x.amount - y.amount);
  const [a] = [...change.after].sort((x, y) => x.amount - y.amount);
  const currency = names.accounts.get(a.accountId)?.currency ?? "USD";
  const parts: string[] = [];
  if (b.amount !== a.amount) parts.push(`amount ${formatAmount(b.amount, currency)} → ${formatAmount(a.amount, currency)}`);
  if (b.date !== a.date) parts.push(`date ${b.date} → ${a.date}`);
  if (b.payee !== a.payee && a.transferGroupId === null) parts.push(`payee “${b.payee}” → “${a.payee}”`);
  if (categoryText(b, names) !== categoryText(a, names)) parts.push(`category ${categoryText(b, names)} → ${categoryText(a, names)}`);
  if (b.accountId !== a.accountId) {
    parts.push(`account ${names.accounts.get(b.accountId)?.name ?? "?"} → ${names.accounts.get(a.accountId)?.name ?? "?"}`);
  }
  if (b.memo !== a.memo) parts.push("memo");
  return `Changed ${label(change.before, names)}${parts.length ? `: ${parts.join("; ")}` : ""}`;
}

/** True when two snapshots agree on everything but status (which isn't money). */
export function sameApartFromStatus(a: readonly Transaction[], b: readonly Transaction[]): boolean {
  const strip = (rows: readonly Transaction[]) =>
    JSON.stringify(
      [...rows]
        .map(({ status: _status, ...rest }) => rest)
        .sort((x, y) => x.id.localeCompare(y.id)),
    );
  return strip(a) === strip(b);
}
