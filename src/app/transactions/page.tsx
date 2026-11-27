import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Money } from "@/components/money";
import {
  TRANSFERS,
  UNCATEGORIZED,
  isFiltered,
  parseFilter,
  toQueryString,
  type SortField,
  type TransactionFilter,
} from "@/domain/transaction-filter";
import type { Account, Category } from "@/domain/types";
import { formatDisplayDate } from "@/lib/format";
import { getTransactionsView } from "@/server/queries";

export const metadata: Metadata = { title: "Transactions" };

export default function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Transactions</h1>
          <p className="mt-1 text-sm text-neutral-500">Every account in one place. Filters are saved in the address bar.</p>
        </div>
        <Link
          href="/transactions/new"
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          Add transaction
        </Link>
      </header>
      <Suspense fallback={<ListSkeleton />}>
        <TransactionList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function TransactionList({ searchParams }: Pick<PageProps<"/transactions">, "searchParams">) {
  const params = await searchParams;
  const filter = parseFilter(params);
  const pageRaw = Number(Array.isArray(params.page) ? params.page[0] : (params.page ?? "1"));
  const view = await getTransactionsView(filter, Number.isInteger(pageRaw) ? pageRaw : 1);
  const { page, totals } = view;

  return (
    <>
      <FilterForm filter={filter} accounts={view.accounts} categories={view.categories} />

      <section aria-label="Totals" className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        {totals.length === 0 && <span className="text-neutral-500">No matching transactions.</span>}
        {totals.map((t) => (
          <div key={t.currency} className="flex flex-wrap gap-x-6 gap-y-1">
            <span className="text-neutral-500">
              {t.count.toLocaleString("en-US")} transaction{t.count === 1 ? "" : "s"}
            </span>
            <span>
              In <Money amount={t.inflow} currency={t.currency} />
            </span>
            <span>
              Out <Money amount={t.outflow} currency={t.currency} />
            </span>
            <span>
              Net <Money amount={t.inflow + t.outflow} currency={t.currency} />
            </span>
          </div>
        ))}
        {totals.length > 0 && <span className="text-neutral-400">Transfers between your accounts are not counted as in or out.</span>}
      </section>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
            <tr>
              <SortHeader filter={filter} field="date" label="Date" />
              <th className="px-4 py-2 font-medium">Account</th>
              <SortHeader filter={filter} field="payee" label="Payee" />
              <th className="px-4 py-2 font-medium">Category</th>
              <th className="px-4 py-2 font-medium">Memo</th>
              <SortHeader filter={filter} field="amount" label="Amount" align="right" />
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {page.items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-neutral-500">
                  Nothing matches these filters.{" "}
                  <Link href="/transactions" className="underline">
                    Clear filters
                  </Link>
                </td>
              </tr>
            )}
            {page.items.map(({ transaction: tx, account, categoryLabel }) => (
              <tr key={tx.id} className={tx.status === "pending" ? "text-neutral-500 italic" : ""}>
                <td className="whitespace-nowrap px-4 py-2">{formatDisplayDate(tx.date)}</td>
                <td className="whitespace-nowrap px-4 py-2">
                  <Link href={`/accounts/${account.id}`} className="text-neutral-600 hover:underline dark:text-neutral-400">
                    {account.name}
                  </Link>
                </td>
                <td className="px-4 py-2">
                  <Link
                    href={`/transactions/${tx.id}/edit?returnTo=${encodeURIComponent(`/transactions${toQueryString(filter, { page: page.page })}`)}`}
                    className="hover:underline"
                  >
                    {tx.payee}
                  </Link>
                  {tx.status === "pending" && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs not-italic text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                      Pending
                    </span>
                  )}
                </td>
                <td className="px-4 py-2 text-neutral-600 dark:text-neutral-400">{categoryLabel}</td>
                <td className="max-w-48 truncate px-4 py-2 text-neutral-500">{tx.memo}</td>
                <td className="px-4 py-2 text-right">
                  <Money amount={tx.amount} currency={account.currency} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {page.pageCount > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          <span className="text-neutral-500">
            Page {page.page} of {page.pageCount}
          </span>
          <div className="flex gap-2">
            <PageLink filter={filter} page={page.page - 1} disabled={page.page <= 1} label="← Previous" />
            <PageLink filter={filter} page={page.page + 1} disabled={page.page >= page.pageCount} label="Next →" />
          </div>
        </nav>
      )}
    </>
  );
}

