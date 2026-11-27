import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryForm, DeleteCategoryButton, MergeForm } from "@/components/category-forms";
import type { Category } from "@/domain/types";
import { getCategoriesView } from "@/server/queries";
import { setCategoryArchived } from "./actions";

export const metadata: Metadata = { title: "Categories" };

export default function CategoriesPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Categories</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Archived categories stay on past transactions but disappear from pickers.
          </p>
        </div>
        <Link href="/rules" className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
          Categorization rules →
        </Link>
      </header>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" aria-busy="true" />}>
        <CategoryList />
      </Suspense>
    </div>
  );
}

async function CategoryList() {
  const { categories, usage, rulesPerCategory } = await getCategoriesView();
  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);
  const groups = [...new Set(active.map((c) => c.group))];

  return (
    <>
      <section className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
        <h2 className="mb-3 text-sm font-semibold">New category</h2>
        <CategoryForm categories={categories} />
      </section>

      {(["expense", "income"] as const).map((kind) => (
        <section key={kind} className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">{kind === "expense" ? "Spending" : "Income"}</h2>
          {groups
            .filter((g) => active.some((c) => c.group === g && c.kind === kind))
            .map((group) => (
              <div key={group} className="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
                <h3 className="bg-neutral-50 px-4 py-2 text-xs font-medium text-neutral-500 dark:bg-neutral-900">{group}</h3>
                <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {active
                    .filter((c) => c.group === group && c.kind === kind)
                    .map((c) => (
                      <CategoryRow key={c.id} category={c} all={categories} used={usage[c.id] ?? 0} rules={rulesPerCategory[c.id] ?? 0} />
                    ))}
                </ul>
              </div>
            ))}
        </section>
      ))}

      {archived.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Archived</h2>
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {archived.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-4 py-2 text-sm text-neutral-500">
                <span>
                  <Swatch color={c.color} /> {c.group} · {c.name} · {usage[c.id] ?? 0} uses
                </span>
                <ArchiveButton category={c} archived={false} label="Unarchive" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function CategoryRow({ category, all, used, rules }: { category: Category; all: Category[]; used: number; rules: number }) {
  return (
    <li className="px-4 py-2">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm">
          <span className="flex items-center gap-2">
            <Swatch color={category.color} />
            <span className="font-medium">{category.name}</span>
          </span>
          <span className="flex items-center gap-4 text-neutral-500">
            <Link href={`/transactions?category=${encodeURIComponent(category.id)}`} className="hover:underline">
              {used} transaction{used === 1 ? "" : "s"}
            </Link>
            {rules > 0 && (
              <span>
                {rules} rule{rules === 1 ? "" : "s"}
              </span>
            )}
            <span className="text-xs group-open:hidden">Edit ▸</span>
            <span className="hidden text-xs group-open:inline">Close ▾</span>
          </span>
        </summary>
        <div className="mt-3 space-y-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
          <CategoryForm categories={all} editing={category} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <MergeForm category={category} candidates={all} />
            <div className="flex items-center gap-4">
              <ArchiveButton category={category} archived label="Archive" />
              {used === 0 && <DeleteCategoryButton category={category} />}
            </div>
          </div>
        </div>
      </details>
    </li>
  );
}

function ArchiveButton({ category, archived, label }: { category: Category; archived: boolean; label: string }) {
  return (
    <form action={setCategoryArchived} className="inline">
      <input type="hidden" name="id" value={category.id} />
      <input type="hidden" name="archived" value={String(archived)} />
      <button type="submit" className="text-sm text-neutral-600 hover:underline dark:text-neutral-400">
        {label}
      </button>
    </form>
  );
}

function Swatch({ color }: { color: string }) {
  return <span className="inline-block h-3 w-3 rounded-full align-middle" style={{ backgroundColor: color }} aria-hidden />;
}
