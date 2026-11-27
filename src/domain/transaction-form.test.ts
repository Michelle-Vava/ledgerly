import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "./demo-data";
import {
  buildTransactions,
  emptyFormValues,
  readFormValues,
  safeReturnPath,
  toFormValues,
  type BuildContext,
  type TransactionFormValues,
} from "./transaction-form";
import { validateTransaction, validateTransferPair } from "./validation";

const demo = generateDemoData();
const accounts = new Map(demo.accounts.map((a) => [a.id, a]));
const categories = new Map(demo.categories.map((c) => [c.id, c]));

function context(): BuildContext {
  let n = 0;
  return {
    accounts,
    categories,
    newId: () => `tx_new_${++n}`,
    newTransferGroupId: () => "trf_new",
    now: "2026-11-26T10:00:00.000Z",
  };
}

const values = (overrides: Partial<TransactionFormValues>): TransactionFormValues => ({
  ...emptyFormValues(DEMO_ACCOUNT_IDS.checking, "2026-11-20"),
  payee: "Corner Pantry",
  amount: "42.50",
  categoryId: "cat_groceries",
  ...overrides,
});

function build(v: TransactionFormValues, existing = [] as Parameters<typeof buildTransactions>[2]) {
  const result = buildTransactions(v, context(), existing);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.transactions;
}

const validation = { accounts, categories };

describe("buildTransactions", () => {
  it("makes an expense negative and an income positive", () => {
    const [expense] = build(values({}));
    expect(expense).toMatchObject({ amount: -4250, categoryId: "cat_groceries", payee: "Corner Pantry", id: "tx_new_1" });
    expect(validateTransaction(expense, validation)).toEqual([]);

    const [income] = build(values({ kind: "income", amount: "2,180.00", categoryId: "cat_salary", payee: "Payroll" }));
    expect(income.amount).toBe(218000);
  });

  it("makes both sides of a transfer", () => {
    const [out, into] = build(values({ kind: "transfer", toAccountId: DEMO_ACCOUNT_IDS.savings, amount: "250" }));
    expect(out).toMatchObject({ accountId: DEMO_ACCOUNT_IDS.checking, amount: -25000, payee: "Transfer to Rainy Day Savings" });
    expect(into).toMatchObject({ accountId: DEMO_ACCOUNT_IDS.savings, amount: 25000, payee: "Transfer from Everyday Checking" });
    expect(out.transferGroupId).toBe("trf_new");
    expect(out.categoryId).toBeNull();
    expect(validateTransferPair(out, into, accounts)).toEqual([]);
  });

  it("stores split lines with the transaction's sign", () => {
    const [tx] = build(
      values({
        amount: "100.00",
        splits: [
          { categoryId: "cat_groceries", amount: "70", memo: "" },
          { categoryId: "cat_shopping", amount: "35", memo: "Lamp" },
          { categoryId: "cat_shopping", amount: "-5", memo: "Coupon" },
        ],
      }),
    );
    expect(tx.categoryId).toBeNull();
    expect(tx.splits.map((s) => s.amount)).toEqual([-7000, -3500, 500]);
    expect(validateTransaction(tx, validation)).toEqual([]);
  });

  it.each([
    [{ accountId: "" }, "accountId"],
    [{ date: "2026-02-30" }, "date"],
    [{ date: "2024-01-01" }, "date"],
    [{ amount: "" }, "amount"],
    [{ amount: "abc" }, "amount"],
    [{ amount: "-5" }, "amount"],
    [{ amount: "0" }, "amount"],
    [{ payee: "" }, "payee"],
    [{ categoryId: "cat_deleted" }, "categoryId"],
    [{ kind: "transfer" as const, toAccountId: "" }, "toAccountId"],
    [{ kind: "transfer" as const, toAccountId: DEMO_ACCOUNT_IDS.checking }, "toAccountId"],
  ])("rejects %j with an error on %s", (overrides, fieldName) => {
    const result = buildTransactions(values(overrides), context());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors)).toContain(fieldName);
  });

  it("explains splits that do not add up", () => {
    const result = buildTransactions(
      values({
        amount: "100",
        splits: [
          { categoryId: "cat_groceries", amount: "60", memo: "" },
          { categoryId: "cat_shopping", amount: "30", memo: "" },
        ],
      }),
      context(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.splits).toMatch(/90\.00.*100\.00.*10\.00 unassigned/);
  });

  it("rejects a one-line split and lines missing a category", () => {
    const one = buildTransactions(values({ splits: [{ categoryId: "cat_groceries", amount: "42.50", memo: "" }] }), context());
    expect(one.ok || one.errors.splits).toMatch(/at least two/);
    const blank = buildTransactions(
      values({
        splits: [
          { categoryId: "", amount: "40", memo: "" },
          { categoryId: "cat_shopping", amount: "2.50", memo: "" },
        ],
      }),
      context(),
    );
    expect(blank.ok || blank.errors.splits).toMatch(/line 1 needs a category/);
  });

  it("keeps ids, group and creation time when editing, even across kinds", () => {
    const transfer = demo.transactions.filter((t) => t.transferGroupId === "trf_00001");
    expect(transfer).toHaveLength(2);
    const outId = transfer.find((t) => t.amount < 0)!.id;

    const edited = build(values({ ...toFormValues(transfer, accounts), amount: "999.99" }), transfer);
    expect(edited.map((t) => t.id).sort()).toEqual(transfer.map((t) => t.id).sort());
    expect(edited.every((t) => t.transferGroupId === "trf_00001" && t.createdAt === transfer[0].createdAt)).toBe(true);

    const asExpense = build(values({}), transfer);
    expect(asExpense).toHaveLength(1);
    expect(asExpense[0].id).toBe(outId);
    expect(asExpense[0].transferGroupId).toBeNull();
  });
});

