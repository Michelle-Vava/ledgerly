import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "@/domain/demo-data";
import { planRuleApplication } from "@/domain/rules";
import type { Transaction } from "@/domain/types";
import { Rng } from "@/lib/random";
import { undoOperation } from "./activity-repository";
import { accountHistory, createAccount, deleteEmptyAccount, updateAccount } from "./account-repository";
import { addRule, applyRuleAssignments, listRules, mergeCategories } from "./category-repository";
import { openDatabase, type Db } from "./client";
import { checkJournal, ensureJournal, getOperation, listOperations, resetJournal, trialBalance } from "./journal-repository";
import { getTransaction, listAccounts, listCategories, listTransactions, replaceLedger, replaceTransactions } from "./repository";

let db: Db;
const ACTOR = { actorId: "usr_test", actorName: "Tess Tester" };

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, generateDemoData({ start: "2026-01-01", end: "2026-03-31" }));
});

const expectBalanced = () => {
  const check = checkJournal(db);
  expect(check.problems).toEqual([]);
  expect(check.ok).toBe(true);
};

const tx = (o: Partial<Transaction>): Transaction => ({
  id: "tx_new",
  accountId: DEMO_ACCOUNT_IDS.checking,
  date: "2026-03-15",
  amount: -4250,
  payee: "Corner Pantry",
  memo: "",
  categoryId: "cat_groceries",
  splits: [],
  status: "cleared",
  transferGroupId: null,
  createdAt: "2026-03-15T00:00:00.000Z",
  ...o,
});

describe("the journal", () => {
  it("balances from the start, and the trial balance sums to zero", () => {
    expectBalanced();
    expect(trialBalance(db).reduce((s, l) => s + l.balance, 0)).toBe(0);
  });

  it("records an edit as a reversal plus a new entry, never by changing the old one", () => {
    replaceTransactions(db, [], [tx({})], { ...ACTOR, label: "Added a transaction" });
    replaceTransactions(db, ["tx_new"], [tx({ amount: -5000 })], { ...ACTOR, label: "Edited a transaction" });
    const [edit] = listOperations(db, 1);
    expect(edit).toMatchObject({ label: "Edited a transaction", actorName: "Tess Tester" });
    expect(edit.entries.map((e) => e.kind)).toEqual(["reversal", "post"]);
    expect(edit.entries[0].rows[0].amount).toBe(-4250);
    expect(edit.entries[1].rows[0].amount).toBe(-5000);
    expectBalanced();
  });

  it("refuses to update journal rows at the database level", () => {
    expect(() => db.$client.prepare("update postings set amount = amount + 1").run()).toThrow(/append-only/);
    expect(() => db.$client.prepare("update journal_entries set source_id = 'x'").run()).toThrow(/append-only/);
    expect(() => db.$client.prepare("update journal_operations set label = 'x'").run()).toThrow(/append-only/);
  });

  it("refuses to reverse the same entry twice", () => {
    const entry = db.$client.prepare("select id, operation_id as op from journal_entries where kind = 'post' limit 1").get() as { id: number; op: number };
    db.$client.prepare("insert into journal_entries (operation_id, source_id, kind, reverses, occurred_on, snapshot) values (?, 'x', 'reversal', ?, '2026-01-01', '[]')").run(entry.op, entry.id);
    expect(() =>
      db.$client.prepare("insert into journal_entries (operation_id, source_id, kind, reverses, occurred_on, snapshot) values (?, 'y', 'reversal', ?, '2026-01-01', '[]')").run(entry.op, entry.id),
    ).toThrow(/UNIQUE/);
  });

  it("notices when the tables drift from the journal", () => {
    // Bypass the repository, as a bug or a hand edit might.
    db.$client.prepare("update transactions set amount = amount - 1 where id = (select id from transactions where transfer_group_id is null limit 1)").run();
    const check = checkJournal(db);
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toMatch(/should be/);
  });

  it("starts a journal for data that never had one", () => {
    resetJournal(db);
    expect(checkJournal(db).ok).toBe(false);
    expect(ensureJournal(db)).toBe(true);
    expect(ensureJournal(db)).toBe(false);
    expect(listOperations(db, 1)[0].label).toBe("Journal started from existing data");
    expectBalanced();
  });

  it("stays balanced through hundreds of random changes, checked after every one", () => {
    const rng = new Rng(2026);
    addRule(db, "rule_pantry", { field: "payee", operator: "contains", pattern: "pantry", caseSensitive: false, direction: "any", accountId: null, categoryId: "cat_groceries" }, "2026-01-01T00:00:00.000Z");
    let n = 0;
    const ids = () => listTransactions(db).filter((t) => t.status !== "reconciled");

    for (let step = 0; step < 250; step++) {
      const kind = rng.int(0, 9);
      const existing = ids();
      const pick = () => existing[rng.int(0, existing.length - 1)];
      const amount = -rng.int(100, 50_000);

      if (kind <= 2) {
        n += 1;
        replaceTransactions(db, [], [tx({ id: `tx_r${n}`, amount, categoryId: rng.chance(0.3) ? null : "cat_dining", payee: rng.chance(0.3) ? "Corner Pantry" : "Somewhere" })], { ...ACTOR, label: "add" });
      } else if (kind === 3) {
        n += 1;
        const g = `trf_r${n}`;
        replaceTransactions(db, [], [
          tx({ id: `tx_r${n}a`, amount: -500, categoryId: null, transferGroupId: g }),
          tx({ id: `tx_r${n}b`, accountId: DEMO_ACCOUNT_IDS.savings, amount: 500, categoryId: null, transferGroupId: g }),
        ], { ...ACTOR, label: "transfer" });
      } else if (kind === 4) {
        n += 1;
        replaceTransactions(db, [], [tx({ id: `tx_r${n}`, amount: -1000, categoryId: null, splits: [
          { categoryId: "cat_groceries", amount: -600, memo: "" },
          { categoryId: "cat_coffee", amount: -400, memo: "" },
        ] })], { ...ACTOR, label: "split" });
      } else if (kind === 5) {
        const t = pick();
        // Plain transactions only: changing a split's total alone would (rightly) fail validation.
        if (t.transferGroupId === null && t.splits.length === 0) {
          replaceTransactions(db, [t.id], [{ ...t, amount: t.amount - 1, memo: "edited" }], { ...ACTOR, label: "edit" });
        }
      } else if (kind === 6) {
        const t = pick();
        const group = t.transferGroupId ? listTransactions(db).filter((x) => x.transferGroupId === t.transferGroupId) : [t];
        replaceTransactions(db, group.map((x) => x.id), [], { ...ACTOR, label: "delete" });
      } else if (kind === 7) {
        applyRuleAssignments(db, planRuleApplication(listRules(db), listTransactions(db)), { ...ACTOR, label: "rules" });
      } else if (kind === 8) {
        const account = listAccounts(db).find((a) => a.id === DEMO_ACCOUNT_IDS.cash)!;
        updateAccount(db, account.id, { openingBalance: account.openingBalance + rng.int(-500, 500) });
      } else {
        const [latest] = listOperations(db, 1);
        try {
          undoOperation(db, latest.id, ACTOR);
        } catch {
          // Not every operation can be undone (e.g. opening balances); that's fine here.
        }
      }
      const check = checkJournal(db);
      if (!check.ok) throw new Error(`Step ${step} (kind ${kind}) broke the books: ${check.problems.join(" ")}`);
    }

    mergeCategories(db, "cat_coffee", "cat_dining", { ...ACTOR, label: "merge" });
    expectBalanced();
    createAccount(db, { ...listAccounts(db)[0], id: "acc_extra", name: "Extra", openingBalance: 12345, createdAt: "2026-04-01T00:00:00.000Z" });
    expectBalanced();
    expect(accountHistory(db, "acc_extra").transactionCount).toBe(0);
    deleteEmptyAccount(db, "acc_extra");
    expectBalanced();
    expect(listCategories(db).some((c) => c.id === "cat_coffee")).toBe(false);
    // A full ledger check after each of 250 steps takes a few seconds; that thoroughness is the point.
  }, 60_000);
});

