"use client";

import { useActionState, useEffect, useState } from "react";
import { deleteCategory, mergeCategory, saveCategory, type CategoryFormState } from "@/app/categories/actions";
import { CATEGORY_COLORS } from "@/domain/categories";
import type { Category } from "@/domain/types";

const EMPTY: CategoryFormState = { errors: {} };
const input =
  "w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-sm disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900";
const button =
  "rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300";

interface CategoryFormProps {
  /** All categories: used to suggest existing group names. */
  categories: Category[];
  /** The category being edited; omit to create a new one. */
  editing?: Category;
}

export function CategoryForm({ categories, editing }: CategoryFormProps) {
  const blank = { name: "", group: "", kind: "expense", color: CATEGORY_COLORS[0] as string };
  const [values, setValues] = useState(
    editing ? { name: editing.name, group: editing.group, kind: editing.kind, color: editing.color } : blank,
  );
  const [state, action, saving] = useActionState(saveCategory, EMPTY);
  const groups = [...new Set(categories.map((c) => c.group))].sort();
  const listId = editing ? `groups-${editing.id}` : "groups-new";

  // After creating, clear the form for the next one. Edits keep their values.
  useEffect(() => {
    if (state.savedAt && !editing) setValues(blank);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.savedAt]);

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem_auto_auto] sm:items-start">
      {editing && <input type="hidden" name="id" value={editing.id} />}
      <label className="space-y-1">
        <span className="sr-only">Name</span>
        <input name="name" placeholder="Name, e.g. Pet care" value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} className={input} />
        {state.errors.name && <span className="block text-xs text-red-700 dark:text-red-400">{state.errors.name}</span>}
      </label>
      <label className="space-y-1">
        <span className="sr-only">Group</span>
        <input name="group" list={listId} placeholder="Group, e.g. Lifestyle" value={values.group} onChange={(e) => setValues({ ...values, group: e.target.value })} className={input} />
        <datalist id={listId}>
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        {state.errors.group && <span className="block text-xs text-red-700 dark:text-red-400">{state.errors.group}</span>}
      </label>
      <label className="space-y-1">
        <span className="sr-only">Kind</span>
        <select name="kind" value={values.kind} onChange={(e) => setValues({ ...values, kind: e.target.value })} className={input} disabled={Boolean(editing)}>
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </select>
        {/* A disabled select is not submitted, so send the value separately. */}
        {editing && <input type="hidden" name="kind" value={values.kind} />}
        {state.errors.kind && <span className="block text-xs text-red-700 dark:text-red-400">{state.errors.kind}</span>}
      </label>
      <fieldset className="flex flex-wrap gap-1 pt-1" aria-label="Colour">
        {CATEGORY_COLORS.map((c) => (
          <label key={c} className="cursor-pointer">
            <input type="radio" name="color" value={c} checked={values.color === c} onChange={() => setValues({ ...values, color: c })} className="peer sr-only" />
            <span
              className="block h-5 w-5 rounded-full ring-offset-2 peer-checked:ring-2 peer-checked:ring-neutral-900 peer-focus-visible:ring-2 dark:ring-offset-neutral-950 dark:peer-checked:ring-neutral-100"
              style={{ backgroundColor: c }}
              title={c}
            />
          </label>
        ))}
      </fieldset>
      <button type="submit" disabled={saving} className={button}>
        {saving ? "Saving…" : editing ? "Save" : "Add category"}
      </button>
      {state.errors.form && <p className="text-sm text-red-700 sm:col-span-5 dark:text-red-400">{state.errors.form}</p>}
    </form>
  );
}

/** Merge one category into another, moving every transaction, split and rule. */
export function MergeForm({ category, candidates }: { category: Category; candidates: Category[] }) {
  const [state, action, merging] = useActionState(mergeCategory, EMPTY);
  const options = candidates.filter((c) => c.id !== category.id && c.kind === category.kind && !c.archived);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        const into = new FormData(e.currentTarget).get("into");
        const target = options.find((c) => c.id === into);
        if (!target || !window.confirm(`Move everything from “${category.name}” into “${target.name}” and delete “${category.name}”?`)) {
          e.preventDefault();
        }
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="id" value={category.id} />
      <label className="text-sm text-neutral-500">
        Merge into{" "}
        <select name="into" defaultValue="" className={`${input} inline-block w-auto`}>
          <option value="" disabled>
            Choose…
          </option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.group} · {c.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={merging || options.length === 0} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-neutral-700">
        {merging ? "Merging…" : "Merge"}
      </button>
      {state.errors.form && <span className="text-sm text-red-700 dark:text-red-400">{state.errors.form}</span>}
      {state.message && <span className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</span>}
    </form>
  );
}

export function DeleteCategoryButton({ category }: { category: Category }) {
  const [state, action, deleting] = useActionState(deleteCategory, EMPTY);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Delete “${category.name}”?`)) e.preventDefault();
      }}
      className="inline"
    >
      <input type="hidden" name="id" value={category.id} />
      <button type="submit" disabled={deleting} className="text-sm text-red-700 hover:underline disabled:opacity-50 dark:text-red-400">
        Delete
      </button>
      {state.errors.form && <span className="ml-2 text-sm text-red-700 dark:text-red-400">{state.errors.form}</span>}
    </form>
  );
}
