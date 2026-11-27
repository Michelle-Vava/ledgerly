/**
 * Filtering and sorting for the transactions list.
 *
 * The filter lives in the URL query string, so a filtered view can be
 * bookmarked, shared, and navigated with the back button. `parseFilter` reads
 * untrusted query values and quietly drops anything invalid; `toQueryString`
 * writes the filter back, leaving out defaults to keep URLs short.
 */
import { compareDates, isISODate, type ISODate } from "@/lib/dates";
import { parseAmount, type CurrencyCode } from "@/lib/money";
import type { Account, Transaction, TransactionStatus } from "./types";

export const SORT_FIELDS = ["date", "amount", "payee"] as const;
export type SortField = (typeof SORT_FIELDS)[number];
export type SortDirection = "asc" | "desc";

const STATUSES: readonly TransactionStatus[] = ["pending", "cleared", "reconciled"];

/** Special category filter values alongside real category ids. */
export const UNCATEGORIZED = "uncategorized";
export const TRANSFERS = "transfers";

export interface TransactionFilter {
  /** Matches payee, memo, split memos, or the exact amount ("12.30"). */
  search: string;
  accountId: string | null;
  /** A category id, UNCATEGORIZED, or TRANSFERS. */
  category: string | null;
  status: TransactionStatus | null;
  from: ISODate | null;
  to: ISODate | null;
  sort: SortField;
  direction: SortDirection;
}

export const DEFAULT_FILTER: TransactionFilter = {
  search: "",
  accountId: null,
  category: null,
  status: null,
  from: null,
  to: null,
  sort: "date",
  direction: "desc",
};

export type QueryParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** Reads a filter from URL query parameters, ignoring invalid values. */
export function parseFilter(params: QueryParams): TransactionFilter {
  const search = first(params.q).slice(0, 200);
  const accountId = first(params.account) || null;
  const category = first(params.category) || null;
  const statusRaw = first(params.status);
  const status = (STATUSES as readonly string[]).includes(statusRaw) ? (statusRaw as TransactionStatus) : null;
  let from = isISODate(first(params.from)) ? first(params.from) : null;
  let to = isISODate(first(params.to)) ? first(params.to) : null;
  // A reversed range is almost always a slip; swap it rather than show nothing.
  if (from && to && compareDates(from, to) > 0) [from, to] = [to, from];
  const sortRaw = first(params.sort);
  const sort = (SORT_FIELDS as readonly string[]).includes(sortRaw) ? (sortRaw as SortField) : "date";
  const direction: SortDirection = first(params.dir) === "asc" ? "asc" : "desc";
  return { search, accountId, category, status, from, to, sort, direction };
}

/** Writes a filter as a query string ("?q=rent&sort=amount"), omitting defaults. */
export function toQueryString(filter: TransactionFilter, extra: Record<string, string | number> = {}): string {
  const params = new URLSearchParams();
  if (filter.search) params.set("q", filter.search);
  if (filter.accountId) params.set("account", filter.accountId);
  if (filter.category) params.set("category", filter.category);
  if (filter.status) params.set("status", filter.status);
  if (filter.from) params.set("from", filter.from);
  if (filter.to) params.set("to", filter.to);
  if (filter.sort !== DEFAULT_FILTER.sort) params.set("sort", filter.sort);
  if (filter.direction !== DEFAULT_FILTER.direction) params.set("dir", filter.direction);
  for (const [key, value] of Object.entries(extra)) params.set(key, String(value));
  const s = params.toString();
  return s ? `?${s}` : "";
}

export function isFiltered(filter: TransactionFilter): boolean {
  return Boolean(filter.search || filter.accountId || filter.category || filter.status || filter.from || filter.to);
}

function matchesCategory(tx: Transaction, category: string): boolean {
  if (category === TRANSFERS) return tx.transferGroupId !== null;
  if (category === UNCATEGORIZED) {
    return tx.transferGroupId === null && tx.categoryId === null && tx.splits.length === 0;
  }
  return tx.categoryId === category || tx.splits.some((s) => s.categoryId === category);
}

/**
 * Applies `filter` and returns a new, sorted array. `accounts` supplies each
 * transaction's currency, so "12.30" is read correctly for yen or dinar too.
 */
export function applyFilter(
  transactions: readonly Transaction[],
  filter: TransactionFilter,
  accounts: ReadonlyMap<string, Account>,
): Transaction[] {
  const needle = filter.search.toLowerCase();
  const amountByCurrency = new Map<CurrencyCode, number | null>();
  const searchAmount = (currency: CurrencyCode): number | null => {
    if (!amountByCurrency.has(currency)) {
      const parsed = needle && /\d/.test(needle) ? parseAmount(needle, currency) : null;
      amountByCurrency.set(currency, parsed === null ? null : Math.abs(parsed));
    }
    return amountByCurrency.get(currency) ?? null;
  };

  const result = transactions.filter((tx) => {
    if (filter.accountId && tx.accountId !== filter.accountId) return false;
    if (filter.status && tx.status !== filter.status) return false;
    if (filter.from && compareDates(tx.date, filter.from) < 0) return false;
    if (filter.to && compareDates(tx.date, filter.to) > 0) return false;
    if (filter.category && !matchesCategory(tx, filter.category)) return false;
    if (needle) {
      const text =
        tx.payee.toLowerCase().includes(needle) ||
        tx.memo.toLowerCase().includes(needle) ||
        tx.splits.some((s) => s.memo.toLowerCase().includes(needle));
      const currency = accounts.get(tx.accountId)?.currency;
      const amount = currency !== undefined && searchAmount(currency) === Math.abs(tx.amount);
      if (!text && !amount) return false;
    }
    return true;
  });

  const sign = filter.direction === "asc" ? 1 : -1;
  const byChronology = (a: Transaction, b: Transaction) =>
    compareDates(a.date, b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

  result.sort((a, b) => {
    let primary = 0;
    if (filter.sort === "amount") primary = a.amount - b.amount;
    else if (filter.sort === "payee") primary = a.payee.localeCompare(b.payee, "en", { sensitivity: "base" });
    // Ties (and the date sort itself) fall back to chronological order, so
    // the result is stable no matter how the input was ordered.
    return sign * (primary || byChronology(a, b));
  });
  return result;
}

export interface FilterTotals {
  currency: CurrencyCode;
  count: number;
  /** Money in, excluding transfers between your own accounts. */
  inflow: number;
  /** Money out (negative), excluding transfers. */
  outflow: number;
}

/** Totals per currency for the filtered rows. */
export function totalsByCurrency(
  transactions: readonly Transaction[],
  accounts: ReadonlyMap<string, Account>,
): FilterTotals[] {
  const totals = new Map<CurrencyCode, FilterTotals>();
  for (const tx of transactions) {
    const currency = accounts.get(tx.accountId)?.currency;
    if (!currency) continue;
    const t = totals.get(currency) ?? { currency, count: 0, inflow: 0, outflow: 0 };
    t.count += 1;
    if (tx.transferGroupId === null) {
      if (tx.amount > 0) t.inflow += tx.amount;
      else t.outflow += tx.amount;
    }
    totals.set(currency, t);
  }
  return [...totals.values()];
}
