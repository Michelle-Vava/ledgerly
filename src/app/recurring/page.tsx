import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Money } from "@/components/money";
import { OccurrenceActions, ScheduleForm } from "@/components/recurring-forms";
import { describeFrequency } from "@/domain/recurring";
import { formatDisplayDate } from "@/lib/format";
import { getRecurringView, UPCOMING_DAYS } from "@/server/queries";
import { createFromSuggestion, deleteSchedule } from "./actions";

export const metadata: Metadata = { title: "Recurring" };

export default function RecurringPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Recurring</h1>
        <p className="mt-1 text-sm text-neutral-500">Bills, paychecks and transfers that repeat, and what they mean for your balances.</p>
      </header>
      <Suspense fallback={<div className="h-[32rem] animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Recurring />
      </Suspense>
    </div>
  );
}

const sectionTitle = "text-sm font-semibold uppercase tracking-wide text-neutral-500";

async function Recurring() {
  const view = await getRecurringView();
  const overdue = view.upcoming.filter((u) => u.overdue).length;

  return (
    <>
      <section aria-label="Forecast" className="space-y-3">
        <h2 className={sectionTitle}>Next {UPCOMING_DAYS} days</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {view.forecast.map((f) => (
            <div
              key={f.accountId}
              className={`rounded-lg border p-4 ${f.goesNegative ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40" : "border-neutral-200 dark:border-neutral-800"}`}
            >
              <div className="text-sm font-medium">{f.account.name}</div>
              <dl className="mt-2 space-y-1 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-neutral-500">Now</dt>
                  <dd>
                    <Money amount={f.today} currency={f.account.currency} colorize={false} />
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-neutral-500">Lowest</dt>
                  <dd className={f.goesNegative ? "font-semibold text-red-700 dark:text-red-400" : ""}>
                    <Money amount={f.lowest} currency={f.account.currency} colorize={false} />
                    {f.lowest !== f.today && <span className="ml-1 text-xs text-neutral-500">{formatDisplayDate(f.lowestOn)}</span>}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-neutral-500">In {UPCOMING_DAYS} days</dt>
                  <dd>
                    <Money amount={f.end} currency={f.account.currency} colorize={false} />
                  </dd>
                </div>
              </dl>
              {f.goesNegative && <p className="mt-2 text-xs text-red-700 dark:text-red-400">Scheduled payments would overdraw this account.</p>}
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Upcoming" className="space-y-3">
        <h2 className={sectionTitle}>
          Upcoming{overdue > 0 && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs normal-case text-red-800 dark:bg-red-900/40 dark:text-red-300">{overdue} overdue</span>}
        </h2>
        {view.upcoming.length === 0 ? (
          <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700">
            Nothing due in the next {UPCOMING_DAYS} days.
          </p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {view.upcoming.map((u) => {
              const signed = u.schedule.kind === "expense" || u.schedule.kind === "transfer" ? -u.schedule.amount : u.schedule.amount;
              return (
                <li key={`${u.schedule.id}:${u.occurrence.index}`} className={`grid gap-2 px-4 py-3 text-sm sm:grid-cols-[8rem_1fr_8rem_auto] sm:items-center ${u.overdue ? "bg-red-50/60 dark:bg-red-950/20" : ""}`}>
                  <span className={u.overdue ? "font-medium text-red-700 dark:text-red-400" : ""}>
                    {formatDisplayDate(u.occurrence.due)}
                    {u.occurrence.due !== u.occurrence.nominal && (
                      <span className="block text-xs text-neutral-500" title="Moved because the usual date falls on a weekend">
                        (usually {formatDisplayDate(u.occurrence.nominal)})
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="font-medium">{u.schedule.name}</span>
                    <span className="text-neutral-500">
                      {" "}
                      · {u.account.name}
                      {u.toAccount ? ` → ${u.toAccount.name}` : ""}
                    </span>
                    {u.likelyPayment && (
                      <span className="block text-xs text-emerald-700 dark:text-emerald-400">
                        Looks already paid: {u.likelyPayment.payee}, {formatDisplayDate(u.likelyPayment.date)}
                      </span>
                    )}
                  </span>
                  <span className="text-right">
                    <Money amount={signed} currency={u.account.currency} />
                  </span>
                  <OccurrenceActions id={u.schedule.id} index={u.occurrence.index} likelyPaymentId={u.likelyPayment?.id ?? null} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Schedules" className="space-y-3">
        <h2 className={sectionTitle}>Schedules</h2>
        {view.schedules.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500 dark:bg-neutral-900">
                <tr>
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">How often</th>
                  <th className="px-4 py-2 font-medium">Account</th>
                  <th className="px-4 py-2 font-medium">Next</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {view.schedules.map(({ schedule: s, frequency, next, account, category }) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2">
                      <span className="font-medium">{s.name}</span>
                      {category && <span className="block text-xs text-neutral-500">{category.name}</span>}
                    </td>
                    <td className="px-4 py-2 text-neutral-600 dark:text-neutral-400">
                      {frequency}
                      {s.endDate && <span className="block text-xs">until {formatDisplayDate(s.endDate)}</span>}
                    </td>
                    <td className="px-4 py-2 text-neutral-600 dark:text-neutral-400">{account?.name ?? "—"}</td>
                    <td className="px-4 py-2">{next ? formatDisplayDate(next.due) : <span className="text-neutral-500">Finished</span>}</td>
                    <td className="px-4 py-2 text-right">
                      {account && <Money amount={s.kind === "income" ? s.amount : -s.amount} currency={account.currency} />}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <form action={deleteSchedule}>
                        <input type="hidden" name="id" value={s.id} />
                        <button type="submit" className="text-sm text-red-700 hover:underline dark:text-red-400">
                          Delete
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
          <h3 className="mb-3 text-sm font-semibold">New schedule</h3>
          <ScheduleForm accounts={view.accounts} categories={view.categories} today={view.today} />
        </div>
      </section>

      {view.suggestions.length > 0 && (
        <section aria-label="Detected" className="space-y-3">
          <h2 className={sectionTitle}>Found in your history</h2>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {view.suggestions.map((s) => (
              <li key={`${s.accountId}|${s.name}|${s.kind}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{s.name}</span>
                  <span className="text-neutral-500"> · {s.account?.name}</span>
                  <span className="block text-xs text-neutral-500">
                    {describeFrequency({ unit: s.unit, interval: s.interval, startDate: s.lastDate, weekendRule: "none" })} · seen {s.count} times · last{" "}
                    {formatDisplayDate(s.lastDate)}
                    {s.amountVaries && " · amount varies"}
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  {s.account && <Money amount={s.kind === "income" ? s.amount : -s.amount} currency={s.account.currency} />}
                  <form action={createFromSuggestion}>
                    <input type="hidden" name="key" value={`${s.accountId}|${s.name}|${s.kind}`} />
                    <button type="submit" className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
                      Create schedule
                    </button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-500">
            Want to check one first?{" "}
            <Link href="/transactions" className="underline">
              Search your transactions
            </Link>{" "}
            for the payee.
          </p>
        </section>
      )}
    </>
  );
}
