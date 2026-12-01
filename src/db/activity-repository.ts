/**
 * Undoing an operation from the activity log.
 *
 * Undo is itself a normal, validated, journaled change: it puts back the
 * rows the operation replaced and removes the rows it created. It is only
 * offered when nothing has touched those transactions since; otherwise
 * undoing would silently throw away later work.
 */
import { changesOf } from "@/domain/journal";
import type { Db } from "./client";
import { getOperation, liveEntryId, type JournalMeta, type Operation, type OperationEntry } from "./journal-repository";
import { LedgerValidationError, getTransactionsByIds, replaceTransactions } from "./repository";

export class UndoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UndoError";
  }
}

/** Why an operation can't be undone right now, or null when it can. */
export function undoProblem(db: Db, op: Operation & { entries: OperationEntry[] }): string | null {
  // Whole-ledger events (starting the journal, loading demo data, restoring
  // a backup) touch account balances too; "undo" there would wipe a ledger.
  if (op.entries.some((e) => e.sourceId.startsWith("opening:"))) return "This changed account balances; it can't be undone from here.";
  if (op.actorId === null) return "Automatic changes can't be undone from here.";
  const changes = changesOf(op.entries.map((e) => ({ sourceId: e.sourceId, kind: e.kind, rows: e.rows })));
  if (changes.length === 0) {
    return op.entries.length > 0 ? "Opening-balance changes are undone by editing the account." : "Nothing to undo.";
  }
  for (const change of changes) {
    const posted = op.entries.find((e) => e.sourceId === change.sourceId && e.kind === "post");
    const live = liveEntryId(db, change.sourceId);
    // The operation's result must still be what is in force: nothing has changed it since.
    if ((posted?.id ?? null) !== live) return "Some of these transactions have changed since. Undo the later changes first.";
  }
  const current = getTransactionsByIds(db, changes.flatMap((c) => c.after.map((t) => t.id)));
  if (current.some((t) => t.status === "reconciled")) return "Some of these transactions have been reconciled since, so they are locked.";
  return null;
}

/** Undoes an operation as a new, journaled operation. Throws UndoError with a readable reason. */
export function undoOperation(db: Db, operationId: number, meta: Omit<JournalMeta, "label" | "undoOf">): void {
  db.transaction(() => {
    const op = getOperation(db, operationId);
    if (!op) throw new UndoError("That change no longer exists.");
    const problem = undoProblem(db, op);
    if (problem) throw new UndoError(problem);

    const changes = changesOf(op.entries.map((e) => ({ sourceId: e.sourceId, kind: e.kind, rows: e.rows })));
    const remove = changes.flatMap((c) => c.after.map((t) => t.id));
    const restore = changes.flatMap((c) => c.before);
    try {
      replaceTransactions(db, remove, restore, { ...meta, label: `Undid “${op.label}”`, undoOf: op.id });
    } catch (error) {
      if (error instanceof LedgerValidationError) {
        throw new UndoError(`It can't be put back as it was: ${error.problems[0].errors[0]}`);
      }
      throw error;
    }
  });
}
