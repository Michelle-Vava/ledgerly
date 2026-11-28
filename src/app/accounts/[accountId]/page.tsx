import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Money } from "@/components/money";
import { ACCOUNT_TYPE_INFO } from "@/domain/types";
import { formatDisplayDate } from "@/lib/format";
import { getAccountRegister } from "@/server/queries";

/*
 * Not async on purpose: the header link and the Suspense fallback form a
 * static shell, and only <Register> waits for the URL and the database.
 */
export default function AccountRegisterPage({ params, searchParams }: PageProps<"/accounts/[accountId]">) {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link href="/accounts" className="text-sm text-neutral-500 hover:underline">
        ← All accounts
      </Link>
      <Suspense fallback={<RegisterSkeleton />}>
        <Register params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Register({ params, searchParams }: Pick<PageProps<"/accounts/[accountId]">, "params" | "searchParams">) {
  const { accountId } = await params;
  const { page: pageParam } = await searchParams;
  const requested = Number(Array.isArray(pageParam) ? pageParam[0] : (pageParam ?? "1"));

  const view = await getAccountRegister(accountId, Number.isInteger(requested) ? requested : 1);
  if (!view) notFound();

  const { account, totals, page } = view;
  const currency = account.currency;

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{account.name}</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {ACCOUNT_TYPE_INFO[account.type].label}
            {account.institution ? ` · ${account.institution}` : ""} · opened {formatDisplayDate(account.openingDate)} ·{" "}
            <Link href={`/accounts/${account.id}/edit`} className="underline">
              Edit account
            </Link>{" "}
            ·{" "}
            <Link href={`/accounts/${account.id}/reconcile`} className="underline">
              Reconcile
            </Link>
          </p>
        </div>
        <Link
          href={`/transactions/new?account=${account.id}&returnTo=${encodeURIComponent(`/accounts/${account.id}`)}`}
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          Add transaction
        </Link>
        <dl className="flex gap-8 text-right">
          <div>
            <dt className="text-xs uppercase tracking-wide text-neutral-500">Cleared</dt>
            <dd className="text-lg">
              <Money amount={totals.clearedBalance} currency={currency} colorize={false} />
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-neutral-500">
              Balance{totals.pendingCount > 0 ? ` (${totals.pendingCount} pending)` : ""}
            </dt>
            <dd className="text-2xl font-semibold">
              <Money amount={totals.balance} currency={currency} colorize={false} />
            </dd>
          </div>
        </dl>
      </header>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
            <tr>
              <th className="px-4 py-2 font-medium">Date</th>
              <th className="px-4 py-2 font-medium">Payee</th>
              <th className="px-4 py-2 font-medium">Category</th>
              <th className="px-4 py-2 font-medium">Memo</th>
              <th className="px-4 py-2 text-right font-medium">Amount</th>
              <th className="px-4 py-2 text-right font-medium">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {page.items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-500">
                  No transactions yet.
                </td>
              </tr>
            )}
            {page.items.map(({ transaction: tx, runningBalance, categoryLabel }) => (
              <tr key={tx.id} className={tx.status === "pending" ? "text-neutral-500 italic" : ""}>
                <td className="whitespace-nowrap px-4 py-2">{formatDisplayDate(tx.date)}</td>
                <td className="px-4 py-2">
                  <Link
                    href={`/transactions/${tx.id}/edit?returnTo=${encodeURIComponent(`/accounts/${account.id}?page=${page.page}`)}`}
                    className="hover:underline"
                  >
                    {tx.payee}
                  </Link>
                  {tx.status === "reconciled" && (
                    <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs not-italic text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300" title="Matched to a bank statement and locked">
                      Reconciled
                    </span>
                  )}
                  {tx.status === "pending" && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs not-italic text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                      Pending
                    </span>
                  )}
                </td>
                <td className="px-4 py-2 text-neutral-600 dark:text-neutral-400">{categoryLabel}</td>
                <td className="max-w-48 truncate px-4 py-2 text-neutral-500">{tx.memo}</td>
                <td className="px-4 py-2 text-right">
                  <Money amount={tx.amount} currency={currency} />
                </td>
                <td className="px-4 py-2 text-right">
                  <Money amount={runningBalance} currency={currency} colorize={false} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {page.pageCount > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm">
          <span className="text-neutral-500">
            Page {page.page} of {page.pageCount} · {page.total} transactions
          </span>
          <div className="flex gap-2">
            <PageLink accountId={account.id} page={page.page - 1} disabled={page.page <= 1} label="← Newer" />
            <PageLink accountId={account.id} page={page.page + 1} disabled={page.page >= page.pageCount} label="Older →" />
          </div>
        </nav>
      )}
    </>
  );
}

function PageLink({ accountId, page, disabled, label }: { accountId: string; page: number; disabled: boolean; label: string }) {
  const cls = "rounded-md border border-neutral-200 px-3 py-1.5 dark:border-neutral-800";
  if (disabled) return <span className={`${cls} cursor-not-allowed opacity-40`}>{label}</span>;
  return (
    <Link href={`/accounts/${accountId}?page=${page}`} className={`${cls} hover:bg-neutral-50 dark:hover:bg-neutral-900`}>
      {label}
    </Link>
  );
}

function RegisterSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading account">
      <div className="h-16 w-72 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
      <div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
    </div>
  );
}
