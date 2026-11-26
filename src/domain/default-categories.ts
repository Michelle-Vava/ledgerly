import type { Category } from "./types";

type CategorySeed = Omit<Category, "archived">;

const SEEDS: CategorySeed[] = [
  // Income
  { id: "cat_salary", name: "Salary", group: "Income", kind: "income", color: "#2f855a" },
  { id: "cat_interest", name: "Interest", group: "Income", kind: "income", color: "#38a169" },
  { id: "cat_other_income", name: "Other income", group: "Income", kind: "income", color: "#68d391" },

  // Housing
  { id: "cat_rent", name: "Rent", group: "Housing", kind: "expense", color: "#2b6cb0" },
  { id: "cat_utilities", name: "Utilities", group: "Housing", kind: "expense", color: "#3182ce" },
  { id: "cat_internet", name: "Internet", group: "Housing", kind: "expense", color: "#4299e1" },
  { id: "cat_phone", name: "Phone", group: "Housing", kind: "expense", color: "#63b3ed" },

  // Food
  { id: "cat_groceries", name: "Groceries", group: "Food", kind: "expense", color: "#c05621" },
  { id: "cat_dining", name: "Dining out", group: "Food", kind: "expense", color: "#dd6b20" },
  { id: "cat_coffee", name: "Coffee", group: "Food", kind: "expense", color: "#ed8936" },

  // Transport
  { id: "cat_fuel", name: "Fuel", group: "Transport", kind: "expense", color: "#6b46c1" },
  { id: "cat_transit", name: "Public transit", group: "Transport", kind: "expense", color: "#805ad5" },

  // Lifestyle
  { id: "cat_subscriptions", name: "Subscriptions", group: "Lifestyle", kind: "expense", color: "#b83280" },
  { id: "cat_fitness", name: "Fitness", group: "Lifestyle", kind: "expense", color: "#d53f8c" },
  { id: "cat_shopping", name: "Shopping", group: "Lifestyle", kind: "expense", color: "#ed64a6" },
  { id: "cat_entertainment", name: "Entertainment", group: "Lifestyle", kind: "expense", color: "#f687b3" },

  // Other
  { id: "cat_fees", name: "Bank fees", group: "Other", kind: "expense", color: "#4a5568" },
  { id: "cat_gifts", name: "Gifts", group: "Other", kind: "expense", color: "#718096" },
  { id: "cat_misc", name: "Miscellaneous", group: "Other", kind: "expense", color: "#a0aec0" },
];

/** A fresh copy of the starter categories, safe for the caller to mutate. */
export function defaultCategories(): Category[] {
  return SEEDS.map((c) => ({ ...c, archived: false }));
}
