import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT_IDS, generateDemoData } from "@/domain/demo-data";
import { adjustmentTransaction, candidates } from "@/domain/reconcile";
import { openDatabase, type Db } from "./client";
import {
  ReconcileError,
  cancelReconciliation,
  completeReconciliation,
  getOpenReconciliation,
  listCompletedReconciliations,
  saveSelection,
  selectedIds,
  startReconciliation,
  undoLatestReconciliation,
} from "./reconcile-repository";
import { LedgerValidationError, getTransaction, listAccounts, listTransactions, replaceLedger, replaceTransactions } from "./repository";

let db: Db;
const NOW = "2026-02-01T00:00:00.000Z";

beforeEach(() => {
  db = openDatabase(":memory:");
  replaceLedger(db, generateDemoData({ start: "2026-01-01", end: "2026-02-28" }));
});

const checking = () => listAccounts(db).find((a) => a.id === DEMO_ACCOUNT_IDS.checking)!;
const january = () => candidates(listTransactions(db), DEMO_ACCOUNT_IDS.checking, "2026-01-31");
const januaryBalance = () => checking().openingBalance + january().reduce((s, t) => s + t.amount, 0);

function start(balance: number, id = "rec_1") {
  startReconciliation(db, { id, accountId: DEMO_ACCOUNT_IDS.checking, statementDate: "2026-01-31", statementBalance: balance, createdAt: NOW });
}

describe("reconciling", () => {
  it("allows one reconciliation in progress per account", () => {
    start(januaryBalance());
    expect(getOpenReconciliation(db, DEMO_ACCOUNT_IDS.checking)?.id).toBe("rec_1");
    expect(() => start(0, "rec_2")).toThrow(ReconcileError);
    cancelReconciliation(db, "rec_1");
    expect(getOpenReconciliation(db, DEMO_ACCOUNT_IDS.checking)).toBeNull();
  });

  it("saves ticks for later, ignoring other accounts' transactions", () => {
    start(januaryBalance());
    const cardTx = listTransactions(db, { accountId: DEMO_ACCOUNT_IDS.card })[0];
    const ids = january().slice(0, 3).map((t) => t.id);
    saveSelection(db, "rec_1", [...ids, cardTx.id, "tx_missing"]);
    expect([...selectedIds(db, "rec_1")].sort()).toEqual([...ids].sort());
  });

  it("locks the ticked transactions when they match the statement", () => {
    start(januaryBalance());
    const ids = january().map((t) => t.id);
    completeReconciliation(db, "rec_1", ids, null, NOW);

    expect(listCompletedReconciliations(db, DEMO_ACCOUNT_IDS.checking)).toHaveLength(1);
    expect(ids.every((id) => getTransaction(db, id)?.status === "reconciled")).toBe(true);
    const first = getTransaction(db, ids[0])!;
    expect(() => replaceTransactions(db, [first.id], [{ ...first, memo: "changed" }])).toThrow(LedgerValidationError);
  });

  it("refuses to finish when the numbers don't match, changing nothing", () => {
    start(januaryBalance() + 1);
    const ids = january().map((t) => t.id);
    expect(() => completeReconciliation(db, "rec_1", ids, null, NOW)).toThrow(/don't match/);
    expect(getOpenReconciliation(db, DEMO_ACCOUNT_IDS.checking)?.status).toBe("in_progress");
    expect(ids.every((id) => getTransaction(db, id)?.status !== "reconciled")).toBe(true);
  });

  it("can close a gap with an adjustment, and undo removes it again", () => {
    start(januaryBalance() + 1234);
    const ids = january().map((t) => t.id);
    const adj = adjustmentTransaction(checking(), "2026-01-31", 1234, { id: "tx_adj", now: NOW });
    completeReconciliation(db, "rec_1", ids, adj, NOW);
    expect(getTransaction(db, "tx_adj")?.status).toBe("reconciled");
    expect(listCompletedReconciliations(db, DEMO_ACCOUNT_IDS.checking)[0].adjustmentTransactionId).toBe("tx_adj");

    const undone = undoLatestReconciliation(db, DEMO_ACCOUNT_IDS.checking);
    expect(undone?.id).toBe("rec_1");
    expect(getTransaction(db, "tx_adj")).toBeNull();
    expect(ids.every((id) => getTransaction(db, id)?.status === "cleared")).toBe(true);
    expect(listCompletedReconciliations(db, DEMO_ACCOUNT_IDS.checking)).toEqual([]);
  });

  it("only undoes the latest reconciliation", () => {
    start(januaryBalance());
    completeReconciliation(db, "rec_1", january().map((t) => t.id), null, NOW);

    // January is reconciled now, so February's candidates are only February's rows.
    const february = candidates(listTransactions(db), DEMO_ACCOUNT_IDS.checking, "2026-02-28");
    expect(february.every((t) => t.date >= "2026-02-01")).toBe(true);
    const reconciled = checking().openingBalance + listTransactions(db, { accountId: DEMO_ACCOUNT_IDS.checking }).filter((t) => t.status === "reconciled").reduce((s, t) => s + t.amount, 0);
    startReconciliation(db, {
      id: "rec_2",
      accountId: DEMO_ACCOUNT_IDS.checking,
      statementDate: "2026-02-28",
      statementBalance: reconciled + february.reduce((s, t) => s + t.amount, 0),
      createdAt: NOW,
    });
    completeReconciliation(db, "rec_2", february.map((t) => t.id), null, "2026-03-01T00:00:00.000Z");

    expect(undoLatestReconciliation(db, DEMO_ACCOUNT_IDS.checking)?.id).toBe("rec_2");
    expect(listCompletedReconciliations(db, DEMO_ACCOUNT_IDS.checking).map((r) => r.id)).toEqual(["rec_1"]);
    expect(february.every((t) => getTransaction(db, t.id)?.status === "cleared")).toBe(true);
  });
});
