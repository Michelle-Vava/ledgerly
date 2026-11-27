import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ApplyRulesButton, RuleForm } from "@/components/rule-forms";
import { getRulesView } from "@/server/queries";
import { createSuggestedRule, deleteRule, moveRule, toggleRule } from "./actions";

export const metadata: Metadata = { title: "Rules" };

const small = "text-sm text-neutral-600 hover:underline disabled:opacity-30 disabled:no-underline dark:text-neutral-400";

export default function RulesPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Categorization rules</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Rules fill in the category of uncategorized transactions. They are checked top to bottom; the first match wins.
            They never change a category you picked yourself.
          </p>
        </div>
        <Link href="/categories" className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
          ← Categories
        </Link>
      </header>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <Rules />
      </Suspense>
    </div>
  );
}

async function Rules() {
  const { rows, accounts, categories, pending, suggestions } = await getRulesView();
  const pickable = categories.filter((c) => !c.archived);

  return (
    <>
      <section className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <h2 className="mb-3 text-sm font-semibold">New rule</h2>
        <RuleForm accounts={accounts} categories={pickable} />
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Your rules</h2>
          <ApplyRulesButton pending={pending} />
        </div>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700">
            No rules yet. Add one above, or start from a suggestion below.
          </p>
        ) : (
          <ol className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {rows.map(({ rule, description, category, matches }, i) => (
              <li key={rule.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm ${rule.enabled ? "" : "opacity-50"}`}>
                <span className="w-6 text-right tabular-nums text-neutral-400">{i + 1}.</span>
                <span className="min-w-0 flex-1">
                  {description} → <strong className="font-medium">{category?.name ?? "deleted category"}</strong>
                  <span className="ml-2 text-xs text-neutral-500">
                    matches {matches} past transaction{matches === 1 ? "" : "s"}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <RuleButton action={moveRule} id={rule.id} extra={{ direction: "up" }} disabled={i === 0} label="↑" title="Check earlier" />
                  <RuleButton action={moveRule} id={rule.id} extra={{ direction: "down" }} disabled={i === rows.length - 1} label="↓" title="Check later" />
                  <RuleButton action={toggleRule} id={rule.id} extra={{ enabled: String(!rule.enabled) }} label={rule.enabled ? "Disable" : "Enable"} />
                  <RuleButton action={deleteRule} id={rule.id} label="Delete" danger />
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {suggestions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Suggested from your history</h2>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {suggestions.map((s) => (
              <li key={`${s.payee}|${s.categoryId}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  Payee is “{s.payee}” → <strong className="font-medium">{s.category?.name ?? s.categoryId}</strong>
                  <span className="ml-2 text-xs text-neutral-500">used {s.count} times, always this category</span>
                </span>
                <form action={createSuggestedRule}>
                  <input type="hidden" name="payee" value={s.payee} />
                  <input type="hidden" name="categoryId" value={s.categoryId} />
                  <button type="submit" className={small}>
                    Create rule
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function RuleButton({
  action,
  id,
  extra = {},
  label,
  title,
  disabled = false,
  danger = false,
}: {
  action: (formData: FormData) => Promise<void>;
  id: string;
  extra?: Record<string, string>;
  label: string;
  title?: string;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      {Object.entries(extra).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <button type="submit" disabled={disabled} title={title} aria-label={title ?? label} className={danger ? "text-sm text-red-700 hover:underline dark:text-red-400" : small}>
        {label}
      </button>
    </form>
  );
}
