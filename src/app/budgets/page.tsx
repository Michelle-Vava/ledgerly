import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BudgetEditor } from "@/components/budget-editor";
import { Money } from "@/components/money";
import { formatMonth, shiftMonth } from "@/domain/budgets";
import { getBudgetView } from "@/server/queries";

export const metadata: Metadata = { title: "Budgets" };

export default function BudgetsPage({ searchParams }: PageProps<"/budgets">) {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Suspense fallback={<div className="h-[32rem] animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Budget searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Budget({ searchParams }: Pick<PageProps<"/budgets">, "searchParams">) {
  const { month: raw } = await searchParams;
  const { budget, currentMonth, averages, hasPreviousBudgets } = await getBudgetView(Array.isArray(raw) ? raw[0] : raw);
  const { month, currency, totals } = budget;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <MonthLink month={shiftMonth(month, -1)} label="←" title="Previous month" />
          <h1 className="min-w-48 text-center text-2xl font-semibold tracking-tight">{formatMonth(month)}</h1>
          <MonthLink month={shiftMonth(month, 1)} label="→" title="Next month" />
          {month !== currentMonth && (
            <Link href="/budgets" className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
              This month
            </Link>
          )}
        </div>
        <p className="text-sm text-neutral-500">Transfers between your accounts don’t count as spending.</p>
      </header>

      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-4">
        <Stat label="Income this month" amount={totals.income} currency={currency} />
        <Stat label="Budgeted" amount={totals.budgeted} currency={currency} />
        <Stat
          label={totals.unassigned >= 0 ? "Left to budget" : "Budgeted beyond income"}
          amount={totals.unassigned}
          currency={currency}
          tone={totals.unassigned < 0 ? "bad" : undefined}
        />
        <Stat label="Spent" amount={totals.spent} currency={currency} />
      </section>

      <BudgetEditor
        // Fresh editor state for each month, and after each save brings new numbers.
        key={`${month}|${budget.lines.map((l) => `${l.category.id}:${l.budgeted}:${l.rollover}`).join(",")}`}
        month={month}
        currency={currency}
        lines={budget.lines}
        averages={averages}
        hasPreviousBudgets={hasPreviousBudgets}
      />
    </>
  );
}

function MonthLink({ month, label, title }: { month: string; label: string; title: string }) {
  return (
    <Link
      href={`/budgets?month=${month}`}
      aria-label={title}
      title={title}
      className="rounded-md border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
    >
      {label}
    </Link>
  );
}

function Stat({ label, amount, currency, tone }: { label: string; amount: number; currency: Parameters<typeof Money>[0]["currency"]; tone?: "bad" }) {
  return (
    <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</div>
      <Money amount={amount} currency={currency} colorize={false} className={`mt-1 block text-xl ${tone === "bad" ? "text-red-700 dark:text-red-400" : ""}`} />
    </div>
  );
}
