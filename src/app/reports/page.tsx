import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ColumnChart } from "@/components/charts/column-chart";
import { LineChart } from "@/components/charts/line-chart";
import { RankedBars } from "@/components/charts/ranked-bars";
import { ChartCard } from "@/components/charts/shared";
import { formatMonth } from "@/domain/budgets";
import { OTHER_ID, REPORT_RANGES, UNCATEGORIZED_ID, relativeChange, type ReportRange } from "@/domain/reports";
import { endOfMonth } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { getReportsView } from "@/server/queries";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
      <Suspense fallback={<div className="h-[40rem] animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const th = "px-3 py-1.5 text-left text-xs font-medium text-neutral-500";
const td = "px-3 py-1.5 tabular-nums";

async function Reports({ searchParams }: Pick<PageProps<"/reports">, "searchParams">) {
  const { range: raw } = await searchParams;
  const view = await getReportsView(Array.isArray(raw) ? raw[0] : raw);
  const { currency, summary, previous, months } = view;
  const money = (v: number) => formatAmount(v, currency);
  const from = `${months[0]}-01`;
  const to = endOfMonth(`${months[months.length - 1]}-01`);
  const periodText = months.length === 1 ? formatMonth(months[0]) : `${formatMonth(months[0])} – ${formatMonth(months[months.length - 1])}`;

  return (
    <>
      {/* One filter row, above everything it scopes: every number below uses this range. */}
      <nav aria-label="Date range" className="flex flex-wrap items-center gap-2">
        {(Object.keys(REPORT_RANGES) as ReportRange[]).map((r) => (
          <Link
            key={r}
            href={`/reports?range=${r}`}
            aria-current={r === view.range ? "page" : undefined}
            className={`rounded-md border px-3 py-1.5 text-sm ${
              r === view.range
                ? "border-neutral-900 bg-neutral-900 font-medium text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
                : "border-neutral-300 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
            }`}
          >
            {r === view.range && <span aria-hidden>✓ </span>}
            {REPORT_RANGES[r].label}
          </Link>
        ))}
        <span className="ml-auto text-sm text-neutral-500">{periodText}</span>
      </nav>

      {view.excludedCurrencies.length > 0 && (
        <p className="text-xs text-neutral-500">Figures are in {currency}. Accounts in {view.excludedCurrencies.join(", ")} are not included.</p>
      )}

      <section aria-label="Summary" className="viz-root grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Income" value={money(summary.income)} delta={previous ? relativeChange(previous.income, summary.income) : null} upIsGood />
        <StatTile label="Spending" value={money(summary.spending)} delta={previous ? relativeChange(previous.spending, summary.spending) : null} upIsGood={false} />
        <StatTile label="Saved" value={money(summary.net)} delta={previous ? relativeChange(previous.net, summary.net) : null} upIsGood />
        <StatTile
          label="Savings rate"
          value={summary.savingsRate === null ? "—" : `${Math.round(summary.savingsRate * 100)}%`}
          delta={null}
          note={summary.savingsRate === null ? "No income in this period" : "of income kept"}
        />
      </section>

      <ChartCard
        title="Income and spending by month"
        subtitle="Transfers between your accounts are left out."
        table={
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>Month</th>
                <th className={`${th} text-right`}>Income</th>
                <th className={`${th} text-right`}>Spending</th>
                <th className={`${th} text-right`}>Saved</th>
              </tr>
            </thead>
            <tbody>
              {view.flows.map((f) => (
                <tr key={f.month}>
                  <td className="px-3 py-1.5">{formatMonth(f.month)}</td>
                  <td className={`${td} text-right`}>{money(f.income)}</td>
                  <td className={`${td} text-right`}>{money(f.spending)}</td>
                  <td className={`${td} text-right`}>{money(f.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        <ColumnChart
          ariaLabel={`Income and spending by month, ${periodText}`}
          currency={currency}
          series={[
            { name: "Income", color: "var(--viz-series-1)" },
            { name: "Spending", color: "var(--viz-series-2)" },
          ]}
          groups={view.flows.map((f) => ({ month: f.month, values: [f.income, f.spending] }))}
        />
      </ChartCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Spending by category"
          subtitle="Click a bar to see its transactions."
          table={
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Category</th>
                  <th className={`${th} text-right`}>Spent</th>
                  <th className={`${th} text-right`}>Share</th>
                </tr>
              </thead>
              <tbody>
                {view.categories.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-1.5">{c.name}</td>
                    <td className={`${td} text-right`}>{money(c.amount)}</td>
                    <td className={`${td} text-right`}>{Math.round(c.share * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <RankedBars
            ariaLabel={`Spending by category, ${periodText}`}
            currency={currency}
            rows={view.categories.map((c) => ({
              key: c.id,
              label: c.name,
              value: c.amount,
              share: c.share,
              href:
                c.id === OTHER_ID
                  ? undefined
                  : `/transactions?category=${c.id === UNCATEGORIZED_ID ? "uncategorized" : encodeURIComponent(c.id)}&from=${from}&to=${to}`,
            }))}
          />
        </ChartCard>

        <ChartCard
          title="Net worth"
          subtitle="Everything you own minus everything you owe, at each month end."
          table={
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Month end</th>
                  <th className={`${th} text-right`}>Net worth</th>
                </tr>
              </thead>
              <tbody>
                {view.netWorth.map((p) => (
                  <tr key={p.month}>
                    <td className="px-3 py-1.5">{formatMonth(p.month)}</td>
                    <td className={`${td} text-right`}>{money(p.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <LineChart ariaLabel={`Net worth by month, ${periodText}`} currency={currency} seriesName="Net worth" points={view.netWorth.map((p) => ({ month: p.month, value: p.value }))} />
        </ChartCard>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Where the money went</h2>
        {view.payees.length === 0 ? (
          <p className="text-sm text-neutral-500">No spending in this period.</p>
        ) : (
          <table className="w-full overflow-hidden rounded-lg border border-neutral-200 text-sm dark:border-neutral-800">
            <thead className="bg-neutral-50 dark:bg-neutral-900">
              <tr>
                <th className={th}>Payee</th>
                <th className={`${th} text-right`}>Payments</th>
                <th className={`${th} text-right`}>Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {view.payees.map((p) => (
                <tr key={p.payee}>
                  <td className="px-3 py-1.5">
                    <Link href={`/transactions?q=${encodeURIComponent(p.payee)}&from=${from}&to=${to}`} className="hover:underline">
                      {p.payee}
                    </Link>
                  </td>
                  <td className={`${td} text-right`}>{p.count}</td>
                  <td className={`${td} text-right`}>{money(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

/**
 * A stat tile: label, value, and an optional change vs. the previous period
 * of the same length. The change carries an arrow and a sign, so direction
 * never depends on colour alone; colour says whether the change is good.
 */
function StatTile({ label, value, delta, upIsGood = true, note }: { label: string; value: string; delta: number | null; upIsGood?: boolean; note?: string }) {
  const good = delta !== null && delta !== 0 && (delta > 0) === upIsGood;
  return (
    <div className="rounded-lg border p-4" style={{ background: "var(--viz-surface)", borderColor: "var(--viz-border)" }}>
      <div className="text-xs font-medium" style={{ color: "var(--viz-text-2)" }}>
        {label}
      </div>
      {/* Proportional figures for a large standalone number. */}
      <div className="mt-1 text-2xl font-semibold" style={{ color: "var(--viz-text-1)" }}>
        {value}
      </div>
      {delta !== null ? (
        <div className="mt-1 text-xs" style={{ color: delta === 0 ? "var(--viz-text-2)" : good ? "var(--viz-good-text)" : "var(--viz-critical)" }}>
          <span aria-hidden>{delta > 0 ? "▲" : delta < 0 ? "▼" : "■"}</span> {delta > 0 ? "+" : ""}
          {Math.round(delta * 100)}% vs previous period
        </div>
      ) : (
        note && (
          <div className="mt-1 text-xs" style={{ color: "var(--viz-text-2)" }}>
            {note}
          </div>
        )
      )}
    </div>
  );
}
