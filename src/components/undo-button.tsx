"use client";

import { useActionState } from "react";
import { undo, type UndoState } from "@/app/activity/actions";

export function UndoButton({ operationId, label }: { operationId: number; label: string }) {
  const [state, action, pending] = useActionState(undo, {} as UndoState);
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm(`Undo “${label}”?`)) e.preventDefault();
      }}
      className="flex flex-col items-end gap-1"
    >
      <input type="hidden" name="operationId" value={operationId} />
      <button type="submit" disabled={pending} className="text-sm text-neutral-600 hover:underline disabled:opacity-50 dark:text-neutral-400">
        {pending ? "Undoing…" : "Undo"}
      </button>
      {state.error && <span className="max-w-64 text-right text-xs text-red-700 dark:text-red-400">{state.error}</span>}
    </form>
  );
}