const fieldClass =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900";

/**
 * A plain GET form: submitting it just changes the URL, so filtering works
 * without client-side JavaScript and every result has a shareable address.
 * Changing filters always starts again at page 1, because no "page" field is sent.
 */
function FilterForm({ filter, accounts, categories }: { filter: TransactionFilter; accounts: Account[]; categories: Category[] }) {
  const groups = [...new Set(categories.map((c) => c.group))];
  return (
    <form
      method="get"
      action="/transactions"
      role="search"
      className="grid gap-3 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2 lg:grid-cols-6 dark:border-neutral-800"
    >
      <label className="space-y-1 lg:col-span-2">
        <span className="text-xs font-medium text-neutral-500">Search</span>
        <input name="q" type="search" defaultValue={filter.search} placeholder="Payee, memo or amount" className={fieldClass} />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">Account</span>
        <select name="account" defaultValue={filter.accountId ?? ""} className={fieldClass}>
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">Category</span>
        <select name="category" defaultValue={filter.category ?? ""} className={fieldClass}>
          <option value="">All categories</option>
          <option value={UNCATEGORIZED}>Uncategorized</option>
          <option value={TRANSFERS}>Transfers</option>
          {groups.map((group) => (
            <optgroup key={group} label={group}>
              {categories
                .filter((c) => c.group === group)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">From</span>
        <input name="from" type="date" defaultValue={filter.from ?? ""} className={fieldClass} />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">To</span>
        <input name="to" type="date" defaultValue={filter.to ?? ""} className={fieldClass} />
      </label>
      <label className="space-y-1">
        <span className="text-xs font-medium text-neutral-500">Status</span>
        <select name="status" defaultValue={filter.status ?? ""} className={fieldClass}>
          <option value="">Any status</option>
          <option value="pending">Pending</option>
          <option value="cleared">Cleared</option>
          <option value="reconciled">Reconciled</option>
        </select>
      </label>
      {/* Keep the current sort when filters change. */}
      {filter.sort !== "date" && <input type="hidden" name="sort" value={filter.sort} />}
      {filter.direction !== "desc" && <input type="hidden" name="dir" value={filter.direction} />}
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-5 lg:justify-end">
        {isFiltered(filter) && (
          <Link href="/transactions" className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:underline dark:text-neutral-400">
            Clear
          </Link>
        )}
        <button
          type="submit"
          className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          Apply
        </button>
      </div>
    </form>
  );
}

function SortHeader({
  filter,
  field,
  label,
  align = "left",
}: {
  filter: TransactionFilter;
  field: SortField;
  label: string;
  align?: "left" | "right";
}) {
  const active = filter.sort === field;
  // Clicking the active column flips direction; a new column starts descending.
  const next: TransactionFilter = { ...filter, sort: field, direction: active && filter.direction === "desc" ? "asc" : "desc" };
  const arrow = active ? (filter.direction === "desc" ? " ↓" : " ↑") : "";
  return (
    <th
      className={`px-4 py-2 font-medium ${align === "right" ? "text-right" : ""}`}
      aria-sort={active ? (filter.direction === "desc" ? "descending" : "ascending") : undefined}
    >
      <Link href={`/transactions${toQueryString(next)}`} className={`hover:underline ${active ? "text-neutral-900 dark:text-neutral-100" : ""}`}>
        {label}
        {arrow}
      </Link>
    </th>
  );
}

function PageLink({ filter, page, disabled, label }: { filter: TransactionFilter; page: number; disabled: boolean; label: string }) {
  const cls = "rounded-md border border-neutral-200 px-3 py-1.5 dark:border-neutral-800";
  if (disabled) return <span className={`${cls} cursor-not-allowed opacity-40`}>{label}</span>;
  return (
    <Link href={`/transactions${toQueryString(filter, { page })}`} className={`${cls} hover:bg-neutral-50 dark:hover:bg-neutral-900`}>
      {label}
    </Link>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading transactions">
      <div className="h-28 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
      <div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
    </div>
  );
}
