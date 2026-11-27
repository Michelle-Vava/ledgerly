import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "@/domain/demo-data";
import { planRuleApplication } from "@/domain/rules";
import { openDatabase, type Db } from "./client";
import {
  addRule,
  applyRuleAssignments,
  categoryUsage,
  deleteUnusedCategory,
  listRules,
  mergeCategories,
  moveRule,
} from "./category-repository";
import { getTransaction, insertTransactions, listCategories, listTransactions, replaceLedger, replaceTransactions } from "./repository";

const demo = generateDemoData();
let db: Db;

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, demo);
});

const ruleInput = (pattern: string, categoryId: string) => ({
  field: "payee" as const,
  operator: "contains" as const,
  pattern,
  caseSensitive: false,
  direction: "any" as const,
  accountId: null,
  categoryId,
});

describe("categories", () => {
  it("counts usage from transactions and split lines", () => {
    const usage = categoryUsage(db);
    expect(usage.get("cat_rent")).toBe(18);
    expect(usage.get("cat_gifts")).toBeUndefined();

    insertTransactions(db, [
      {
        ...demo.transactions.find((t) => t.categoryId === "cat_rent")!,
        id: "tx_split",
        categoryId: null,
        amount: -3000,
        splits: [
          { categoryId: "cat_gifts", amount: -1000, memo: "" },
          { categoryId: "cat_rent", amount: -2000, memo: "" },
        ],
      },
    ]);
    expect(categoryUsage(db).get("cat_gifts")).toBe(1);
    expect(categoryUsage(db).get("cat_rent")).toBe(19);
  });

  it("only deletes unused categories", () => {
    expect(deleteUnusedCategory(db, "cat_rent")).toBe(false);
    expect(deleteUnusedCategory(db, "cat_gifts")).toBe(true);
    expect(listCategories(db).some((c) => c.id === "cat_gifts")).toBe(false);
  });

  it("merges transactions, splits and rules, then removes the old category", () => {
    const coffee = listTransactions(db).filter((t) => t.categoryId === "cat_coffee").length;
    const dining = listTransactions(db).filter((t) => t.categoryId === "cat_dining").length;
    addRule(db, "rule_cafe", ruleInput("cafe", "cat_coffee"), "2026-01-01T00:00:00.000Z");

    const { moved } = mergeCategories(db, "cat_coffee", "cat_dining");

    expect(moved).toBe(coffee);
    expect(listTransactions(db).filter((t) => t.categoryId === "cat_dining")).toHaveLength(coffee + dining);
    expect(listCategories(db).some((c) => c.id === "cat_coffee")).toBe(false);
    expect(listRules(db)[0].categoryId).toBe("cat_dining");
  });
});

describe("rules", () => {
  it("appends rules in order and reorders them", () => {
    addRule(db, "r1", ruleInput("a", "cat_misc"), "2026-01-01T00:00:01.000Z");
    addRule(db, "r2", ruleInput("b", "cat_misc"), "2026-01-01T00:00:02.000Z");
    addRule(db, "r3", ruleInput("c", "cat_misc"), "2026-01-01T00:00:03.000Z");
    expect(listRules(db).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);

    moveRule(db, "r3", "up");
    expect(listRules(db).map((r) => r.id)).toEqual(["r1", "r3", "r2"]);
    moveRule(db, "r1", "up"); // already first: nothing happens
    moveRule(db, "r2", "down"); // already last: nothing happens
    expect(listRules(db).map((r) => r.id)).toEqual(["r1", "r3", "r2"]);
    expect(listRules(db).map((r) => r.priority)).toEqual([1, 2, 3]);
  });

  it("applies a plan, but never overwrites a category chosen in the meantime", () => {
    const rent = listTransactions(db).filter((t) => t.categoryId === "cat_rent");
    // Make rent uncategorized, as if imported without categories.
    replaceTransactions(
      db,
      rent.map((t) => t.id),
      rent.map((t) => ({ ...t, categoryId: null })),
    );
    addRule(db, "r_rent", ruleInput("maple court", "cat_rent"), "2026-01-01T00:00:00.000Z");
    const plan = planRuleApplication(listRules(db), listTransactions(db));
    expect(plan).toHaveLength(18);

    // Someone categorizes one by hand after the plan was made.
    const first = getTransaction(db, rent[0].id)!;
    replaceTransactions(db, [first.id], [{ ...first, categoryId: "cat_misc" }]);

    expect(applyRuleAssignments(db, plan)).toBe(17);
    expect(getTransaction(db, rent[0].id)!.categoryId).toBe("cat_misc");
    expect(listTransactions(db).filter((t) => t.categoryId === "cat_rent")).toHaveLength(17);
  });

  it("disappears with its category, leaving other rules alone", () => {
    addRule(db, "r_gift", ruleInput("gift", "cat_gifts"), "2026-01-01T00:00:00.000Z");
    addRule(db, "r_wallet", { ...ruleInput("cafe", "cat_coffee"), accountId: DEMO_ACCOUNT_IDS.cash }, "2026-01-01T00:00:01.000Z");
    deleteUnusedCategory(db, "cat_gifts");
    expect(listRules(db).map((r) => r.id)).toEqual(["r_wallet"]);
  });
});