describe("undo", () => {
  it("puts back an edit, and a delete", () => {
    replaceTransactions(db, [], [tx({})], { ...ACTOR, label: "add" });
    replaceTransactions(db, ["tx_new"], [tx({ amount: -9999 })], { ...ACTOR, label: "edit" });
    undoOperation(db, listOperations(db, 1)[0].id, ACTOR);
    expect(getTransaction(db, "tx_new")?.amount).toBe(-4250);

    replaceTransactions(db, ["tx_new"], [], { ...ACTOR, label: "delete" });
    undoOperation(db, listOperations(db, 1)[0].id, ACTOR);
    expect(getTransaction(db, "tx_new")).not.toBeNull();
    expect(getOperation(db, listOperations(db, 1)[0].id)).toMatchObject({ label: "Undid “delete”" });
    expectBalanced();
  });

  it("refuses when the transactions changed since, or were reconciled", () => {
    replaceTransactions(db, [], [tx({})], { ...ACTOR, label: "add" });
    const added = listOperations(db, 1)[0].id;
    replaceTransactions(db, ["tx_new"], [tx({ amount: -1 })], { ...ACTOR, label: "edit" });
    expect(() => undoOperation(db, added, ACTOR)).toThrow(/changed since/);

    const edit = listOperations(db, 1)[0].id;
    db.$client.prepare("update transactions set status = 'reconciled' where id = 'tx_new'").run();
    expect(() => undoOperation(db, edit, ACTOR)).toThrow(/reconciled/);
  });

  it("refuses whole-ledger and automatic changes", () => {
    const loaded = listOperations(db, 10).find((o) => o.entries.some((e) => e.sourceId.startsWith("opening:")))!;
    expect(() => undoOperation(db, loaded.id, ACTOR)).toThrow(/account balances/);
    replaceTransactions(db, [], [tx({})]);
    expect(() => undoOperation(db, listOperations(db, 1)[0].id, ACTOR)).toThrow(/Automatic/);
  });
});
