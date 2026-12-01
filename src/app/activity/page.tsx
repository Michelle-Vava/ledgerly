import type { Metadata } from "next";
import { Suspense } from "react";
import { Money } from "@/components/money";
import { UndoButton } from "@/components/undo-button";
import { getActivityView } from "@/server/queries";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Activity</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Every change to money is kept in a double-entry journal that is never edited: changes are recorded as reversals and new entries, so the
          full history stays intact.
        </p>
      </header>
      <Suspense fallback={<div className="h-128 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Activity />
      </Suspense>
    </div>
  );
}

const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

async function Activity() {
  const { items, check, trialBalance, canWrite } = await getActivityView();
  const totals = new Map<string, number>();
  for (const l of trialBalance) totals.set(l.currency, (totals.get(l.currency) ?? 0) + l.balance);

  return (
    <>
      <section
        aria-label="Ledger check"
        className={`rounded-lg border p-4 text-sm ${check.ok ? "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30" : "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30"}`}
      >
        <p className="font-medium">
          <span aria-hidden>{check.ok ? "✓ " : "▲ "}</span>
          {check.ok ? "The books balance." : "The journal and the ledger disagree."}
        </p>
        <p className="mt-1 text-neutral-600 dark:text-neutral-400">
          {check.operations.toLocaleString("en-US")} changes · {check.entries.toLocaleString("en-US")} journal entries · {check.postings.toLocaleString("en-US")} postings.
          {check.ok && " Every entry sums to zero, and every account and category balance matches the journal."}
        </p>
        {!check.ok && (
          <ul className="mt-2 list-disc pl-5 text-red-800 dark:text-red-300">
            {check.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Recent changes" className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Recent changes</h2>
        {items.length === 0 ? (
          <p className="text-sm text-neutral-500">No changes yet.</p>
        ) : (
          <ol className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {items.map((item) => (
              <li key={item.id} className="flex gap-4 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{item.label}</span>
                    <span className="text-xs text-neutral-500">
                      {item.actorName ?? "System"} · {when.format(new Date(item.at))}
                    </span>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-neutral-600 dark:text-neutral-400">
                    {item.lines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                    {item.more > 0 && <li className="text-xs text-neutral-500">…and {item.more.toLocaleString("en-US")} more</li>}
                  </ul>
                </div>
                {canWrite && item.undoProblem === null && <UndoButton operationId={item.id} label={item.label} />}
              </li>
            ))}
          </ol>
        )}
      </section>

      <details className="rounded-lg border border-neutral-200 p-4 text-sm dark:border-neutral-800">
        <summary className="cursor-pointer font-medium">Trial balance</summary>
        <p className="mt-2 text-neutral-500">
          Every ledger account’s balance from the journal. In double-entry bookkeeping they always add up to zero: money only ever moves between them.
        </p>
        <table className="mt-3 w-full">
          <thead className="text-left text-xs text-neutral-500">
            <tr>
              <th className="py-1 font-medium">Ledger account</th>
              <th className="py-1 font-medium">Type</th>
              <th className="py-1 text-right font-medium">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {trialBalance.map((l) => (
              <tr key={`${l.ledgerAccount}|${l.currency}`}>
                <td className="py-1">{l.name}</td>
                <td className="py-1 text-neutral-500">{l.kind}</td>
                <td className="py-1 text-right">
                  <Money amount={l.balance} currency={l.currency} colorize={false} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-neutral-300 font-semibold dark:border-neutral-700">
            {[...totals].map(([currency, total]) => (
              <tr key={currency}>
                <td className="py-1" colSpan={2}>
                  Total ({currency})
                </td>
                <td className="py-1 text-right">
                  <Money amount={total} currency={currency as Parameters<typeof Money>[0]["currency"]} colorize={false} />
                </td>
              </tr>
            ))}
          </tfoot>
        </table>
      </details>
    </>
  );
}
