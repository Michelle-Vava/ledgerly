/** Rules for creating, editing and merging categories. */
import type { Category, CategoryKind } from "./types";

/** Chart-friendly colours offered when creating a category. */
export const CATEGORY_COLORS = [
  "#2b6cb0", "#3182ce", "#2c7a7b", "#38a169", "#68d391", "#d69e2e",
  "#dd6b20", "#c05621", "#e53e3e", "#b83280", "#805ad5", "#6b46c1",
  "#4a5568", "#a0aec0",
] as const;

export interface CategoryInput {
  name: string;
  group: string;
  kind: string;
  color: string;
}

export type CategoryErrors = Partial<Record<"name" | "group" | "kind" | "color" | "form", string>>;

export interface ValidCategoryInput {
  name: string;
  group: string;
  kind: CategoryKind;
  color: string;
}

const collapse = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Validates a new or edited category. Names must be unique within a group
 * (ignoring case), because two "Groceries" in "Food" would be confusing in
 * every dropdown and report.
 */
export function validateCategoryInput(
  input: CategoryInput,
  existing: readonly Category[],
  editingId: string | null = null,
): { ok: true; value: ValidCategoryInput } | { ok: false; errors: CategoryErrors } {
  const errors: CategoryErrors = {};
  const name = collapse(input.name);
  const group = collapse(input.group);

  if (name === "") errors.name = "Enter a name.";
  else if (name.length > 60) errors.name = "Keep the name under 60 characters.";
  if (group === "") errors.group = "Enter a group, e.g. Food or Housing.";
  else if (group.length > 40) errors.group = "Keep the group under 40 characters.";

  const kind = input.kind === "income" || input.kind === "expense" ? input.kind : null;
  if (!kind) errors.kind = "Choose income or expense.";
  if (!/^#[0-9a-f]{6}$/i.test(input.color)) errors.color = "Pick a colour.";

  const clash = existing.find(
    (c) =>
      c.id !== editingId &&
      c.name.toLocaleLowerCase("en") === name.toLocaleLowerCase("en") &&
      c.group.toLocaleLowerCase("en") === group.toLocaleLowerCase("en"),
  );
  if (clash && !errors.name) errors.name = `“${clash.name}” already exists in ${clash.group}.`;

  if (editingId !== null && kind) {
    const current = existing.find((c) => c.id === editingId);
    if (!current) errors.form = "This category no longer exists.";
  }

  if (Object.keys(errors).length > 0 || !kind) return { ok: false, errors };
  return { ok: true, value: { name, group, kind, color: input.color.toLowerCase() } };
}

/** A readable, stable id: "Pet care" -> "cat_pet_care", "cat_pet_care_2" if taken. */
export function categoryIdFor(name: string, takenIds: ReadonlySet<string>): string {
  const slug =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "category";
  let id = `cat_${slug}`;
  for (let n = 2; takenIds.has(id); n++) id = `cat_${slug}_${n}`;
  return id;
}

/** Why `from` cannot be merged into `into`, or null when it can. */
export function mergeProblem(from: Category | undefined, into: Category | undefined): string | null {
  if (!from || !into) return "Choose two existing categories.";
  if (from.id === into.id) return "Choose a different category to merge into.";
  if (from.kind !== into.kind) return `Can't merge ${from.kind} into ${into.kind}; pick a category of the same kind.`;
  if (into.archived) return `“${into.name}” is archived. Unarchive it first.`;
  return null;
}
