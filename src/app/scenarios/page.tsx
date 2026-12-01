import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Money } from "@/components/money";
import { TEMPLATES, type TemplateId } from "@/domain/scenario";
import { formatAmount } from "@/lib/money";
import { getScenariosView } from "@/server/queries";
import { createScenario } from "./actions";

export const metadata: Metadata = { title: "Scenarios" };

export default function ScenariosPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Scenarios</h1>
        <p className="mt-1 text-sm text-neutral-500">
          What happens to your money if you take that loan, the rent goes up, or a paycheck stops? Built from your own balances, bills and spending.
        </p>
      </header>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Scenarios />
      </Suspense>
    </div>
  );
}

const sectionTitle = "text-sm font-semibold uppercase tracking-wide text-neutral-500";
const DESCRIPTIONS: Record<TemplateId, string> = {
  car_loan: "Borrow 15,000 at 7.9% over five years toward an 18,000 car.",
  rent_up: "Your biggest housing bill rises 8% in three months.",
  cut_dining: "Spend a quarter less on eating out, starting next month.",
  income_gap: "Your main paycheck stops for three months, then comes back.",
};

async function Scenarios() {
  const { baseline, scenarios, canWrite } = await getScenariosView();
  const currency = baseline.currency;

  return (
    <>
      <section aria-label="Starting point" className="space-y-3">
        <h2 className={sectionTitle}>Starting point</h2>
        <dl className="grid gap-4 text-sm sm:grid-cols-4">
          <Fact label="Cash you can spend" value={<Money amount={baseline.cash} currency={currency} colorize={false} />} />
          <Fact label="Recurring bills and paychecks" value={`${baseline.schedules.length}`} />
          <Fact
            label="Everyday spending, monthly"
            value={<Money amount={baseline.categories.reduce((s, c) => s + c.mean, 0)} currency={currency} colorize={false} />}
          />
          <Fact label="Other income, monthly" value={<Money amount={baseline.irregularIncome} currency={currency} colorize={false} />} />
        </dl>
        <p className="text-xs text-neutral-500">
          Everyday spending is the average of the last six months outside your recurring bills; the simulation varies it by as much as it has varied before.
          Investments and existing loans are held where they are.
        </p>
      </section>

      {canWrite && (
        <section aria-label="Start a scenario" className="space-y-3">
          <h2 className={sectionTitle}>Start a scenario</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(TEMPLATES) as TemplateId[]).map((t) => (
              <form key={t} action={createScenario} className="flex flex-col justify-between gap-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
                <input type="hidden" name="template" value={t} />
                <div>
                  <div className="text-sm font-medium">{TEMPLATES[t]}</div>
                  <p className="mt-1 text-xs text-neutral-500">{DESCRIPTIONS[t]}</p>
                </div>
                <button type="submit" className="self-start rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900">
                  Try it
                </button>
              </form>
            ))}
          </div>
          <form action={createScenario} className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="blank-name" className="block text-xs font-medium text-neutral-500">
                Or start from scratch
              </label>
              <input
                id="blank-name"
                name="name"
                maxLength={80}
                placeholder="e.g. Move to a bigger place"
                className="w-72 rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-neutral-700 dark:bg-neutral-900"
              />
            </div>
            <button type="submit" className="rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300">
              New scenario
            </button>
          </form>
        </section>
      )}

      <section aria-label="Saved scenarios" className="space-y-3">
        <h2 className={sectionTitle}>Saved scenarios</h2>
        {scenarios.length === 0 ? (
          <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700">
            No scenarios yet.{canWrite ? " Pick one above to start." : ""}
          </p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {scenarios.map((s) => {
              const delta = s.endNetWorth - s.baselineEndNetWorth;
              return (
                <li key={s.id}>
                  <Link href={`/scenarios/${s.id}`} className="grid gap-1 px-4 py-3 text-sm hover:bg-neutral-50 sm:grid-cols-[1fr_auto] sm:items-center dark:hover:bg-neutral-900">
                    <span>
                      <span className="font-medium">{s.name}</span>
                      <span className="block text-xs text-neutral-500">
                        {s.changes.length} change{s.changes.length === 1 ? "" : "s"} · {s.horizonMonths} months
                      </span>
                    </span>
                    <span className="text-right text-xs text-neutral-500">
                      Net worth at the end{" "}
                      <span className={`text-sm font-medium tabular-nums ${delta < 0 ? "text-red-700 dark:text-red-400" : delta > 0 ? "text-emerald-700 dark:text-emerald-400" : ""}`}>
                        {delta === 0 ? "unchanged" : `${formatAmount(delta, currency, { signDisplay: "always" })}`}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-1 text-lg font-semibold">{value}</dd>
    </div>
  );
}