describe("toFormValues", () => {
  it("round-trips every demo transaction", () => {
    const groups = new Map<string, typeof demo.transactions>();
    for (const t of demo.transactions) {
      const key = t.transferGroupId ?? t.id;
      groups.set(key, [...(groups.get(key) ?? []), t]);
    }
    for (const rows of groups.values()) {
      const rebuilt = build(toFormValues(rows, accounts), rows);
      expect(rebuilt.sort((a, b) => a.id.localeCompare(b.id))).toEqual([...rows].sort((a, b) => a.id.localeCompare(b.id)));
    }
  });

  it("shows amounts as positive with the kind carrying direction", () => {
    const rent = demo.transactions.find((t) => t.categoryId === "cat_rent")!;
    expect(toFormValues([rent], accounts)).toMatchObject({ kind: "expense", amount: "1450.00", categoryId: "cat_rent" });
  });
});

describe("readFormValues", () => {
  it("reads fields and drops blank split lines", () => {
    const form: Record<string, string[]> = {
      kind: ["income"],
      accountId: ["acc_checking"],
      date: [" 2026-11-20 "],
      payee: ["  Payroll "],
      amount: ["100"],
      status: ["bogus"],
      splitCategory: ["cat_salary", "", "cat_other_income"],
      splitAmount: ["60", "", "40"],
      splitMemo: ["", "", "bonus"],
    };
    const v = readFormValues(
      (n) => form[n]?.[0] ?? "",
      (n) => form[n] ?? [],
    );
    expect(v).toMatchObject({ kind: "income", date: "2026-11-20", payee: "Payroll", status: "cleared" });
    expect(v.splits).toEqual([
      { categoryId: "cat_salary", amount: "60", memo: "" },
      { categoryId: "cat_other_income", amount: "40", memo: "bonus" },
    ]);
  });
});

describe("safeReturnPath", () => {
  it("only allows paths on this site", () => {
    expect(safeReturnPath("/accounts/acc_checking?page=2")).toBe("/accounts/acc_checking?page=2");
    expect(safeReturnPath("https://evil.example")).toBe("/transactions");
    expect(safeReturnPath("//evil.example")).toBe("/transactions");
    expect(safeReturnPath("/\\evil.example")).toBe("/transactions");
    expect(safeReturnPath("")).toBe("/transactions");
  });
});
