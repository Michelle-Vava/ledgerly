"use server";

import { refresh } from "next/cache";
import { UndoError, undoOperation } from "@/db/activity-repository";
import { getWriter } from "@/server/db";

export interface UndoState {
  error?: string;
}

export async function undo(_prev: UndoState, formData: FormData): Promise<UndoState> {
  const { db, actor } = await getWriter();
  const id = Number(formData.get("operationId"));
  if (!Number.isInteger(id)) return { error: "Unknown change." };
  try {
    undoOperation(db, id, actor);
  } catch (error) {
    if (error instanceof UndoError) return { error: error.message };
    throw error;
  }
  refresh();
  return {};
}
