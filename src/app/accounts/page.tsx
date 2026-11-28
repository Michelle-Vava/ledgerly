import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Money } from "@/components/money";
import { ACCOUNT_TYPE_INFO } from "@/domain/types";
import { formatDisplayDate } from "@/lib/format";
import { getAccountSummaries, summarizeNetWorth, type AccountSummary } from "@/server/queries";

export const metadata: Metadata = { title: "Accounts" };

export default function AccountsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Accounts</h1>
          <p className="mt-1 text-sm text-neutral-500">Balances include pending transactions.</p>
        </div>
        <Link
          href="/accounts/new"
          className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          Add account
        </Link>
      </header>
      <Suspense fallback={<AccountsSkeleton />}>
        <AccountsOverview />
      </Suspense>
    </div>
  );
}

async function AccountsOverview() {
  const summaries = await getAccountSummaries();
  if (summaries.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
        No accounts yet.{" "}
        <Link href="/accounts/new" className="underline">
          Add your first account
        </Link>
        , or load the demo household from{" "}
        <Link href="/settings" className="underline">
          Settings
        </Link>
        .
      </p>
    );
  }

  const assets = summaries.filter((s) => !ACCOUNT_TYPE_INFO[s.account.type].liability);
  const liabilities = summaries.filter((s) => ACCOUNT_TYPE_INFO[s.account.type].liability);

  return (
    <>
      <section aria-label="Net worth" className="grid gap-4 sm:grid-cols-3">
        {summarizeNetWorth(summaries).map((t) => (
          <div key={t.currency} className="contents">
            <Stat label="Net worth" amount={t.netWorth} currency={t.currency} emphasis />
            <Stat label="Assets" amount={t.assets} currency={t.currency} />
            <Stat label="Liabilities" amount={t.liabilities} currency={t.currency} />
          </div>
        ))}
      </section>
      {assets.length > 0 && <AccountTable title="Assets" rows={assets} />}
      {liabilities.length > 0 && <AccountTable title="Liabilities" rows={liabilities} />}
    </>
  );
}

function Stat({
  label,
  amount,
  currency,
  emphasis = false,
}: {
  label: string;
  amount: number;
  currency: AccountSummary["account"]["currency"];
  emphasis?: boolean;
}) {
  return (
    <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</div>
      <Money
        amount={amount}
        currency={currency}
        colorize={false}
        className={`mt-1 block ${emphasis ? "text-2xl font-semibold" : "text-xl"}`}
      />
    </div>
  );
}

function AccountTable({ title, rows }: { title: string; rows: AccountSummary[] }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-neutral-500">{title}</h2>
      <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
            <tr>
              <th className="px-4 py-2 font-medium">Account</th>
              <th className="px-4 py-2 font-medium">Type</th>
              <th className="px-4 py-2 font-medium">Last activity</th>
              <th className="px-4 py-2 text-right font-medium">Cleared</th>
              <th className="px-4 py-2 text-right font-medium">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {rows.map(({ account, balance, clearedBalance, pendingCount, lastActivity }) => (
              <tr key={account.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900">
                <td className="px-4 py-3">
                  <Link href={`/accounts/${account.id}`} className="font-medium hover:underline">
                    {account.name}
                  </Link>
                  {account.archived && <span className="ml-2 rounded bg-neutral-200 px-1.5 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">Archived</span>}
                  {account.institution && <div className="text-xs text-neutral-500">{account.institution}</div>}
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                  {ACCOUNT_TYPE_INFO[account.type].label}
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">
                  {lastActivity ? formatDisplayDate(lastActivity) : "—"}
                  {pendingCount > 0 && (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                      {pendingCount} pending
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right text-neutral-600 dark:text-neutral-400">
                  <Money amount={clearedBalance} currency={account.currency} colorize={false} />
                </td>
                <td className="px-4 py-3 text-right font-medium">
                  <Money amount={balance} currency={account.currency} colorize={false} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AccountsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading accounts">
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
        ))}
      </div>
      <div className="h-48 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
    </div>
  );
}
