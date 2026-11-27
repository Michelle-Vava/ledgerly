import { beforeEach, describe, expect, it } from "vitest";
import { generateDemoData } from "@/domain/demo-data";
import { openDatabase, type Db } from "./client";
import { copyBudgets, listBudgets, listRolloverCategoryIds, setBudgets, setRollover } from "./budget-repository";
import { mergeCategories } from "./category-repository";
import { replaceLedger } from "./repository";

let db: Db;

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, generateDemoData({ start: "2026-01-01", end: "2026-03-31" }));
});

describe("budgets", () => {
  it("inserts, updates, and removes zero amounts", () => {
    setBudgets(db, "2026-02", [
      { categoryId: "cat_groceries", amount: 50000 },
      { categoryId: "cat_dining", amount: 20000 },
    ]);
    setBudgets(db, "2026-02", [
      { categoryId: "cat_groceries", amount: 60000 },
      { categoryId: "cat_dining", amount: 0 },
    ]);
    expect(listBudgets(db)).toEqual([{ month: "2026-02", categoryId: "cat_groceries", amount: 60000 }]);
  });

  it("refuses negative or fractional amounts without saving any of the batch", () => {
    expect(() =>
      setBudgets(db, "2026-02", [
        { categoryId: "cat_groceries", amount: 100 },
        { categoryId: "cat_dining", amount: -1 },
      ]),
    ).toThrow(RangeError);
    expect(listBudgets(db)).toEqual([]);
  });

  it("copies last month only into empty categories", () => {
    setBudgets(db, "2026-01", [
      { categoryId: "cat_groceries", amount: 50000 },
      { categoryId: "cat_dining", amount: 20000 },
    ]);
    setBudgets(db, "2026-02", [{ categoryId: "cat_dining", amount: 99900 }]);
    expect(copyBudgets(db, "2026-01", "2026-02")).toBe(1);
    expect(listBudgets(db).filter((b) => b.month === "2026-02")).toEqual([
      { month: "2026-02", categoryId: "cat_dining", amount: 99900 },
      { month: "2026-02", categoryId: "cat_groceries", amount: 50000 },
    ]);
    expect(copyBudgets(db, "2026-01", "2026-02")).toBe(0);
  });

  it("stores rollover per category", () => {
    setRollover(db, "cat_groceries", true);
    setRollover(db, "cat_dining", true);
    setRollover(db, "cat_dining", false);
    expect([...listRolloverCategoryIds(db)]).toEqual(["cat_groceries"]);
  });

  it("adds budgets together when categories merge", () => {
    setBudgets(db, "2026-02", [
      { categoryId: "cat_coffee", amount: 5000 },
      { categoryId: "cat_dining", amount: 30000 },
    ]);
    setBudgets(db, "2026-03", [{ categoryId: "cat_coffee", amount: 4000 }]);
    setRollover(db, "cat_coffee", true);

    mergeCategories(db, "cat_coffee", "cat_dining");

    expect(listBudgets(db)).toEqual([
      { month: "2026-02", categoryId: "cat_dining", amount: 35000 },
      { month: "2026-03", categoryId: "cat_dining", amount: 4000 },
    ]);
    expect(listRolloverCategoryIds(db).has("cat_coffee")).toBe(false);
  });
});
