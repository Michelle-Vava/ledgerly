import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Money } from "@/components/money";
import { ReconcileWorkspace, StartReconcileForm } from "@/components/reconcile-workspace";
import { statementBalanceForDisplay } from "@/domain/reconcile";
import { ACCOUNT_TYPE_INFO } from "@/domain/types";
import { formatDisplayDate } from "@/lib/format";
import { formatAmount } from "@/lib/money";
import { getReconcileView } from "@/server/queries";
import { cancelReconcile, undoReconcile } from "../../reconcile-actions";

export const metadata: Metadata = { title: "Reconcile" };

export default function ReconcilePage({ params, searchParams }: PageProps<"/accounts/[accountId]/reconcile">) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Suspense fallback={<div className="h-128 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Reconcile params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Reconcile({ params, searchParams }: Pick<PageProps<"/accounts/[accountId]/reconcile">, "params" | "searchParams">) {
  const { accountId } = await params;
  const { later } = await searchParams;
  const view = await getReconcileView(accountId, later === "1");
  if (!view) notFound();
  const { account, open, history } = view;
  const liability = ACCOUNT_TYPE_INFO[account.type].liability;
  const shown = (balance: number) => formatAmount(statementBalanceForDisplay(account, balance), account.currency);

  return (
    <>
      <header className="space-y-1">
        <Link href={`/accounts/${account.id}`} className="text-sm text-neutral-500 hover:underline">
          ← {account.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Reconcile {account.name}</h1>
        <p className="text-sm text-neutral-500">
          Tick each transaction that appears on your statement. When the difference reaches zero, they are confirmed and locked.
        </p>
      </header>

      {open ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>
              Statement of <strong>{formatDisplayDate(open.statementDate)}</strong>
              {liability ? " · amount owed " : " · closing balance "}
              <strong>{shown(open.statementBalance)}</strong>
            </span>
            <span className="flex items-center gap-4">
              <Link href={`/accounts/${account.id}/reconcile${later === "1" ? "" : "?later=1"}`} className="underline">
                {later === "1" ? "Hide transactions after the statement date" : "Also show transactions after the statement date"}
              </Link>
              <form action={cancelReconcile}>
                <input type="hidden" name="id" value={open.id} />
                <button type="submit" className="text-red-700 hover:underline dark:text-red-400">
                  Cancel this reconciliation
                </button>
              </form>
            </span>
          </div>
          <ReconcileWorkspace
            key={open.id}
            accountId={account.id}
            reconciliationId={open.id}
            currency={account.currency}
            statementBalance={open.statementBalance}
            statementBalanceLabel={shown(open.statementBalance)}
            reconciledBalance={view.reconciledBalance}
            candidates={view.candidates.map((t) => ({ id: t.id, date: t.date, payee: t.payee, memo: t.memo, amount: t.amount, pending: t.status === "pending" }))}
            initialSelected={view.selected}
          />
        </section>
      ) : (
        <section className="space-y-3 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
          <h2 className="text-sm font-semibold">Start with your statement</h2>
          <p className="text-sm text-neutral-500">
            Already reconciled: <Money amount={view.reconciledBalance} currency={account.currency} colorize={false} />
            {history[0] ? ` (up to ${formatDisplayDate(history[0].statementDate)})` : " (opening balance only)"}.
          </p>
          <StartReconcileForm accountId={account.id} liability={liability} today={view.today} currency={account.currency} />
        </section>
      )}

      {history.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Past reconciliations</h2>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 text-sm dark:divide-neutral-800 dark:border-neutral-800">
            {history.map((r, i) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
                <span>
                  Statement of {formatDisplayDate(r.statementDate)} · {shown(r.statementBalance)}
                  {r.adjustmentTransactionId && <span className="ml-2 text-xs text-amber-700 dark:text-amber-400">with an adjustment</span>}
                </span>
                {i === 0 && !open ? (
                  <form action={undoReconcile}>
                    <input type="hidden" name="accountId" value={account.id} />
                    <button type="submit" className="text-sm text-neutral-600 hover:underline dark:text-neutral-400" title="Unlocks its transactions and removes its adjustment">
                      Undo
                    </button>
                  </form>
                ) : (
                  <span className="text-xs text-neutral-500">Completed</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
