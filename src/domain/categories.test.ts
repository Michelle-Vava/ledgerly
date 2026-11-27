import { describe, expect, it } from "vitest";
import { categoryIdFor, mergeProblem, validateCategoryInput } from "./categories";
import { defaultCategories } from "./default-categories";

const existing = defaultCategories();
const byId = new Map(existing.map((c) => [c.id, c]));

describe("validateCategoryInput", () => {
  it("accepts and tidies a new category", () => {
    expect(validateCategoryInput({ name: "  Pet   care ", group: "Lifestyle", kind: "expense", color: "#B83280" }, existing)).toEqual({
      ok: true,
      value: { name: "Pet care", group: "Lifestyle", kind: "expense", color: "#b83280" },
    });
  });

  it("rejects duplicates in the same group, ignoring case", () => {
    const result = validateCategoryInput({ name: "groceries", group: "food", kind: "expense", color: "#000000" }, existing);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.name).toMatch(/already exists/);
  });

  it("allows the same name in another group, and keeping its own name when editing", () => {
    expect(validateCategoryInput({ name: "Groceries", group: "Travel", kind: "expense", color: "#000000" }, existing).ok).toBe(true);
    expect(validateCategoryInput({ name: "Groceries", group: "Food", kind: "expense", color: "#000000" }, existing, "cat_groceries").ok).toBe(true);
  });

  it.each([
    [{ name: "" }, "name"],
    [{ name: "x".repeat(61) }, "name"],
    [{ group: " " }, "group"],
    [{ kind: "transfer" }, "kind"],
    [{ color: "red" }, "color"],
  ])("rejects %j", (overrides, field) => {
    const result = validateCategoryInput({ name: "Pets", group: "Lifestyle", kind: "expense", color: "#123456", ...overrides }, existing);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toContain(field);
  });
});

describe("categoryIdFor", () => {
  it("makes readable, unique ids", () => {
    expect(categoryIdFor("Pet care", new Set())).toBe("cat_pet_care");
    expect(categoryIdFor("Café & Bistro!", new Set())).toBe("cat_cafe_bistro");
    expect(categoryIdFor("Groceries", new Set(["cat_groceries"]))).toBe("cat_groceries_2");
    expect(categoryIdFor("Groceries", new Set(["cat_groceries", "cat_groceries_2"]))).toBe("cat_groceries_3");
    expect(categoryIdFor("🙂", new Set())).toBe("cat_category");
  });
});

describe("mergeProblem", () => {
  it("allows merging two expense categories", () => {
    expect(mergeProblem(byId.get("cat_coffee"), byId.get("cat_dining"))).toBeNull();
  });

  it("explains why a merge is not allowed", () => {
    expect(mergeProblem(byId.get("cat_coffee"), byId.get("cat_coffee"))).toMatch(/different/);
    expect(mergeProblem(byId.get("cat_salary"), byId.get("cat_dining"))).toMatch(/same kind/);
    expect(mergeProblem(byId.get("cat_coffee"), { ...byId.get("cat_dining")!, archived: true })).toMatch(/archived/);
    expect(mergeProblem(undefined, byId.get("cat_dining"))).toMatch(/existing/);
  });
});
