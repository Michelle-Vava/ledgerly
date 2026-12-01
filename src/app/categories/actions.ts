"use server";

import { refresh } from "next/cache";
import {
  createCategory,
  deleteUnusedCategory,
  mergeCategories,
  updateCategory,
} from "@/db/category-repository";
import { listCategories } from "@/db/repository";
import { categoryIdFor, mergeProblem, validateCategoryInput, type CategoryErrors } from "@/domain/categories";
import { getWritableDb, getWriter } from "@/server/db";

export interface CategoryFormState {
  errors: CategoryErrors;
  /** Bumped on success, so the form knows to clear itself. */
  savedAt?: number;
  message?: string;
}

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

/** Creates a category, or updates one when the form carries an id. */
export async function saveCategory(_prev: CategoryFormState, formData: FormData): Promise<CategoryFormState> {
  const db = await getWritableDb();
  const existing = listCategories(db);
  const editingId = text(formData, "id") || null;
  const result = validateCategoryInput(
    { name: text(formData, "name"), group: text(formData, "group"), kind: text(formData, "kind"), color: text(formData, "color") },
    existing,
    editingId,
  );
  if (!result.ok) return { errors: result.errors };

  if (editingId) {
    const current = existing.find((c) => c.id === editingId)!;
    if (current.kind !== result.value.kind) {
      // Changing kind would silently turn past spending into income in every report.
      return { errors: { kind: "A category's kind can't change. Create a new category and merge instead." } };
    }
    updateCategory(db, editingId, result.value);
  } else {
    createCategory(db, {
      id: categoryIdFor(result.value.name, new Set(existing.map((c) => c.id))),
      ...result.value,
      archived: false,
    });
  }
  refresh();
  return { errors: {}, savedAt: Date.now() };
}

export async function setCategoryArchived(formData: FormData): Promise<void> {
  const db = await getWritableDb();
  const id = text(formData, "id");
  if (listCategories(db).some((c) => c.id === id)) {
    updateCategory(db, id, { archived: text(formData, "archived") === "true" });
  }
  refresh();
}

export async function deleteCategory(_prev: CategoryFormState, formData: FormData): Promise<CategoryFormState> {
  const deleted = deleteUnusedCategory(await getWritableDb(), text(formData, "id"));
  if (!deleted) return { errors: { form: "This category is in use. Merge it into another category instead." } };
  refresh();
  return { errors: {} };
}

export async function mergeCategory(_prev: CategoryFormState, formData: FormData): Promise<CategoryFormState> {
  const db = await getWritableDb();
  const all = listCategories(db);
  const from = all.find((c) => c.id === text(formData, "id"));
  const into = all.find((c) => c.id === text(formData, "into"));
  const problem = mergeProblem(from, into);
  if (problem) return { errors: { form: problem } };

  const { actor } = await getWriter();
  const { moved } = mergeCategories(db, from!.id, into!.id, { ...actor, label: `Merged ${from!.name} into ${into!.name}` });
  refresh();
  return { errors: {}, message: `Merged “${from!.name}” into “${into!.name}”: ${moved} item${moved === 1 ? "" : "s"} moved.` };
}
