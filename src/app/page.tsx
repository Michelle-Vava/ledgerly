import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Money } from "@/components/money";
import { formatMonth } from "@/domain/budgets";
import { formatDisplayDate } from "@/lib/format";
import { formatAmount } from "@/lib/money";
import { getDashboard } from "@/server/queries";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <Suspense fallback={<div className="h-128 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Overview />
      </Suspense>
    </div>
  );
}

const card = "rounded-lg border p-5";
const cardStyle = { background: "var(--viz-surface)", borderColor: "var(--viz-border)" };
const heading = "text-sm font-semibold";

async function Overview() {
  const d = await getDashboard();
  const money = (v: number) => formatAmount(v, d.currency);

  if (d.netWorth === 0 && d.recent.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
        Nothing here yet.{" "}
        <Link href="/accounts/new" className="underline">
          Add an account
        </Link>
        ,{" "}
        <Link href="/import" className="underline">
          import from your bank
        </Link>
        , or load the demo household from{" "}
        <Link href="/settings" className="underline">
          Settings
        </Link>
        .
      </p>
    );
  }

  const change = d.netWorth - d.netWorthLastMonth;
  const attentionItems = d.budgetAlerts.length + (d.overdueCount > 0 ? 1 : 0) + (d.uncategorizedCount > 0 ? 1 : 0) + d.overdraftRisks.length;

  return (
    <div className="viz-root space-y-6">
      <section aria-label="Net worth" className={card} style={cardStyle}>
        <div className="text-xs font-medium" style={{ color: "var(--viz-text-2)" }}>
          Net worth
        </div>
        {/* The one hero figure on the page: large, same sans, proportional digits. */}
        <div className="mt-1 text-5xl font-semibold tracking-tight" style={{ color: "var(--viz-text-1)" }}>
          {money(d.netWorth)}
        </div>
        <div className="mt-2 text-sm" style={{ color: change === 0 ? "var(--viz-text-2)" : change > 0 ? "var(--viz-good-text)" : "var(--viz-critical)" }}>
          <span aria-hidden>{change > 0 ? "▲" : change < 0 ? "▼" : "■"} </span>
          {formatAmount(change, d.currency, { signDisplay: "exceptZero" })} since the end of last month
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="This month" className={`${card} space-y-4`} style={cardStyle}>
          <div className="flex items-baseline justify-between">
            <h2 className={heading}>{formatMonth(d.month.key)}</h2>
            <span className="text-xs" style={{ color: "var(--viz-text-2)" }}>
              {d.month.daysLeft} day{d.month.daysLeft === 1 ? "" : "s"} left
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-sm">
            <Figure label="Income" value={money(d.month.income)} />
            <Figure label="Spent" value={money(d.month.spent)} />
            <Figure label="Budgeted" value={d.month.budgeted > 0 ? money(d.month.budgeted) : "—"} />
          </dl>
          {d.month.usedRatio !== null ? (
            <BudgetMeter ratio={d.month.usedRatio} elapsed={d.month.elapsedRatio} />
          ) : (
            <p className="text-sm" style={{ color: "var(--viz-text-2)" }}>
              No budget for this month yet.{" "}
              <Link href="/budgets" className="underline">
                Set one up
              </Link>
              .
            </p>
          )}
        </section>

        <section aria-label="Needs attention" className={`${card} space-y-3`} style={cardStyle}>
          <h2 className={heading}>Needs attention</h2>
          {attentionItems === 0 ? (
            <p className="text-sm" style={{ color: "var(--viz-text-2)" }}>
              <span aria-hidden>✓ </span>All clear: budgets on track, no overdue bills, everything categorized.
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {d.overdraftRisks.map((r) => (
                <Attention key={r.account.id} tone="critical" href="/recurring">
                  {r.account.name} could drop to {formatAmount(r.lowest, r.account.currency)} on {formatDisplayDate(r.lowestOn)}
                </Attention>
              ))}
              {d.overdueCount > 0 && (
                <Attention tone="critical" href="/recurring">
                  {d.overdueCount} bill{d.overdueCount === 1 ? " is" : "s are"} overdue
                </Attention>
              )}
              {d.budgetAlerts.map((l) => (
                <Attention key={l.category.id} tone={l.status === "over" ? "critical" : "warning"} href={`/budgets?month=${d.month.key}`}>
                  {l.category.name}:{" "}
                  {l.status === "over" ? `${money(l.spent - l.budgeted - l.carryIn)} over budget` : `${money(l.available)} left of ${money(l.budgeted + l.carryIn)}`}
                </Attention>
              ))}
              {d.uncategorizedCount > 0 && (
                <Attention tone="info" href="/transactions?category=uncategorized">
                  {d.uncategorizedCount} transaction{d.uncategorizedCount === 1 ? " needs" : "s need"} a category
                </Attention>
              )}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Coming up" className={`${card} space-y-3`} style={cardStyle}>
          <div className="flex items-baseline justify-between">
            <h2 className={heading}>Coming up this week</h2>
            <Link href="/recurring" className="text-xs underline" style={{ color: "var(--viz-text-2)" }}>
              All recurring
            </Link>
          </div>
          {d.upcoming.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--viz-text-2)" }}>
              No bills or paychecks in the next 7 days.
            </p>
          ) : (
            <ul className="divide-y text-sm" style={{ borderColor: "var(--viz-border)" }}>
              {d.upcoming.map((u) => (
                <li key={`${u.schedule.id}:${u.occurrence.index}`} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="font-medium">{u.schedule.name}</span>
                    <span className="block text-xs" style={{ color: u.overdue ? "var(--viz-critical)" : "var(--viz-text-2)" }}>
                      {u.overdue ? "Overdue since " : ""}
                      {formatDisplayDate(u.occurrence.due)} · {u.accountName}
                    </span>
                  </span>
                  <Money amount={u.amount} currency={d.currency} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Recent transactions" className={`${card} space-y-3`} style={cardStyle}>
          <div className="flex items-baseline justify-between">
            <h2 className={heading}>Recent transactions</h2>
            <Link href="/transactions" className="text-xs underline" style={{ color: "var(--viz-text-2)" }}>
              All transactions
            </Link>
          </div>
          <ul className="divide-y text-sm" style={{ borderColor: "var(--viz-border)" }}>
            {d.recent.map((r) => (
              <li key={r.transaction.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <Link href={`/transactions/${r.transaction.id}/edit?returnTo=%2F`} className="block truncate font-medium hover:underline">
                    {r.transaction.payee}
                  </Link>
                  <span className="block text-xs" style={{ color: "var(--viz-text-2)" }}>
                    {formatDisplayDate(r.transaction.date)} · {r.categoryLabel} · {r.accountName}
                    {r.transaction.status === "pending" && " · pending"}
                  </span>
                </span>
                <Money amount={r.transaction.amount} currency={r.currency} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs" style={{ color: "var(--viz-text-2)" }}>
        {label}
      </dt>
      <dd className="mt-0.5 text-lg font-semibold" style={{ color: "var(--viz-text-1)" }}>
        {value}
      </dd>
    </div>
  );
}

/**
 * Month-to-date spending against the month's budget. The fill carries
 * severity (on track, nearly used, over) and the label says it in words; a
 * thin tick shows how much of the month has passed, so the reader can see
 * whether spending is ahead of pace.
 */
function BudgetMeter({ ratio, elapsed }: { ratio: number; elapsed: number }) {
  const state = ratio > 1 ? "over" : ratio >= 0.9 ? "warning" : "ok";
  const fill = state === "over" ? "var(--viz-critical)" : state === "warning" ? "var(--viz-warning)" : "var(--viz-series-1)";
  const label =
    state === "over" ? "Over budget" : ratio > elapsed + 0.1 ? "Spending ahead of pace" : state === "warning" ? "Budget nearly used" : "On track";
  return (
    <div className="space-y-1.5">
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-label={`${Math.round(ratio * 100)}% of this month's budget spent, ${Math.round(elapsed * 100)}% of the month gone`}
        className="relative h-2 overflow-hidden rounded-full"
        style={{ background: "var(--viz-track)" }}
      >
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, ratio * 100)}%`, background: fill }} />
        <div className="absolute top-0 h-full w-0.5" style={{ left: `${Math.min(100, elapsed * 100)}%`, background: "var(--viz-text-1)" }} aria-hidden />
      </div>
      <div className="flex justify-between text-xs" style={{ color: "var(--viz-text-2)" }}>
        <span>
          <span aria-hidden>{state === "over" ? "▲ " : state === "warning" ? "! " : "✓ "}</span>
          {label}
        </span>
        <span>
          {Math.round(ratio * 100)}% spent · {Math.round(elapsed * 100)}% of the month gone
        </span>
      </div>
    </div>
  );
}

/** One attention item: an icon and words carry the severity, never colour alone. */
function Attention({ tone, href, children }: { tone: "critical" | "warning" | "info"; href: string; children: ReactNode }) {
  const icon = tone === "critical" ? "▲" : tone === "warning" ? "!" : "•";
  const color = tone === "critical" ? "var(--viz-critical)" : tone === "warning" ? "var(--viz-text-1)" : "var(--viz-text-2)";
  return (
    <li className="flex gap-2">
      <span aria-hidden className="w-3 text-center font-bold" style={{ color: tone === "warning" ? "var(--viz-warning)" : color }}>
        {icon}
      </span>
      <Link href={href} className="hover:underline" style={{ color }}>
        {children}
      </Link>
    </li>
  );
}
